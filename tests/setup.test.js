// A new installation, its choice of first engine, and the credits.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createWorld, startBackground, loadContent, read } = require('./helpers');

const page = 'chrome-extension://fixture/popup.html';
const quick = { id: 'fixture', url: 'chrome-extension://fixture/quick.html' };

// `translator` is what the browser says about its own translator.
// `agreed` is the answer about online translation. Null leaves the question open.
async function install(translator, { sync, previous, agreed = true, language } = {}) {
  const world = createWorld({ sync });
  world.language = language;
  world.asked = [];
  delete world.local.onlineAllowed;
  if (translator !== undefined) {
    world.model = (request) => request.type === 'model_support' ? (world.asked.push(request.target), { supported: translator }) : { translation: 'device ' + request.text };
  }
  const worker = startBackground(world, () => ({}));
  worker.install(previous);
  await world.run(20000);
  if (agreed !== null && !previous) await worker.setLocal({ onlineAllowed: agreed });
  const send = async (source, text = 'test ' + source) => {
    const reply = worker.translate(text, 1, { source });
    await world.run(3000);
    return (await reply).engine;
  };
  return { world, worker, send };
}

test('a new installation puts a supported on-device translator first, and Free Google covers the rest', async () => {
  const { world, worker, send } = await install(true);
  assert.deepEqual(world.opened, [page]);
  assert.equal(world.local.onDeviceFirst, true);
  assert.deepEqual(world.sync, {});
  // Nothing is prepared yet, so no line waits for the on-device engine.
  assert.equal(await send('ja'), 'gtx');
  assert.deepEqual({ ...await worker.send({ type: 'route_status' }, quick) },
    { state: 'ready', message: 'Free Google', prepare: true, left: 98, limit: 99 });
  await worker.setLocal({ browserPairs: ['ja:en', 'ko:fr'] });
  assert.equal(await send('ja', 'again'), 'browser');
  assert.equal(await send('ko'), 'gtx');
  assert.equal(await send(''), 'gtx');
  assert.deepEqual({ ...await worker.send({ type: 'route_status' }, quick) }, { state: 'ready', message: 'On-device translator' });
  // With nothing online after it, the other languages stay as they are, and the menu says so.
  await worker.setLocal({ onlineAllowed: false });
  assert.deepEqual({ ...await worker.send({ type: 'route_status' }, quick) }, { state: 'ready', message: 'On-device translator', some: true });
});

test('a new installation translates into the browser’s language, unless there are settings already', async () => {
  const first = async (language, options) => (await install(true, { language, ...options })).world.sync;
  // The example dictionary is in English, so its language follows and it starts empty.
  const start = (code) => ({ targetLanguage: code, slangTarget: code, slangDictionary: '' });
  assert.deepEqual(await first('es-419'), start('es'));
  assert.deepEqual(await first('pt-BR'), start('pt'));
  assert.deepEqual(await first('nb'), start('no'));
  assert.deepEqual(await first('zh-TW'), { ...start('zh'), targetScript: 'Hant', slangScript: 'Hant' });
  assert.deepEqual(await first('zh-CN'), { ...start('zh'), targetScript: '', slangScript: '' });
  // English is already the default, and Swahili isn't one of the languages.
  for (const language of ['en-GB', 'sw', undefined]) assert.deepEqual(await first(language), {});
  assert.deepEqual(await first('ja', { sync: { color: '#ffffff' } }), { color: '#ffffff' });
  assert.deepEqual(await first('ja', { previous: '0.13.0' }), {});
  // The browser is asked about its translator for that language, and chat goes into it.
  const { world, send, worker } = await install(true, { language: 'ja' });
  assert.deepEqual(world.asked, ['ja']);
  assert.equal(await send('ko'), 'gtx');
  assert.equal(new URL(worker.requests.at(-1).url).searchParams.get('tl'), 'ja');
});

test('a browser without a translator keeps Free Google first', async () => {
  for (const answer of [false, undefined]) {
    const { world, worker, send } = await install(answer);
    assert.equal(world.local.onDeviceFirst, undefined);
    assert.deepEqual(world.opened, [page]);
    assert.equal(await send('ja'), 'gtx');
    assert.equal((await worker.send({ type: 'route_status' }, quick)).prepare, undefined);
  }
});

test('a synced engine order wins, and an upgrade changes nothing', async () => {
  const synced = await install(true, { sync: { priority1: 'gtx', priority2: 'none' } });
  // It still has to ask, unless nothing in that order goes online.
  assert.deepEqual(synced.world.opened, [page]);
  const local = await install(true, { sync: { priority1: 'local', priority2: 'none' }, agreed: null });
  assert.equal(local.world.opened, undefined);
  assert.equal(await local.send('ja'), 'local');
  assert.equal(synced.world.local.onDeviceFirst, undefined);
  assert.equal(await synced.send('ja'), 'gtx');
  const upgraded = await install(true, { previous: '0.8.0' });
  assert.equal(upgraded.world.opened, undefined);
  assert.equal(upgraded.world.local.browserPairs, undefined);
  assert.equal(await upgraded.send('ja'), 'gtx');
  // Prepared pairs are unknown until settings are opened, so the engine is still asked.
  const chosen = await install(true, { previous: '0.8.0', sync: { priority1: 'browser', priority2: 'gtx' } });
  assert.equal(await chosen.send('ja'), 'browser');
});

