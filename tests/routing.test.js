const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground, loadContent } = require('./helpers');

const KEY = 'k'.repeat(30);
const quick = { id: 'fixture', url: 'chrome-extension://fixture/quick.html' };

function start({ sync, local, respond = () => ({}), ...options } = {}) {
  const world = createWorld({ sync: { ...sync }, local: { ...local }, ...options });
  world.signals = [];
  return { world, worker: startBackground(world, respond), restart: () => startBackground(world, respond) };
}

async function settle(world, promise) {
  await world.run();
  return promise;
}

test('a corrected setting lifts a pause and signals open chats even if the worker was asleep', async () => {
  for (const [engine, change] of [
    ['official', { local: { googleApiKey: 'n'.repeat(30) } }],
    ['local', { sync: { localUrl: 'http://127.0.0.1:4321/v1/chat/completions' } }]
  ]) {
    let broken = true;
    const { world, worker, restart } = start({
      sync: { priority1: engine, priority2: 'none' }, local: { googleApiKey: KEY }, respond: () => broken ? { status: 403 } : {}
    });
    assert.match((await settle(world, worker.translate('하나'))).error, /check the API key|refused/);
    assert.ok(world.local.pausedUntil[engine] > world.now);
    broken = false;
    // A new worker has no settings in memory when the save wakes it.
    const woken = restart();
    world.signals.length = 0;
    if (change.local) await woken.setLocal(change.local);
    else await woken.set(change.sync);
    await world.run(1000);
    assert.equal(world.local.pausedUntil[engine], undefined);
    assert.deepEqual(world.signals, ['routes_changed']);
    assert.equal((await settle(world, woken.translate('둘'))).translation, 'EN 둘');
  }
});

test('an unrelated save on a sleeping worker keeps the pause and any waiting message', async () => {
  const { world, restart } = start({
    sync: { priority1: 'official', priority2: 'gtx' }, local: { googleApiKey: KEY, pausedUntil: { official: Date.UTC(2026, 0, 15, 20, 4) } }
  });
  const woken = restart();
  const waiting = woken.translate('하나');
  await woken.set({ skippedLanguages: 'ja' });
  assert.equal((await settle(world, waiting)).engine, 'gtx');
  assert.ok(world.local.pausedUntil.official);
});

test('Free Google shares one request, keeps answers in order and hides languages the reader knows', async () => {
  const answers = [['hola', 'es'], ['I love Pokemon', 'en'], ['hello friend', 'en'], ['good luck', 'pt'], [null, 'ko']];
  const { world, worker } = start({
    sync: { skippedLanguages: 'pt', priority2: 'none' }, respond: () => ({ json: answers })
  });
  const texts = ['a & b=c', 'adoro Pokémon', 'hello 친구', 'boa sorte', '빈칸'];
  const results = await settle(world, Promise.all(texts.map((text) => worker.translate(text))));
  const [request] = worker.requests;
  assert.equal(worker.requests.length, 1);
  assert.deepEqual(request.text, texts);
  assert.match(request.url, /translate_a\/t\?client=gtx&sl=auto&tl=en$/);
  assert.equal(request.options.method, 'POST');
  assert.ok(texts.every((text) => !request.url.includes(encodeURIComponent(text))));
  assert.deepEqual(results.slice(0, 4).map((r) => r.translation), ['hola', '', 'hello friend', '']);
  assert.match(results[4].error, /unexpected answer/);
  assert.equal(world.local.usage.gtxDaily, 1);
});

test('a short Free Google answer is rejected instead of being matched to the wrong lines', async () => {
  const { world, worker } = start({ sync: { priority2: 'none' }, respond: () => ({ json: [['one', 'ko']] }) });
  const results = await settle(world, Promise.all(['하나', '둘'].map((text) => worker.translate(text))));
  assert.ok(results.every((r) => /unexpected answer/.test(r.error)));
});

test('a slow local backup runs beside Free Google and is skipped once waiting would be quicker', async () => {
  const { world, worker } = start({
    sync: { priority2: 'local' }, local: { busyEngine: 'local' }, respond: ({ engine }) => ({ delay: engine === 'local' ? 17000 : 100 })
  });
  const pending = [];
  for (let i = 0; i < 30; i++) {
    pending.push(worker.translate('안녕 ' + i));
    await world.run(1000);
  }
  await world.run();
  const answers = await Promise.all(pending);
  assert.ok(answers.every((r) => r.success));
  assert.equal(answers.filter((r) => r.engine === 'local').length, 1);
  assert.ok(answers.filter((r) => r.engine === 'gtx').every((r) => r.took <= 5200));
});

