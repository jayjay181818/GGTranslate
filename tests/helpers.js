// Runs the real extension scripts with a fake chrome API, a fake network and a virtual clock.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const clone = (value) => JSON.parse(JSON.stringify(value));

function createWorld({ sync = {}, local = {}, start = Date.UTC(2026, 0, 15, 20) } = {}) {
  const timers = [];
  const world = { now: start, sync, local, failLocalWrites: false };
  world.setTimeout = (fn, ms) => { timers.push({ at: world.now + ms, fn }); };
  world.wait = (ms) => new Promise((resolve) => world.setTimeout(resolve, ms));
  // Runs timers in order, up to `ms` from now, or until nothing is left
  world.run = async (ms = Infinity) => {
    const end = world.now + ms;
    for (;;) {
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
      timers.sort((a, b) => a.at - b.at);
      if (!timers.length || timers[0].at > end) break;
      const timer = timers.shift();
      world.now = Math.max(world.now, timer.at);
      timer.fn();
    }
    if (end !== Infinity) world.now = end;
  };
  return world;
}

// Starts background.js. Calling it again with the same world is a worker restart.
function startBackground(world, respond) {
  const listeners = {};
  const event = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });

  const area = (name) => ({
    async get(keys) {
      const stored = world[name];
      if (typeof keys === 'string') keys = [keys];
      if (Array.isArray(keys)) return clone(Object.fromEntries(keys.filter((k) => k in stored).map((k) => [k, stored[k]])));
      return clone({ ...keys, ...Object.fromEntries(Object.keys(keys).filter((k) => k in stored).map((k) => [k, stored[k]])) });
    },
    async set(items) {
      if (name === 'local' && world.failLocalWrites) throw new Error('disk full');
      const changes = Object.fromEntries(Object.keys(items).map((k) => [k, { newValue: clone(items[k]) }]));
      Object.assign(world[name], clone(items));
      listeners.storage?.(changes, name);
    },
    async remove(keys) { keys.forEach((k) => delete world[name][k]); },
    async setAccessLevel(options) { world.accessLevel = options.accessLevel; }
  });

  class FakeDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(world.now); }
    static now() { return world.now; }
  }

  const requests = [];
  const context = vm.createContext({
    Date: FakeDate,
    setTimeout: world.setTimeout,
    URL,
    AbortSignal: { timeout: (ms) => ({ ms }) },
    console: { log() {}, warn() {}, error() {} },
    importScripts: (file) => vm.runInContext(read(file), context),
    async fetch(url, options) {
      const engine = url.includes('translate.googleapis.com') ? 'gtx' : url.includes('translation.googleapis.com') ? 'official' : 'local';
      const body = options.body && JSON.parse(options.body);
      const text = engine === 'gtx' ? new URL(url).searchParams.get('q') : engine === 'official' ? body.q : body.messages[1].content;
      const request = { engine, url, options, text, at: world.now };
      requests.push(request);
      const { status = 200, delay = 100, json, networkError } = respond(request) || {};
      if (delay > options.signal.ms) {
        await world.wait(options.signal.ms);
        throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      }
      await world.wait(delay);
      if (networkError) throw new TypeError('Failed to fetch');
      const answers = {
        gtx: [[[`EN ${text}`, text]], null, 'ko'],
        official: { data: { translations: [{ translatedText: `EN ${text}` }] } },
        local: { choices: [{ message: { content: `EN ${text}` } }] }
      };
      const answer = json ?? answers[engine];
      return { ok: status < 300, status, json: async () => answer, text: async () => JSON.stringify(answer) };
    },
    chrome: {
      storage: { sync: area('sync'), local: area('local'), onChanged: event('storage') },
      runtime: { onMessage: event('message') },
      action: { onClicked: event('click') },
      tabs: { onRemoved: event('tabRemoved'), sendMessage() {} }
    }
  });
  vm.runInContext(read('background.js'), context);

  return {
    requests,
    set: (items) => context.chrome.storage.sync.set(items),
    closeTab: (tabId) => listeners.tabRemoved(tabId),
    cancel: (tabId = 1) => listeners.message({ type: 'cancel' }, { tab: { id: tabId } }, () => {}),
    // Resolves to the response, with the time it took
    translate: (text, tabId = 1) => new Promise((resolve) => {
      const sent = world.now;
      listeners.message({ type: 'translate', text }, { tab: { id: tabId } }, (response) => resolve({ ...clone(response), took: world.now - sent }));
    })
  };
}

// Loads content.js far enough to call its functions. It never attaches to a chat.
function loadContent() {
  const event = { addListener() {}, addEventListener() {} };
  const context = vm.createContext({
    window: event,
    document: { ...event, hidden: false },
    chrome: { storage: { onChanged: event, sync: { get() {} } }, runtime: { onMessage: event } }
  });
  vm.runInContext(read('content.js'), context);
  return (code) => vm.runInContext(code, context);
}

module.exports = { createWorld, startBackground, loadContent, read, root };
