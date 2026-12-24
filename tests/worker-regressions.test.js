const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground } = require('./helpers');

const KEY = 'unit-test-placeholder';
const only = (engine) => ({ priority1: engine, priority2: 'none', priority3: 'none' });
const ok = () => ({});
const minute = 60000;

async function send(world, worker, text = 'こんにちは') {
  const pending = worker.translate(text);
  await world.run();
  return pending;
}

test('the free engine pauses on opaque redirects, HTTP redirects and HTML block pages', async () => {
  for (const block of [{ status: 0, type: 'opaqueredirect' }, { status: 302 }, { contentType: 'text/html; charset=UTF-8' }]) {
    const world = createWorld();
    const worker = startBackground(world, () => block);
    const first = await send(world, worker);
    assert.equal(first.success, false);
    assert.equal(worker.requests[0].options.redirect, 'manual');
    assert.equal(world.local.usage.gtxDaily, 1);
    assert.equal(world.local.pausedUntil.gtx, world.now + 15 * minute);
    const restarted = startBackground(world, ok);
    assert.match((await send(world, restarted)).error, /paused/);
    assert.equal(restarted.requests.length, 0);
    await world.run(15 * minute);
    assert.ok((await send(world, restarted)).success);
  }
});

test('switching to local only during the rate limit wait prevents a Google send', async () => {
  const world = createWorld({ sync: { gtxRpm: 1 } });
  const worker = startBackground(world, ok);
  await send(world, worker);
  const waiting = worker.translate('草');
  await world.run(1000);
  await worker.set(only('local'));
  const next = await send(world, worker, '草');
  assert.equal((await waiting).skipped, 'cancelled');
  assert.equal(next.took, 100);
  assert.deepEqual(worker.requests.map((r) => r.engine), ['gtx', 'local']);
  assert.equal(world.local.usage.gtxDaily, 1);
});

test('disabling, changing a key or changing priorities stops fallback during a request', async () => {
  for (const change of [
    (worker) => worker.set({ enabled: false }),
    (worker) => worker.setLocal({ googleApiKey: 'replacement-test-key' }),
    (worker) => worker.set(only('local'))
  ]) {
    const world = createWorld({ local: { googleApiKey: KEY } });
    const worker = startBackground(world, () => ({ status: 500, delay: 5000 }));
    const pending = worker.translate('я');
    await world.run(50);
    await change(worker);
    await world.run();
    assert.equal((await pending).skipped, 'cancelled');
    assert.equal(worker.requests.length, 1);
    assert.ok(worker.requests[0].options.signal.aborted);
    assert.equal(world.local.usage.officialMonthlyChars, 0);
    assert.equal(world.local.usage.gtxDaily, 1);
  }
});

test('cancelling during a slow count write rolls back an unsent request', async () => {
  for (const engine of ['official', 'gtx']) {
    const world = createWorld({ sync: only(engine), local: { googleApiKey: KEY } });
    world.onWrite = (_, items) => items.usage && world.wait(1000);
    const worker = startBackground(world, ok);
    const pending = worker.translate('тест');
    await world.run(10);
    await worker.set({ enabled: false });
    await world.run();
    assert.equal((await pending).skipped, 'cancelled');
    assert.equal(worker.requests.length, 0);
    assert.equal(world.local.usage.gtxDaily, 0);
    assert.equal(world.local.usage.officialMonthlyChars, 0);
  }
});

test('a dispatched Cloud request stays counted after cancellation', async () => {
  const world = createWorld({ sync: only('official'), local: { googleApiKey: KEY } });
  const worker = startBackground(world, () => ({ bodyDelay: 3000 }));
  const pending = worker.translate('тест');
  await world.run(200);
  worker.closeTab(1);
  await world.run();
  assert.equal((await pending).skipped, 'cancelled');
  assert.equal(worker.requests.length, 1);
  assert.equal(world.local.usage.officialMonthlyChars, 4);
});

