const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground } = require('./helpers');

test('a toolbar channel exclusion releases only matching waiters and retains other tabs', async () => {
  const { worker, world, requests } = setup(['gtx']);
  const first = worker.translate('공유', 1, { channel: 'alice' });
  const other = worker.translate('공유', 2, { channel: 'bob' });
  const queued = worker.translate('다른', 2, { channel: 'bob' });
  await world.run(25);
  await worker.set({ channels: 'alice' });
  await world.run();
  assert.equal((await first).skipped, 'cancelled');
  assert.ok((await other).success && (await queued).success);
  assert.deepEqual(requests.map((r) => r.text), [['공유', '다른']]);
  assert.equal((await worker.translate('공유', 1, { channel: 'alice' })).skipped, 'filtered');
});

test('busy backup requires explicit device consent and a selected engine after Free Google', async () => {
  for (const [sync, local, order] of [
    [{}, {}, ['gtx', 'azure']],
    [{ busyEngine: 'azure' }, {}, ['gtx', 'azure']],
    [{}, { busyEngine: 'azure' }, ['gtx', 'official']],
    [{ azureDailyLimit: 0 }, { busyEngine: 'azure' }, ['gtx', 'azure']],
    [{}, { busyEngine: 'unknown' }, ['gtx', 'azure']]
  ]) {
    const { send, requests } = setup(order, { sync, local });
    await send('a');
    await send('b');
    assert.deepEqual(requests.map((r) => r.engine), ['gtx', 'gtx']);
    assert.equal(requests[1].at - requests[0].at, 5000);
  }
});

test('busy mode batches on the selected backup, respects caps and returns to Free Google', async () => {
  const { send, requests, world, worker } = setup(['gtx', 'official', 'azure'], {
    sync: { azureDailyLimit: 4 }, local: { busyEngine: 'azure' }
  });
  await send('first');
  const results = await send('ab', 'cd', 'ef');
  assert.deepEqual(results.map((r) => r.engine), ['azure', 'azure', 'gtx']);
  assert.deepEqual(requests[1].text, ['ab', 'cd']);
  assert.equal(world.local.providerUsage.azureDailyChars, 4);
  await world.run(5500);
  await send('next');
  assert.equal(requests.at(-1).engine, 'gtx');
  await worker.setLocal({ offlineOnly: true });
  assert.equal((await send('offline'))[0].success, false);
  assert.equal(requests.length, 4);
});

test('a long batch cannot commit a waiting line to paid backup after a free slot opens', async () => {
  const { send, requests } = setup(['gtx', 'azure'], {
    local: { busyEngine: 'azure' }, respond: ({ engine }) => ({ delay: engine === 'azure' ? 6000 : 100 })
  });
  await send('start');
  const results = await send('a'.repeat(2000), 'b'.repeat(2000), 'c'.repeat(2000));
  assert.deepEqual(results.map((r) => r.engine), ['azure', 'azure', 'gtx']);
  assert.deepEqual(requests.map((r) => r.engine), ['gtx', 'azure', 'gtx']);
});

test('busy backup never changes diagnostic destinations or sends a failed backup twice', async () => {
  const { worker, send, world, requests } = setup(['gtx', 'official'], {
    local: { busyEngine: 'official' }, respond: ({ engine }) => engine === 'official' ? { status: 500 } : {}
  });
  await send('first');
  const test = worker.send({ type: 'engine_test', engine: 'gtx', source: 'ko' });
  await world.run();
  assert.equal((await test).engine, 'gtx');
  await send('next');
  assert.deepEqual(requests.map((r) => r.engine), ['gtx', 'gtx', 'official', 'gtx']);
});

