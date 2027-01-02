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

test('an answer from a shared Free Google request is not kept as one for the language of a channel', async () => {
  const world = createWorld({ sync: { priority2: 'none' } });
  const worker = startBackground(world, () => {});
  const hinted = () => worker.translate('大丈夫', 1, { source: 'ja', assume: true });
  const ask = async (...lines) => { await world.run(20000); await Promise.all(lines); return worker.requests.map(({ url }) => new URL(url).searchParams.get('sl')); };
  assert.deepEqual(await ask(hinted(), worker.translate('안녕하세요', 1, { source: 'ko' })), ['auto']);
  assert.deepEqual(await ask(hinted()), ['auto', 'ja']);
  assert.deepEqual(await ask(hinted()), ['auto', 'ja']);
});

test('chat goes into Traditional Chinese when browser sync says so', async () => {
  const world = createWorld({ sync: { targetLanguage: 'zh', targetScript: 'Hant' } });
  const worker = startBackground(world, () => {});
  const into = async (text) => { const line = worker.translate(text); await world.run(20000); await line; return new URL(worker.requests.at(-1).url).searchParams.get('tl'); };
  assert.equal(await into('안녕'), 'zh-TW');
  // An answer in one of the two is no answer in the other.
  await worker.set({ targetScript: '' });
  assert.equal(await into('안녕'), 'zh-CN');
});