test('failed startup is closed to all engines and recovers without losing usage', async () => {
  for (const failure of ['access', 'sync', 'local', 'migration']) {
    const usage = { officialMonth: '0-2026', officialMonthlyChars: 400000 };
    const world = createWorld({ sync: only('local'), local: { usage: { ...usage }, googleApiKey: KEY } });
    world.failAccessLevel = failure === 'access';
    world.onRead = (area, names) => {
      if ((area === 'sync' && names.includes('enabled') && failure === 'sync') ||
          (area === 'local' && names.includes('pausedUntil') && failure === 'local') ||
          (names.includes('stats') && failure === 'migration')) throw new Error('read failure');
    };
    const worker = startBackground(world, ok);
    const pending = [worker.translate('初'), worker.translate('次')];
    await world.run();
    assert.equal(await worker.settingsReady(), false, failure);
    for (const response of await Promise.all(pending)) assert.match(response.error, /load settings/);
    assert.equal(worker.requests.length, 0, failure);
    assert.deepEqual(world.local.usage, usage);
    world.failAccessLevel = false;
    world.onRead = undefined;
    assert.equal((await send(world, worker)).success, true);
    assert.deepEqual(worker.requests.map((r) => r.engine), ['local']);
    await worker.set({ ...only('official'), officialMonthlyLimit: 400001 });
    assert.match((await send(world, worker)).error, /monthly limit/);
    assert.deepEqual(world.local.usage, usage);
  }
});

test('a slow startup read cannot overwrite a newer decision to switch off', async () => {
  const world = createWorld();
  world.onRead = (area, names) => area === 'sync' && names.includes('enabled') && world.wait(100);
  const worker = startBackground(world, ok);
  const pending = worker.translate('空');
  await world.run(20);
  await worker.set({ enabled: false });
  await world.run();
  assert.equal((await pending).skipped, 'cancelled');
  assert.equal(worker.requests.length, 0);
});

test('new installs require local opt-in, upgrades keep the fallback unless explicitly disabled', async () => {
  for (const [previous, saved, useLocal] of [
    [undefined, {}, false],
    [undefined, { priority3: 'local' }, true],
    ['0.1.0', {}, true],
    ['0.2.0', {}, true],
    ['0.2.0', { priority3: 'none' }, false],
    ['0.2.1', {}, false]
  ]) {
    const world = createWorld({ sync: { gtxDailyLimit: 0, ...saved } });
    const worker = startBackground(world, ok);
    worker.install(previous);
    await world.run();
    if (saved.priority3 !== undefined) assert.equal(world.local.legacyLocalFallback, undefined);
    assert.equal((await send(world, worker)).success, useLocal);
    assert.deepEqual(worker.requests.map((r) => r.engine), useLocal ? ['local'] : []);
    const restarted = startBackground(world, ok);
    assert.equal((await send(world, restarted)).success, useLocal);
    assert.deepEqual(world.sync, { gtxDailyLimit: 0, ...saved, ...(previous && { detectLatin: false }) });
  }
});

test('offline local servers get a one-minute pause that a new address can clear', async () => {
  const world = createWorld({ sync: only('local') });
  const worker = startBackground(world, () => ({ networkError: true }));
  assert.match((await send(world, worker)).error, /could not connect/);
  assert.match((await send(world, worker)).error, /paused/);
  assert.equal(worker.requests.length, 1);
  const restarted = startBackground(world, ok);
  assert.match((await send(world, restarted)).error, /paused/);
  await restarted.set({ localUrl: 'http://127.0.0.1:9999/v1/chat/completions' });
  assert.ok((await send(world, restarted)).success);
});

test('a stalled local response body times out and pauses even with an AbortError', async () => {
  const world = createWorld({ sync: only('local') });
  const worker = startBackground(world, () => ({ bodyDelay: Infinity }));
  const first = await send(world, worker);
  assert.match(first.error, /took too long/);
  assert.equal(first.took, minute);
  assert.match((await send(world, worker)).error, /paused/);
  assert.equal(worker.requests.length, 1);
});

test('a legacy or synced non-local address is rejected at dispatch, and redirects are never followed', async () => {
  const world = createWorld({ sync: { ...only('local'), localUrl: 'http://192.0.2.1:1234' } });
  const worker = startBackground(world, () => ({ status: 0, type: 'opaqueredirect' }));
  for (const address of [null, 'https://example.org', 'http://localhost.example.org', 'http://localhost@example.org']) {
    if (address) await worker.set({ localUrl: address });
    assert.match((await send(world, worker)).error, /localhost/);
  }
  assert.equal(worker.requests.length, 0);
  await worker.set({ localUrl: 'http://localhost:1234/v1/chat/completions' });
  assert.match((await send(world, worker)).error, /redirected/);
  assert.equal(worker.requests[0].options.redirect, 'manual');
});