function setup(order, { sync, local, respond = () => ({}), prepare, ...options } = {}) {
  const slots = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`priority${i+1}`, order[i] || 'none']));
  const world = createWorld({
    sync: { ...slots, ...sync },
    local: { googleApiKey: 'google-test-only', azureApiKey: 'azure-test-only', relayEnabled: true, ...local },
    ...options
  });
  world.azureAllowed = true;
  prepare?.(world);
  const worker = startBackground(world, respond);
  async function send(...texts) {
    const result = Promise.all(texts.map((text) => worker.translate(text)));
    await world.run();
    return result;
  }
  return { world, worker, send, requests: worker.requests };
}

for (const engine of ['official', 'azure', 'deepl']) {
  test(`${engine} pairs a burst by position, deduplicates and accounts for each distinct text`, async () => {
    const { world, send, requests } = setup([engine], { sync: { targetLanguage: 'de' } });
    const texts = ['한글', '草', '한글', '🌍!'];
    const results = await send(...texts);
    assert.deepEqual(results.map((r) => r.translation), texts.map((text) => 'EN ' + text));
    assert.deepEqual(results.map((r) => r.engine), Array(4).fill(engine));
    assert.equal(requests.length, 1);
    const [{ options, text, url }] = requests;
    assert.deepEqual(text, [...new Set(texts)]);
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    const data = JSON.parse(options.body);
    if (engine === 'official') {
      assert.equal(data.target, 'de');
      assert.equal(world.local.usage.officialMonthlyChars, 6);
      assert.equal(options.headers['X-Goog-Api-Key'], world.local.googleApiKey);
    }
    if (engine === 'azure') {
      assert.equal(new URL(url).searchParams.get('to'), 'de');
      assert.equal(world.local.providerUsage.azureMonthlyChars, 6);
      assert.equal(options.headers['Ocp-Apim-Subscription-Key'], world.local.azureApiKey);
    }
    if (engine === 'deepl') {
      assert.equal(data.target_lang, 'DE');
      assert.equal(world.local.providerUsage.deeplTotalChars, 6);
      assert.match(url, /^http:\/\/127\.0\.0\.1:17863\//);
    }
    for (const [name, key] of [['official', world.local.googleApiKey], ['azure', world.local.azureApiKey]]) {
      assert.ok(!url.includes(key) && !options.body.includes(key));
      if (engine !== name) assert.ok(!JSON.stringify(options.headers).includes(key));
    }
    assert.ok((await send('草'))[0].cached);
    assert.equal(requests.length, 1);
    assert.ok(!JSON.stringify(world.session).includes('한글'));
  });
}

test('a batch is split around a nearly spent budget and excess jobs use only their own fallback', async () => {
  const { send, requests, world } = setup(['official', 'azure'], { sync: { officialDailyLimit: 5 } });
  const results = await send('abc', 'def', 'xy');
  assert.deepEqual(results.map((r) => r.engine), ['official', 'azure', 'official']);
  assert.deepEqual(requests.map((r) => r.text), [['abc', 'xy'], ['def']]);
  assert.equal(world.local.usage.officialDailyChars, 5);
  assert.equal(world.local.providerUsage.azureDailyChars, 3);
});

test('a short or long response cannot shift answers, and an empty item alone falls back', async () => {
  for (const rows of [[], ['one'], ['one', '', 'extra'], ['one', '']]) {
    const { send, requests } = setup(['azure', 'official'], {
      respond: ({ engine }) => engine === 'azure' ? { json: rows.map((text) => ({ translations: [{ text }] })) } : {}
    });
    const results = await send('first', 'second');
    assert.deepEqual(results.map((r) => r.translation), [rows.length === 2 ? 'one' : 'EN first', 'EN second']);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[1].text, rows.length === 2 ? 'second' : ['first', 'second']);
  }
});