test('testing a slow local engine does not hold up chat', async () => {
  const { world, worker } = start({ sync: { priority2: 'local' }, respond: ({ engine }) => ({ delay: engine === 'local' ? 30000 : 100 }) });
  const check = worker.send({ type: 'engine_test', engine: 'local', source: 'ko' });
  await world.run(100);
  const chat = worker.translate('안녕');
  await world.run(500);
  assert.equal((await chat).engine, 'gtx');
  assert.equal((await settle(world, check)).engine, 'local');
});

test('a Free Google wait does not hold up a test of another engine, and closing the tab stops the wait', async () => {
  const { world, worker } = start({ sync: { gtxRpm: 1 }, local: { googleApiKey: KEY } });
  await Promise.all([worker.translate('하나'), world.run(500)]);
  const waiting = worker.translate('둘');
  await world.run(500);
  const check = worker.send({ type: 'engine_test', engine: 'official', source: 'ko' });
  await world.run(500);
  assert.equal((await check).engine, 'official');
  worker.closeTab(1);
  assert.equal((await waiting).skipped, 'cancelled');
  await world.run();
  assert.deepEqual(worker.requests.map((r) => r.engine), ['gtx', 'official']);
});

test('one-line engines keep ten recent messages, including after a large batch fails', async () => {
  const lines = Array.from({ length: 40 }, (_, i) => '줄 ' + i);
  for (const sync of [{ priority1: 'local', priority2: 'none' }, { priority1: 'gtx', priority2: 'local' }]) {
    const { world, worker } = start({ sync, respond: ({ engine }) => engine === 'gtx' ? { status: 429 } : { delay: 500 } });
    const results = await settle(world, Promise.all(lines.map((text) => worker.translate(text))));
    const done = results.map((r, i) => r.success && i).filter((i) => i !== false);
    assert.deepEqual(done, [30, 31, 32, 33, 34, 35, 36, 37, 38, 39]);
    assert.equal(results.filter((r) => r.skipped === 'overflow' || /too many requests/.test(r.error || '')).length, 30);
  }
});

test('the toolbar shows a lasting status until an engine is available again', async () => {
  const { world, worker } = start({ sync: { priority2: 'none', gtxHourlyLimit: 2, gtxRpm: 120 } });
  const status = () => worker.send({ type: 'route_status' }, quick);
  assert.deepEqual(JSON.parse(JSON.stringify(await status())), { state: 'ready', message: 'Free Google', left: 2, limit: 2 });
  for (const text of ['하나', '둘', '셋']) {
    worker.translate(text);
    await world.run(1000);
  }
  assert.equal(world.badge, '!');
  assert.match(world.title, /hourly limit reached/);
  const blocked = await status();
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.retryAt, worker.requests[0].at + 3600000);
  assert.equal(await worker.send({ type: 'route_status' }, { tab: { id: 1 }, id: 'fixture', url: 'https://www.twitch.tv/x' }), undefined);
  await world.run(61 * 60000);
  assert.equal((await status()).state, 'ready');
  assert.equal(world.badge, '');
  await worker.set({ enabled: false });
  assert.equal((await status()).state, 'off');
});

test('upgrades keep plain Latin detection off unless it was chosen, new installations use it', async () => {
  for (const [previous, saved, expected] of [
    ['0.4.0', undefined, false], ['0.1.0', undefined, false], ['0.4.0', true, true], ['0.5.0', undefined, undefined], [undefined, undefined, undefined]
  ]) {
    const { world, worker } = start({ sync: saved === undefined ? {} : { detectLatin: saved } });
    worker.install(previous);
    await world.run();
    assert.equal(world.sync.detectLatin, expected, String(previous));
  }
  assert.equal(loadContent()('CONTENT_DEFAULTS.detectLatin'), true);
});

test('a page left over from an update asks once for a refresh, and stays quiet when switched off', () => {
  for (const enabled of [true, false]) {
    const shown = [];
    const run = loadContent({ clearInterval() {}, clearTimeout() {}, document: {
      hidden: false, addEventListener() {}, body: { appendChild: (node) => shown.push(node) },
      createElement: () => ({ classList: { add() {} }, setAttribute() {}, addEventListener() {}, append() {}, remove() {} })
    } });
    run(`settings.enabled = ${enabled}; chatContainer = {}; watchChat(); watchChat();`);
    assert.equal(shown.length, enabled ? 1 : 0);
    if (enabled) assert.match(shown[0].textContent, /Refresh this tab/);
  }
});