test('completed reasoning is removed, missing delimiters and truncated completions are withheld', async () => {
  for (const [content, finish_reason, expected] of [
    ['<think>internal\nnotes</think> result', 'stop', 'result'],
    ['<THINK>notes</THINK>finished', undefined, 'finished'],
    ['<think>internal', undefined],
    ['internal</think>answer', 'stop'],
    ['<thinking>internal', 'stop'],
    ['cut off', 'length']
  ]) {
    const world = createWorld({ sync: only('local') });
    const worker = startBackground(world, () => ({ json: { choices: [{ message: { content }, finish_reason }] } }));
    const response = await send(world, worker);
    assert.equal(response.translation, expected);
    if (!expected) assert.equal(response.error, 'Local LLM: incomplete answer');
  }
});

test('cached and pending repeats cannot evict distinct messages or wait for a slow request', async () => {
  const world = createWorld({ sync: only('local') });
  const worker = startBackground(world, (r) => r.text === '遅い' ? { delay: 20000 } : {});
  await send(world, worker, '済');
  const slow = worker.translate('遅い');
  await world.run(10);
  const fresh = Array.from({ length: 5 }, (_, i) => worker.translate(`次${i}`));
  const cached = Array.from({ length: 12 }, () => worker.translate('済'));
  const shared = Array.from({ length: 12 }, () => worker.translate('次0'));
  await world.run();
  assert.ok((await Promise.all(cached)).every((response) => response.took === 0 && response.success));
  assert.ok((await Promise.all([slow, ...fresh, ...shared])).every((response) => response.success));
  assert.equal(worker.requests.length, 7);
});

test('cancelling a duplicate in one tab does not cancel the other tab', async () => {
  const world = createWorld();
  const worker = startBackground(world, ok);
  const a = worker.translate('草', 1);
  await world.run(10);
  const b = worker.translate(' 草 ', 2);
  worker.cancel(1);
  await world.run();
  assert.equal((await a).skipped, 'cancelled');
  assert.equal((await b).translation, 'EN 草');
  assert.equal(worker.requests.length, 1);
  assert.equal(worker.requests[0].options.signal.aborted, false);
});

test('a cancelled slow local fetch releases the queue and the same line can be requested again', async () => {
  const world = createWorld({ sync: only('local') });
  const worker = startBackground(world, (r) => r.text === '最初' && worker.requests.length === 1 ? { delay: Infinity } : {});
  const first = worker.translate('最初', 1);
  await world.run(10);
  const second = worker.translate('他', 2);
  worker.cancel(1);
  const retry = worker.translate('最初', 1);
  await world.run();
  assert.equal((await first).skipped, 'cancelled');
  assert.equal((await second).took, 100);
  assert.equal((await retry).translation, 'EN 最初');
  assert.equal(worker.requests.length, 3);
  assert.ok(worker.requests[0].options.signal.aborted);
  assert.equal(world.local.pausedUntil, undefined);
});

test('cancelled results never repopulate the cache and new limits invalidate prior translations', async () => {
  const world = createWorld({ sync: only('local') });
  const worker = startBackground(world, () => ({ delay: 10, bodyDelay: 200 }));
  const pending = worker.translate('草');
  await world.run(30);
  await worker.set({ localPrompt: 'new' });
  assert.equal((await pending).skipped, 'cancelled');
  assert.ok((await send(world, worker, '草')).success);
  assert.equal(worker.requests.length, 2);
  await worker.set({ color: '#ffffff' });
  assert.equal((await send(world, worker, '草')).took, 0);
  await worker.set(only('gtx'));
  assert.ok((await send(world, worker, '草')).success);
  await worker.set({ gtxDailyLimit: 0 });
  assert.match((await send(world, worker, '草')).error, /turned off/);
  assert.deepEqual(worker.requests.map((r) => r.engine), ['local', 'local', 'gtx']);
});

test('a change of Cloud key invalidates the cache and clears a previous refusal', async () => {
  const world = createWorld({ sync: only('official'), local: { googleApiKey: KEY } });
  const worker = startBackground(world, (r) => r.text === '空' ? { status: 403 } : {});
  await send(world, worker, '雨');
  await send(world, worker, '空');
  await worker.setLocal({ googleApiKey: 'new-key' });
  assert.ok((await send(world, worker, '雨')).success);
  assert.equal(worker.requests.length, 3);
  assert.equal(worker.requests[2].options.headers['X-Goog-Api-Key'], 'new-key');
});