test('cancelling one tab during reservation removes its text, even with a new waiter for a different tab', async () => {
  const { worker, world, requests } = setup(['azure']);
  world.onWrite = (_, items) => items.usage && world.wait(250);
  const batch = [worker.translate('1', 1), worker.translate('22', 2), worker.translate('333', 3)];
  await world.run(25);
  batch.push(worker.translate('333', 4));
  worker.closeTab(2);
  worker.cancel(3);
  await world.run();
  assert.deepEqual((await Promise.all(batch)).map((r) => r.skipped || r.translation), ['EN 1', 'cancelled', 'cancelled', 'EN 333']);
  assert.deepEqual(requests.map((r) => r.text), [['1', '333']]);
  assert.equal(world.local.providerUsage.azureMonthlyChars, 4);
});

test('cancelling one job after dispatch leaves the other answers and full charge intact', async () => {
  const { worker, world, requests } = setup(['official']);
  const batch = ['one', 'two', 'three'].map((text, i) => worker.translate(text, i));
  await world.run(10);
  worker.cancel(1);
  await world.run();
  assert.deepEqual((await Promise.all(batch)).map((r) => r.skipped || r.translation), ['EN one', 'cancelled', 'EN three']);
  assert.equal(world.local.usage.officialDailyChars, 11);
  assert.equal(requests[0].options.signal.aborted, false);
  // It was paid for, so the same line never has to be sent again.
  const next = worker.translate('two');
  await world.run();
  assert.ok((await next).cached);
  assert.equal(requests.length, 1);
  assert.equal(world.local.usage.officialDailyChars, 11);
});

test('strict Local only blocks every cloud and the forwarding loopback relay even on test and sync changes', async () => {
  const { worker, world, send, requests } = setup(['browser', 'gtx', 'official', 'azure', 'deepl', 'local'], { local: { offlineOnly: true } });
  assert.equal((await send('hello'))[0].engine, 'local');
  for (const engine of ['gtx', 'official', 'azure', 'deepl']) {
    assert.match((await worker.send({ type: 'engine_test', engine })).error, /Local only/);
  }
  await worker.set({ offlineOnly: false, priority6: 'none' });
  assert.equal((await send('test'))[0].success, false);
  await worker.setLocal({ offlineOnly: 'false' });
  assert.equal((await send('another'))[0].success, false);
  assert.deepEqual(requests.map((r) => r.engine), ['local']);
  assert.equal(world.local.usage, undefined);
});

test('activating the guard, revoking access or changing a key during an Azure batch aborts it without fallback', async () => {
  for (const action of [
    (w) => w.setLocal({ offlineOnly: true }), (w) => w.permitAzure(false), (w) => w.setLocal({ azureApiKey: 'new' })
  ]) {
    const { worker, world, requests } = setup(['azure', 'gtx'], { respond: () => ({ status: 500 }) });
    const batch = Promise.all(['a', 'bb'].map((s) => worker.translate(s)));
    await world.run(10);
    await action(worker);
    await world.run();
    assert.ok((await batch).every((r) => r.skipped === 'cancelled'));
    assert.equal(requests.length, 1);
    assert.ok(requests[0].options.signal.aborted);
    assert.equal(world.local.providerUsage.azureMonthlyChars, 3);
  }
});

test('cancel during a slow batch write reserves nothing and dispatches nothing', async () => {
  const { worker, world, requests } = setup(['azure', 'gtx']);
  world.onWrite = (_, items) => items.usage && world.wait(100);
  const batch = [worker.translate('a'), worker.translate('bb')];
  await world.run(20);
  await worker.setLocal({ offlineOnly: true });
  await world.run();
  assert.ok((await Promise.all(batch)).every((r) => r.skipped === 'cancelled'));
  assert.equal(requests.length, 0);
  assert.equal(world.local.providerUsage.azureDailyChars, 0);
});

test('unavailable providers, malformed limits, unknown engines and missing grants fail closed', async () => {
  const { worker, requests, send } = setup(['bad', 'azure', 'deepl', 'browser'], {
    local: { relayEnabled: false }, prepare: (world) => { world.azureAllowed = false; }
  });
  assert.equal((await send('test'))[0].success, false);
  worker.permitAzure(true);
  await worker.set({ azureMonthlyLimit: 'unlimited' });
  assert.equal((await send('test'))[0].success, false);
  assert.equal(requests.length, 0);
  await worker.set({ azureMonthlyLimit: 100, azureRegion: 'uksouth' });
  assert.equal((await send('test'))[0].engine, 'azure');
  assert.equal(requests[0].options.headers['Ocp-Apim-Subscription-Region'], 'uksouth');
});

