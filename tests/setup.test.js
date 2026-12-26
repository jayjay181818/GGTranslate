// A new installation, its choice of first engine, and the credits.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createWorld, startBackground, loadContent, read } = require('./helpers');

const page = 'chrome-extension://fixture/popup.html';
const quick = { id: 'fixture', url: 'chrome-extension://fixture/quick.html' };

// `translator` is what the browser says about its own translator.
async function install(translator, { sync, previous } = {}) {
  const world = createWorld({ sync });
  if (translator !== undefined) {
    world.model = (request) => request.type === 'model_support' ? { supported: translator } : { translation: 'device ' + request.text };
  }
  const worker = startBackground(world, () => ({}));
  worker.install(previous);
  await world.run(20000);
  const send = async (source, text = 'test ' + source) => {
    const reply = worker.translate(text, 1, { source });
    await world.run(3000);
    return (await reply).engine;
  };
  return { world, worker, send };
}

test('a new installation puts a supported on-device translator first, and Free Google covers the rest', async () => {
  const { world, worker, send } = await install(true);
  assert.deepEqual(world.opened, [page + '#welcome']);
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
});

test('a browser without a translator keeps Free Google first', async () => {
  for (const answer of [false, undefined]) {
    const { world, worker, send } = await install(answer);
    assert.equal(world.local.onDeviceFirst, undefined);
    assert.deepEqual(world.opened, [page + '#welcome']);
    assert.equal(await send('ja'), 'gtx');
    assert.equal((await worker.send({ type: 'route_status' }, quick)).prepare, undefined);
  }
});

test('a synced engine order wins, and an upgrade changes nothing', async () => {
  const synced = await install(true, { sync: { priority1: 'gtx', priority2: 'none' } });
  assert.equal(synced.world.opened, undefined);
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
  assert.match(read('popup.html'), /blob\/main\/PRIVACY\.md/);
  const policy = read('PRIVACY.md');
  for (const name of ['On-device translator', 'Offline packs', 'Azure Translator', 'Google Cloud', 'Local LLM', 'DeepL', 'Free Google']) {
    assert.ok(policy.includes(name), name);
  }
  // A permission that the policy does not explain should not be added unnoticed.
  const manifest = JSON.parse(read('manifest.json'));
  assert.deepEqual(manifest.permissions, ['storage', 'offscreen']);
  assert.equal(manifest.web_accessible_resources, undefined);
});
