// Runs the real extension scripts with a fake chrome API, a fake network and a virtual clock.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

function createWorld({ sync = {}, local = {}, start = Date.UTC(2026, 0, 15, 20) } = {}) {
  const timers = [];
  // Most tests are about someone who already agreed to online translation.
  if (!('onlineAllowed' in local)) local.onlineAllowed = true;
  const world = { now: start, sync, local, session: {}, failLocalWrites: false };
  world.setTimeout = (fn, ms) => {
    const timer = { at: world.now + ms, fn };
    timers.push(timer);
    return timer;
  };
  world.clearTimeout = (timer) => {
    const index = timers.indexOf(timer);
    if (index >= 0) timers.splice(index, 1);
  };
  world.wait = (ms, signal) => new Promise((resolve, reject) => {
    const timer = world.setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      world.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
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
      if (keys === null) keys = Object.keys(stored);
      const names = Array.isArray(keys) ? keys : Object.keys(keys);
      const defaults = Array.isArray(keys) ? {} : keys;
      const snapshot = clone({ ...defaults, ...Object.fromEntries(names.filter((k) => k in stored).map((k) => [k, stored[k]])) });
      await world.onRead?.(name, names);
      return snapshot;
    },
    async set(items) {
      await world.onWrite?.(name, items);
      if (name === 'local' && world.failLocalWrites) throw new Error('disk full');
      const old = world[name];
      const changes = Object.fromEntries(Object.keys(items)
        .filter((k) => !(k in old) || JSON.stringify(old[k]) !== JSON.stringify(items[k]))
        .map((k) => [k, { ...(k in old && { oldValue: clone(old[k]) }), newValue: clone(items[k]) }]));
      Object.assign(world[name], clone(items));
      if (Object.keys(changes).length) listeners.storage?.(changes, name);
    },
    async remove(keys) { keys.forEach((k) => delete world[name][k]); },
    async setAccessLevel(options) {
      if (world.failAccessLevel) throw new Error('access denied');
      world.accessLevel = options.accessLevel;
    }
  });

  class FakeDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(world.now); }
    static now() { return world.now; }
  }

  const requests = [];
  const extension = 'chrome-extension://fixture/';
  const page = { id: 'fixture', url: extension + 'popup.html', tab: { id: 100 } };
  const send = (message, sender = page) => new Promise((resolve) => {
    if (listeners.message(message, sender, resolve) !== true) resolve();
  });
  const context = vm.createContext({
    Date: FakeDate,
    setTimeout: world.setTimeout,
    clearTimeout: world.clearTimeout,
    URL, TextEncoder,
    crypto: require('node:crypto').webcrypto,
    AbortController,
    console: { log() {}, warn() {}, error() {} },
    importScripts: (file) => vm.runInContext(read(file), context),
    async fetch(url, options) {
      const engine = url.includes('translate.googleapis.com') ? 'gtx' : url.includes('translation.googleapis.com') ? 'official' :
        url.includes('microsofttranslator.com') ? 'azure' : url.includes('127.0.0.1:17863') ? 'deepl' : 'local';
      const form = engine === 'gtx' && new URLSearchParams(options.body).getAll('q');
      const body = !form && options.body && JSON.parse(options.body);
      // A single free line stays a string, like a single Google Cloud line.
      const text = form ? (form.length === 1 ? form[0] : form) : engine === 'official' ? body.q :
        engine === 'azure' ? body.map((row) => row.Text) : engine === 'deepl' ? body.text : body.messages.at(-1).content;
      const request = { engine, url, options, text, at: world.now };
      requests.push(request);
      const { status = 200, delay = 100, bodyDelay = 0, type, contentType, json, networkError } = respond(request) || {};
      await world.wait(delay, options.signal);
      if (networkError) throw new TypeError('Failed to fetch');
      const answers = {
        gtx: [text].flat().map((item) => [`EN ${item}`, 'ko']),
        official: { data: { translations: [text].flat().map((item) => ({ translatedText: `EN ${item}` })) } },
        azure: [text].flat().map((item) => ({ translations: [{ text: `EN ${item}` }] })),
        deepl: { translations: [text].flat().map((item) => ({ text: `EN ${item}` })) },
        local: { choices: [{ message: { content: `EN ${text}` } }] }
      };
      const answer = json ?? answers[engine];
      return {
        ok: status >= 200 && status < 300, status, type,
        headers: { get: () => contentType },
        async json() {
          if (bodyDelay) await world.wait(bodyDelay, options.signal);
          return answer;
        }
      };
    },
    chrome: {
      storage: { sync: area('sync'), local: area('local'), session: area('session'), onChanged: event('storage') },
      permissions: {
        getAll: async () => ({ origins: [...(world.azureAllowed ? ['https://api.cognitive.microsofttranslator.com/*'] : []), ...(world.origins || [])] }),
        onAdded: event('allowed'), onRemoved: event('revoked')
      },
      i18n: world.language && { getUILanguage: () => world.language, getMessage: (key) => world.texts?.[key]?.message || '' },
      offscreen: world.model && { createDocument: async () => { world.documents = (world.documents || 0) + 1; } },
      runtime: {
        id: 'fixture', getURL: (file) => extension + file,
        onMessage: event('message'), onInstalled: event('installed'),
        openOptionsPage: async () => { world.optionsOpened = (world.optionsOpened || 0) + 1; },
        getContexts: async () => world.documents ? [{}] : [],
        sendMessage: async (message) => world.model(message),
        setUninstallURL: async (url) => {
          (world.goodbyes ||= []).push(url);
          if (world.failGoodbye) throw new Error('refused');
        }
      },
      commands: { onCommand: event('command') },
      action: {
        onClicked: event('click'),
        setBadgeText: async ({ text }) => { world.badge = text; },
        setBadgeBackgroundColor: async () => {},
        setTitle: async ({ title }) => { world.title = title; }
      },
      tabs: {
        create: async ({ url }) => { (world.opened ||= []).push(url); },
        onRemoved: event('tabRemoved'),
        query: world.signals && (async () => [{ id: 1 }]),
        sendMessage: async (id, message) => { world.signals?.push(message.type); }
      }
    }
  });
  vm.runInContext(read('background.js'), context);

  return {
    requests,
    send,
    permit(origin, allowed) {
      world.origins = allowed ? [origin] : [];
      listeners[allowed ? 'allowed' : 'revoked']({ origins: [origin] });
    },
    permitAzure(allowed) {
      world.azureAllowed = allowed;
      listeners[allowed ? 'allowed' : 'revoked']({ origins: ['https://api.cognitive.microsofttranslator.com/*'] });
    },
    set: (items) => context.chrome.storage.sync.set(items),
    setLocal: (items) => context.chrome.storage.local.set(items),
    install: (previousVersion) => listeners.installed({ reason: previousVersion ? 'update' : 'install', previousVersion }),
    settingsReady: () => new Promise((resolve) => listeners.message({ type: 'settings_ready' }, {}, resolve)),
    closeTab: (tabId) => listeners.tabRemoved(tabId),
    press: (command, tab) => listeners.command(command, tab),
    cancel: (tabId = 1) => listeners.message({ type: 'cancel' }, { tab: { id: tabId } }, () => {}),
    // Resolves to the response, with the time it took
    translate: (text, tabId = 1, extra = {}) => new Promise((resolve) => {
      const sent = world.now;
      listeners.message({ type: 'translate', text, ...extra }, { tab: { id: tabId } }, (response) => resolve({ ...clone(response), took: world.now - sent }));
    })
  };
}

// By default the script never attaches to a chat. Tests can supply a small DOM.
function loadContent(overrides = {}) {
  const event = { addListener() {}, addEventListener() {} };
  const context = vm.createContext({
    TextEncoder, window: event,
    document: { ...event, hidden: false },
    chrome: { storage: { onChanged: event, sync: { get() {} } }, runtime: { onMessage: event } },
    ...overrides
  });
  for (const file of JSON.parse(read('manifest.json')).content_scripts[0].js) vm.runInContext(read(file), context);
  return (code) => vm.runInContext(code, context);
}

module.exports = { createWorld, startBackground, loadContent, read, root };