test('no chat goes online before someone agrees, and a waiting line is sent once they do', async () => {
  const sync = { priority1: 'gtx', priority2: 'official', priority3: 'azure', priority4: 'deepl' };
  const local = { googleApiKey: 'fixture', azureApiKey: 'fixture', relayEnabled: true };
  for (const answer of [undefined, false, 'yes', 1, null]) {
    const world = createWorld({ sync: { ...sync }, local: { ...local, onlineAllowed: answer } });
    world.azureAllowed = true;
    world.signals = [];
    const worker = startBackground(world, () => ({}));
    const reply = worker.translate('こんにちは', 1, { source: 'ja' });
    const tested = worker.send({ type: 'engine_test', engine: 'gtx', source: 'ja' });
    await world.run(5000);
    const reason = answer === false ? 'Free Google: online translation is off' : 'Free Google: needs your agreement';
    assert.equal((await reply).error, reason);
    assert.equal((await tested).error, reason);
    assert.equal(world.badge, '!');
    assert.equal((await worker.send({ type: 'route_status' }, quick)).message, reason);
    assert.deepEqual(worker.requests, []);
    // Open chats are told to try again.
    world.signals.length = 0;
    await worker.setLocal({ onlineAllowed: true });
    await world.run(1000);
    assert.deepEqual(world.signals, ['routes_changed']);
    assert.equal(world.badge, '');
    const again = worker.translate('こんにちは', 1, { source: 'ja' });
    await world.run(5000);
    assert.equal((await again).engine, 'gtx');
    assert.equal(worker.requests.length, 1);
  }
});

test('without agreement, engines on this computer still work and the question is what gets shown', async () => {
  const { world, worker, send } = await install(true, { agreed: null });
  assert.equal((await worker.send({ type: 'route_status' }, quick)).message, 'Free Google: needs your agreement');
  await worker.setLocal({ browserPairs: ['ja:en'], onlineAllowed: false });
  assert.equal(await send('ja'), 'browser');
  assert.equal(await send('ko'), undefined);
  assert.deepEqual(worker.requests, []);
  assert.equal(world.sync.onlineAllowed, undefined);
});

test('only an upgrade from before 0.9.0 counts as having agreed', async () => {
  for (const [previous, expected] of [['0.1.0', true], ['0.8.0', true], ['0.9.0', undefined], ['0.10.0', undefined], ['1.0.0', undefined]]) {
    const { world } = await install(true, { previous });
    assert.equal(world.local.onlineAllowed, expected, previous);
  }
  const refused = createWorld({ local: { onlineAllowed: false } });
  startBackground(refused, () => ({})).install('0.8.0');
  await refused.run(1000);
  assert.equal(refused.local.onlineAllowed, false);
});

test('one prepared language does not shorten the queue for the others', async () => {
  const { world, worker } = await install(true);
  await worker.setLocal({ browserPairs: ['ja:en'] });
  const burst = async (source) => {
    const replies = Array.from({ length: 45 }, (_, i) => worker.translate(source + i, 1, { source }));
    await world.run(60000);
    return (await Promise.all(replies)).filter((reply) => reply.success).length;
  };
  assert.ok(await burst('ko') >= 40);
  assert.ok(await burst('ja') <= 11);
});

test('support is checked with the browser, not assumed from the API', async () => {
  const support = async (Translator, target = 'en') => {
    const context = vm.createContext({ Translator, chrome: { runtime: { onMessage: { addListener() {} } } } });
    vm.runInContext(read('models.js'), context);
    return (await vm.runInContext('checkSupport', context)({ target })).supported;
  };
  assert.equal(await support(undefined), false);
  assert.equal(await support({ availability: async () => 'unavailable' }), false);
  assert.equal(await support({ availability: async () => { throw new Error('blocked'); } }), false);
  assert.equal(await support({ availability: async () => 'downloadable' }), true);
  const asked = [];
  await support({ availability: async (pair) => { asked.push(pair.sourceLanguage); return 'unavailable'; } }, 'ja');
  assert.deepEqual(asked, ['es', 'en']);
});

test('Google is credited once, on the newest line it translated', () => {
  const made = [];
  const run = loadContent({
    document: {
      addEventListener() {}, hidden: false,
      createElement(tag) {
        const node = { tag, style: {}, dataset: {}, children: [], classList: { toggle() {} }, setAttribute() {},
          appendChild(child) { child.parent = this; } };
        made.push(node);
        return node;
      }
    }
  });
  const rows = ['gtx', 'local', 'official', 'dictionary'].map((engine) => {
    const row = { isConnected: true, querySelector: () => null, appendChild(span) { this.span = span; } };
    run('(row, engine) => { adapter = ADAPTERS[2]; append(row, "hi", { engine, ms: 1 }); }')(row, engine);
    return row;
  });
  const links = made.filter((node) => node.tag === 'a');
  assert.equal(links.length, 1);
  assert.equal(links[0].href, 'https://translate.google.com');
  assert.equal(links[0].parent, rows[2].span);
});

test('settings link to the privacy policy, and every engine is covered by it', () => {
  assert.match(read('popup.html'), /github\.io\/GGTranslate\/privacy\.html/);
  const policy = read('PRIVACY.md');
  for (const name of ['On-device translator', 'Offline packs', 'Azure Translator', 'Google Cloud', 'Local LLM', 'DeepL', 'Free Google']) {
    assert.ok(policy.includes(name), name);
  }
  // A permission that the policy does not explain should not be added unnoticed.
  const manifest = JSON.parse(read('manifest.json'));
  assert.deepEqual(manifest.permissions, ['storage', 'offscreen']);
  assert.equal(manifest.web_accessible_resources, undefined);
});