test('the toolbar hears about lines that a page had to leave out', async () => {
  const world = createWorld();
  const worker = startBackground(world, () => {});
  const behind = async () => Boolean((await worker.send({ type: 'route_status' }, { id: 'fixture', url: 'chrome-extension://fixture/quick.html' })).behind);
  await world.run(100);
  const tell = (lines) => worker.send({ type: 'left_out', lines }, { tab: { id: 1 } });
  for (const lines of [0, -3, 1.5, '20', undefined, 2]) await tell(lines);
  assert.equal(await behind(), false);
  await tell(20);
  assert.equal(await behind(), true);
  await world.run(6 * 60000);
  assert.equal(await behind(), false);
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

// A Local LLM first and an online backup, with what each took and when.
async function busyChat({ order = ['local', 'gtx'], busyEngine = 'gtx', lines, every, took = { local: 2000 }, ...options }) {
  const { world, worker } = start({
    sync: { ...Object.fromEntries([0, 1, 2, 3].map((i) => ['priority' + (i + 1), order[i] || 'none'])), ...options.sync },
    local: { busyEngine, googleApiKey: KEY, ...options.local },
    respond: options.respond || (({ engine }) => ({ delay: took[engine] ?? 100 }))
  });
  const pending = [];
  for (let i = 0; i < lines; i++) {
    pending.push(worker.translate('안녕 ' + i));
    if (every) await world.run(every);
  }
  const answers = await settle(world, Promise.all(pending));
  return { world, worker, answers, engines: answers.map((answer) => answer.engine || answer.skipped || answer.error) };
}

test('a busy chat backup takes the lines that a local engine would keep waiting', async () => {
  const { answers, engines, worker } = await busyChat({ lines: 60, every: 500 });
  assert.ok(answers.every((answer) => answer.success), String(engines));
  const local = answers.filter((answer) => answer.engine === 'local');
  // Two seconds each for half a minute, so the computer never stops working.
  assert.ok(local.length >= 14, String(local.length));
  assert.ok(answers.every((answer) => answer.took <= 7500), String(answers.map((answer) => answer.took)));
  // The rest shares a few requests.
  assert.ok(worker.requests.filter(({ engine }) => engine === 'gtx').length <= 8);
  // Without it, a local engine that can't keep up leaves lines out.
  const alone = await busyChat({ lines: 60, every: 500, busyEngine: '' });
  assert.ok(alone.engines.includes('overflow'));
  assert.equal(alone.engines.includes('gtx'), false);
});

test('a busy chat backup gets nothing while an engine on this device keeps up', async () => {
  for (const [lines, every, took] of [[30, 2500, 2000], [12, 700, 400], [2, 0, 2000]]) {
    const { engines } = await busyChat({ lines, every, took: { local: took } });
    assert.deepEqual([...new Set(engines)], ['local'], `${lines} lines, one every ${every} ms, ${took} ms each`);
  }
  // Being the backup changes nothing for an engine that comes first, or that isn't in use.
  assert.deepEqual([...new Set((await busyChat({ lines: 8, every: 500, busyEngine: 'local' })).engines)], ['local']);
  assert.equal((await busyChat({ lines: 20, every: 200, busyEngine: 'azure' })).engines.includes('azure'), false);
});

test('a busy chat backup stays behind Local only, the answer about going online and its own limits', async () => {
  for (const [local, sync] of [[{ offlineOnly: true }], [{ onlineAllowed: false }], [{}, { gtxHourlyLimit: 0 }]]) {
    const { engines, worker } = await busyChat({ lines: 30, every: 300, local, sync });
    assert.equal(engines.includes('gtx'), false);
    assert.ok(worker.requests.every(({ engine }) => engine === 'local'));
  }
  // A paid backup stops at its cap, and the count is right to the character.
  const { world, answers, worker } = await busyChat({ order: ['local', 'official'], busyEngine: 'official', lines: 40, every: 200, sync: { officialDailyLimit: 60 } });
  const spent = worker.requests.filter(({ engine }) => engine === 'official').flatMap(({ text }) => [text].flat()).join('').length;
  assert.ok(spent > 0 && spent <= 60, String(spent));
  assert.equal(world.local.usage.officialDailyChars, spent);
  assert.ok(answers.some((answer) => answer.engine === 'local'));
});

test('a backup with a few characters left does not make chat late', async () => {
  const slowest = async (officialDailyLimit) => Math.max(...(await busyChat({ order: ['local', 'official'], busyEngine: 'official', lines: 60, every: 1000,
    sync: { officialDailyLimit }, took: { local: 2000 } })).answers.map((answer) => answer.took || 0));
  // Not one of these lines fits in three characters, so the queue is as short as with nothing left.
  assert.ok(await slowest(3) <= 25000, String(await slowest(3)));
});

test('beside a busy local engine, online requests still go one at a time', async () => {
  let now = 0, most = 0;
  const { world, worker } = start({
    sync: { priority1: 'local', priority2: 'official', priority3: 'gtx', gtxRpm: 60 }, local: { busyEngine: 'official', googleApiKey: KEY },
    respond: ({ engine }) => {
      if (engine === 'local') return { delay: 3000 };
      most = Math.max(most, ++now);
      world.setTimeout(() => { now--; }, 1500);
      return { delay: 1500 };
    }
  });
  const pending = [];
  for (let i = 0; i < 40; i++) {
    pending.push(worker.translate('안녕 ' + i));
    if (i % 10 === 5) pending.push(worker.send({ type: 'engine_test', engine: 'gtx', source: 'ko' }));
    await world.run(300);
  }
  const answers = await settle(world, Promise.all(pending));
  assert.equal(most, 1);
  assert.ok(answers.every((answer) => answer.success || answer.skipped || answer.error));
  assert.ok(answers.filter((answer) => answer.success).length > 35);
});

test('a local engine that hangs or fails leaves chat to its backup', async () => {
  const hung = await busyChat({ lines: 30, every: 1000, took: { local: 10 * 60000 } });
  assert.ok(hung.engines.filter((engine) => engine === 'gtx').length >= 28, String(hung.engines));
  // Only the line that started it waits until the server is given up on.
  assert.ok(hung.answers.slice(1).every((answer) => answer.took < 8000), String(hung.answers.map((answer) => answer.took)));
  const down = await busyChat({ lines: 10, every: 1000, respond: ({ engine }) => engine === 'local' ? { status: 500 } : {} });
  assert.deepEqual([...new Set(down.engines)], ['gtx']);
  // And the other way round: a backup that fails gives its lines back.
  const back = await busyChat({ order: ['local', 'official'], busyEngine: 'official', lines: 20, every: 500, took: {}, respond: ({ engine }) => engine === 'official' ? { status: 500 } : { delay: 1500 } });
  assert.ok(back.engines.filter((engine) => engine === 'local').length >= 12, String(back.engines));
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

test('an update turns off a backup that never did anything, and keeps one that did', async () => {
  for (const [previous, order, expected] of [
    ['0.14.1', ['local', 'gtx', 'official'], ''], ['0.14.2', ['gtx', 'local', 'official'], 'official'], ['0.15.0', ['local', 'gtx', 'official'], 'official']
  ]) {
    const { world, worker } = start({ sync: Object.fromEntries(order.map((engine, i) => ['priority' + (i + 1), engine])), local: { busyEngine: 'official' } });
    worker.install(previous);
    await world.run();
    assert.equal(world.local.busyEngine, expected, previous + ' ' + order);
  }
});

test('a page left over from an update asks once for a refresh, and stays quiet when switched off', () => {
  for (const enabled of [true, false]) {
    const shown = [];
    let removed = 0;
    const run = loadContent({ clearInterval() {}, clearTimeout() {}, document: {
      hidden: false, addEventListener() {}, body: { appendChild: (node) => shown.push(node) },
      createElement: () => ({ classList: { add() {} }, setAttribute() {}, addEventListener() {}, append() {}, remove() { removed++; } })
    } });
    run(`settings.enabled = ${enabled}; chatContainer = {}; watchChat(); watchChat(); stop();`);
    assert.equal(shown.length, enabled ? 1 : 0);
    assert.equal(removed, 0);
    if (enabled) assert.match(shown[0].textContent, /Refresh this tab/);
  }
});