test('refusals and ambiguous failures have distinct accounting and pauses survive restarts', async () => {
  for (const engine of ['azure', 'deepl']) {
    for (const status of [403, 429, 500, 302]) {
      const { world, send } = setup([engine], { respond: () => ({ status }) });
      assert.equal((await send('123'))[0].success, false);
      const count = world.local.providerUsage[engine === 'azure' ? 'azureMonthlyChars' : 'deeplTotalChars'];
      // A server error gets one more try, which may be charged as well.
      assert.equal(count, [403, 429].includes(status) ? 0 : status === 500 && engine === 'azure' ? 6 : 3);
      const worker = startBackground(world, () => ({}));
      const attempt = worker.translate('hello');
      await world.run();
      assert.match((await attempt).error, /paused/);
      assert.equal(worker.requests.length, 0);
    }
  }
});

test('device translation runs only with a source and returns to selected engines on a missing pack', async () => {
  const { world, worker, requests } = setup(['browser', 'local'], {
    prepare(w) { w.model = ({ source, target }) => source === 'ja' ? { translation: target + ' result' } : { error: 'prepare in settings' }; }
  });
  const out = ['ja', 'ko', ''].map((source) => worker.translate('test', 1, { source }));
  await world.run();
  assert.deepEqual((await Promise.all(out)).map((r) => r.engine), ['browser', 'local', 'local']);
  assert.equal(requests.length, 2);
  assert.equal(world.documents, 1);
});

test('TranslateGemma uses a single user prompt, known source and selected target', async () => {
  const { worker, world, send, requests } = setup(['local'], { sync: { localPreset: 'translategemma', targetLanguage: 'fr' } });
  assert.match((await send('hello'))[0].error, /source language/);
  const result = worker.translate('hello', 1, { source: 'en' });
  await world.run();
  assert.ok((await result).success);
  const body = JSON.parse(requests[0].options.body);
  assert.deepEqual(body.messages.map((m) => m.role), ['user']);
  assert.match(body.messages[0].content, /English \(en\) to French \(fr\)/);
  assert.ok(body.messages[0].content.endsWith('\n\n\nhello'));
});

test('only trusted settings can send a fixed diagnostic sample and the selected engine is isolated', async () => {
  const { worker, requests, world } = setup(['azure', 'gtx'], { respond: () => ({ status: 403 }) });
  const request = { type: 'engine_test', engine: 'azure', text: 'untrusted text', source: 'ko' };
  assert.equal(await worker.send(request, { id: 'fixture', tab: { id: 2 }, url: 'https://www.twitch.tv/test' }), undefined);
  const check = worker.send(request);
  await world.run();
  assert.match((await check).error, /API key/);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].text, ['안녕하세요']);
  const status = await worker.send({ type: 'engine_status' });
  assert.equal(status.azure.paused, true);
  assert.equal(status.azure.last.ms, 100);
  assert.ok(!JSON.stringify(status).includes('azure-test-only'));
  assert.match((await worker.send({ type: 'engine_test', engine: 'deepl' })).error, /Choose/);
});

test('an exact dictionary hit is local and respects language and channel filters', async () => {
  const { worker, world, requests } = setup(['gtx'], { sync: { slangEnabled: true, channels: 'foo', skippedLanguages: 'ko' } });
  const batch = [
    worker.translate('8888', 1, { channel: 'bar' }), worker.translate('草', 2, { channel: 'foo' }),
    worker.translate('ㅋㅋㅋ', 1, { source: 'ko' }), worker.translate('草', 1, { channel: 'bar', source: 'ja' })
  ];
  await world.run();
  assert.deepEqual((await Promise.all(batch)).map((r) => r.skipped || r.translation), ['applause', 'filtered', 'filtered', 'lol']);
  assert.equal(requests.length, 0);
});