test('a refused Cloud request pauses the engine even if the usage refund fails', async () => {
  for (const status of [403, 429]) {
    const world = createWorld({ sync: only('official'), local: { googleApiKey: KEY } });
    let writes = 0;
    world.onWrite = (_, items) => {
      if (items.usage && ++writes === 2) throw new Error('refund write failed');
    };
    const worker = startBackground(world, () => ({ status }));
    const first = await send(world, worker);
    assert.match(first.error, status === 403 ? /request refused/ : /too many requests/);
    assert.match((await send(world, worker)).error, /paused/);
    assert.equal(worker.requests.length, 1);
    assert.equal(world.local.pausedUntil.official, world.now + 5 * minute);
    const restarted = startBackground(world, ok);
    assert.match((await send(world, restarted)).error, /paused/);
    await world.run(5 * minute);
    assert.ok((await send(world, restarted)).success);
  }
});

test('a clock rollback cannot turn a 5-second interval into a multi-hour stall', async () => {
  const world = createWorld();
  world.local.usage = { gtxTimestamps: [world.now + 3 * 60 * minute] };
  const worker = startBackground(world, ok);
  const first = await send(world, worker);
  assert.ok(first.success);
  assert.equal(first.took, 5100);
  assert.equal(world.local.usage.gtxTimestamps.length, 2);
  world.now -= 5 * minute;
  assert.equal((await send(world, worker, '次')).took, 5100);
});

test('a full hourly bucket ages out across restarts after a backward clock correction', async () => {
  const world = createWorld({ sync: { gtxHourlyLimit: 1 } });
  world.local.usage = { gtxTimestamps: [world.now + 3 * 60 * minute] };
  const first = startBackground(world, ok);
  assert.match((await send(world, first)).error, /hourly limit/);
  await world.run(61 * minute);
  assert.ok((await send(world, startBackground(world, ok))).success);
});

test('a wait over midnight consumes the next day’s allowance', async () => {
  const start = new Date(2026, 0, 10, 23, 59, 59).getTime();
  const world = createWorld({ start, sync: { gtxDailyLimit: 2 } });
  const worker = startBackground(world, ok);
  const pending = [];
  for (const text of ['一', '二', '三', '四']) {
    pending.push(worker.translate(text));
    await world.run(5200);
  }
  await world.run();
  const answers = await Promise.all(pending);
  assert.equal(worker.requests.length, 3);
  assert.match(answers[3].error, /daily limit/);
  assert.equal(world.local.usage.gtxDay, new Date(start + 1000).toDateString());
  assert.equal(world.local.usage.gtxDaily, 2);
});

test('a quota write crossing midnight is rebooked before dispatch for both Google engines', async () => {
  for (const engine of ['official', 'gtx']) {
    const start = new Date(2026, 0, 10, 23, 59, 59, 900).getTime();
    const world = createWorld({ start, sync: only(engine), local: { googleApiKey: KEY } });
    world.onWrite = (_, items) => items.usage && world.wait(250);
    const worker = startBackground(world, ok);
    assert.ok((await send(world, worker, '日')).success);
    const usage = world.local.usage;
    assert.equal(usage.gtxDay, new Date(world.now).toDateString());
    assert.equal(usage.officialDay, usage.gtxDay);
    assert.equal(usage.gtxDaily + usage.officialDailyChars, 1);
    assert.equal(worker.requests.length, 1);
  }
});

test('a backward clock change across midnight does not grant a second daily budget', async () => {
  for (const engine of ['gtx', 'official']) {
    const start = new Date(2026, 0, 15, 0, 1).getTime();
    const world = createWorld({ start, sync: { ...only(engine), gtxDailyLimit: 1, officialDailyLimit: 1 }, local: { googleApiKey: KEY } });
    const worker = startBackground(world, ok);
    assert.ok((await send(world, worker, '朝')).success);
    world.now -= 2 * minute;
    assert.match((await send(world, worker, '夜')).error, /daily limit/);
    world.now = start + minute;
    assert.match((await send(world, worker, '日')).error, /daily limit/);
    assert.equal(worker.requests.length, 1);
  }
});

test('a rollback across a Pacific billing boundary cannot reset the Cloud allowance', async () => {
  const start = Date.UTC(2026, 0, 1, 8, 1);
  const world = createWorld({ start, sync: { ...only('official'), officialMonthlyLimit: 2 }, local: { googleApiKey: KEY } });
  const worker = startBackground(world, ok);
  assert.ok((await send(world, worker, '日')).success);
  world.now -= 2 * minute;
  assert.ok((await send(world, worker, '月')).success);
  world.now = start + minute;
  assert.match((await send(world, startBackground(world, ok), '年')).error, /monthly limit/);
  assert.equal(world.local.usage.officialMonthlyChars, 2);
});