test('UTC month rollover and rollback do not reset a second Azure budget or reset DeepL totals', async () => {
  const { world, worker, send, requests } = setup(['azure', 'deepl'], {
    sync: { azureMonthlyLimit: 3, deeplTotalLimit: 4 }, start: Date.UTC(2026, 0, 31, 23, 59, 45)
  });
  assert.equal((await send('one'))[0].engine, 'azure');
  assert.equal((await send('ab'))[0].engine, 'deepl');
  await world.run(30000);
  assert.equal((await send('two'))[0].engine, 'azure');
  world.now -= 30000;
  assert.equal((await send('cd'))[0].engine, 'deepl');
  await worker.setLocal({ azureApiKey: 'replacement-only' });
  const restarted = startBackground(world, () => ({}));
  const next = restarted.translate('ef');
  await world.run();
  assert.match((await next).error, /monthly limit/);
  assert.equal(restarted.requests.length, 0);
  assert.equal(requests.length, 4);
  assert.equal(world.local.providerUsage.azureMonthlyChars, 3);
  assert.equal(world.local.providerUsage.deeplTotalChars, 4);
});

test('a batch is rebooked across the UTC month boundary while the Google billing month stays intact', async () => {
  const { send, world, requests } = setup(['azure'], {
    start: Date.UTC(2026, 1, 1) - 25,
    local: { usage: { officialMonth: '0-2026', officialMonthlyChars: 1024 },
      providerUsage: { azureMonth: 2026 * 12, azureMonthlyChars: 100 } }
  });
  world.onWrite = (_, items) => items.usage && world.wait(100);
  assert.ok((await send('a', 'bb')).every((r) => r.success));
  assert.equal(requests.length, 1);
  assert.equal(world.local.providerUsage.azureMonthlyChars, 3);
  assert.equal(world.local.usage.officialMonthlyChars, 1024);
});

test('a cancelled, rebooked or stale paid batch cannot be sent after a failed storage write', async () => {
  for (const mode of ['stale', 'failed-rebook']) {
    const { world, worker, requests } = setup(['azure']);
    let count = 0;
    world.onWrite = async (_, items) => {
      if (!items.usage) return;
      if (++count === 1) await world.wait(mode === 'stale' ? 61000 : 200);
      else if (mode === 'failed-rebook' && count === 2) throw new Error('disk full');
    };
    const batch = [worker.translate('aaa', 1), worker.translate('b', 2)];
    await world.run(100);
    if (mode === 'failed-rebook') worker.closeTab(1);
    await world.run();
    const results = await Promise.all(batch);
    assert.equal(requests.length, 0);
    assert.equal(world.local.providerUsage.azureMonthlyChars, 0);
    if (mode === 'stale') assert.ok(results.every((r) => r.skipped === 'stale'));
    else assert.match(results[1].error, /could not save usage/);
  }
});

test('manual tests never use chat cache or the dictionary, and retry respects the free Google pause', async () => {
  const { world, worker, requests } = setup(['gtx'], {
    sync: { slangEnabled: true, slangDictionary: 'こんにちは = hello' }, respond: () => ({ status: 429 })
  });
  for (const retry of [false, true]) {
    const result = worker.send({ type: 'engine_test', engine: 'gtx', source: 'ja', retry });
    await world.run();
    assert.match((await result).error, retry ? /paused/ : /too many requests/);
  }
  assert.equal(requests.length, 1);
});

test('Google Cloud, Azure and DeepL bound array size, isolate fallback and never forget charges on malformed data', async () => {
  const { send, requests, world } = setup(['official', 'azure', 'deepl'], {
    respond: (r) => r.engine === 'official' ? { json: {} } : {}
  });
  const messages = Array.from({ length: 4 }, (_, i) => 'x'.repeat(1500) + i);
  const results = await send(...messages);
  assert.ok(results.every((r) => r.engine === 'azure'));
  for (const { text } of requests) assert.ok([text].flat().join('').length <= 5000);
  assert.equal(world.local.usage.officialMonthlyChars, 6004);
  assert.equal(world.local.providerUsage.azureMonthlyChars, 6004);
  assert.equal(world.local.providerUsage.deeplTotalChars, 0);
});

test('a full waiting queue does not evict an active failure, a batch fallback or its final error', async () => {
  for (const order of [['gtx'], ['gtx', 'official'], ['azure', 'deepl']]) {
    const { world, worker, requests } = setup(order, {
      respond: ({ engine }) => engine === order[0] ? { status: 503, delay: 1000 } : {}
    });
    const count = order[0] === 'gtx' ? 1 : 10;
    const batch = Array.from({ length: count }, (_, i) => worker.translate('active' + i));
    await world.run(30);
    const waiting = Array.from({ length: 10 }, (_, i) => worker.translate('waiting' + i));
    await world.run();
    const results = await Promise.all(batch);
    if (order.length === 1) assert.match(results[0].error, /too many requests/);
    else assert.ok(results.every((r) => r.engine === order[1]), JSON.stringify(results));
    assert.equal((await Promise.all(waiting)).length, 10);
    for (const request of requests) assert.ok([request.text].flat().length <= 40);
  }
});

test('the actual failure is reported if the last timeout arrives just past the stale cutoff', async () => {
  const { world, send } = setup(['local'], { respond: () => ({ delay: Infinity }) });
  world.onRead = (_, names) => names.includes('enabled') && world.wait(5);
  assert.match((await send('こんにちは'))[0].error, /took too long/);
});

test('first save of empty device settings does not cancel a paid request already in flight', async () => {
  const { world, worker, requests } = setup(['official'], { local: { azureApiKey: undefined, relayEnabled: undefined } });
  const task = worker.translate('test');
  await world.run(20);
  await worker.setLocal({ azureApiKey: '', offlineOnly: false, relayEnabled: false, legacyLocalFallback: false });
  await world.run();
  assert.equal((await task).translation, 'EN test');
  assert.equal(requests[0].options.signal.aborted, false);
});

test('materialising unchanged synced defaults and changing display colours keeps pending work and cache', async () => {
  const { world, worker, requests, send } = setup(['official']);
  const result = worker.translate('before');
  await world.run(10);
  await worker.set({ targetLanguage: 'en', gtxRpm: 12, enabled: true, channels: '',
    detectLatin: true, officialMonthlyLimit: 495000, color: '#abcdef', showEngine: true });
  await world.run();
  assert.ok((await result).success);
  assert.ok((await send('before'))[0].cached);
  assert.equal(requests.length, 1);
});

test('a dictionary hit never queues behind a slow model or overflows', async () => {
  const { world, worker } = setup(['local'], { sync: { slangEnabled: true }, respond: () => ({ delay: 20000 }) });
  worker.translate('waiting');
  await world.run(50);
  const hit = worker.translate('8888');
  for (let i = 0; i < 10; i++) worker.translate('more' + i);
  await world.run();
  assert.deepEqual(await hit, { success: true, translation: 'applause', engine: 'dictionary', ms: 0, took: 0 });
});

test('only timeouts pause the on-device engine, not missing language packs', async () => {
  const { worker, world } = setup(['browser', 'local'], {
    prepare(w) { w.model = () => new Promise(() => {}); }
  });
  const tasks = ['first', 'second'].map((s) => worker.translate(s, 1, { source: 'ja' }));
  await world.run();
  const results = await Promise.all(tasks);
  assert.deepEqual(results.map((r) => r.took), [15100, 15200]);
  assert.ok(world.local.pausedUntil.browser > world.now);
});
