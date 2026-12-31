// What happens to chat when an engine fails for a moment, hangs, or shares its limit with typing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground } = require('./helpers');

const MINUTE = 60000;
const order = (...engines) => Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`priority${i + 1}`, engines[i] || 'none']));
const outcome = (results) => results.reduce((counts, { success, skipped, error }) => {
  const key = success ? 'translated' : skipped || error;
  return { ...counts, [key]: (counts[key] || 0) + 1 };
}, {});
const lines = (worker, count, prefix = '안녕') => Array.from({ length: count }, (_, i) => worker.translate(`${prefix} ${i}`));

test('a brief fault loses no messages: the whole request is tried once more', async () => {
  for (const fault of [{ status: 500 }, { networkError: true }, { delay: 1e9 }]) {
    for (const engine of ['gtx', 'official']) {
      const world = createWorld({ sync: order(engine), local: { googleApiKey: 'x'.repeat(39) } });
      let calls = 0;
      const worker = startBackground(world, () => calls++ ? {} : fault);
      const results = lines(worker, 30);
      await world.run(MINUTE);
      assert.deepEqual(outcome(await Promise.all(results)), { translated: 30 }, JSON.stringify(fault));
      assert.equal(worker.requests.length, 2);
      assert.ok(worker.requests[1].at - worker.requests[0].at >= 4000);
    }
  }
});

test('a brief fault goes to the next engine first, and never repeats a refusal', async () => {
  const world = createWorld({ sync: order('gtx', 'official'), local: { googleApiKey: 'x'.repeat(39) } });
  const worker = startBackground(world, ({ engine }) => engine === 'gtx' ? { status: 500 } : {});
  const results = lines(worker, 3);
  await world.run(1000);
  assert.deepEqual(outcome(await Promise.all(results)), { translated: 3 });
  assert.deepEqual(worker.requests.map((r) => r.engine), ['gtx', 'official']);

  const refused = startBackground(createWorldLike(world, order('gtx')), () => ({ status: 429 }));
  const one = refused.translate('다시');
  await world.run(20 * 1000);
  assert.match((await one).error, /too many requests/);
  assert.equal(refused.requests.length, 1);
});
// The same clock, with nothing stored yet.
function createWorldLike(world, sync) {
  return Object.assign(world, { sync, local: { onlineAllowed: true }, session: {} });
}

test('an engine that keeps failing rests for longer each time, says when it is back, and recovers', async () => {
  const world = createWorld({ sync: order('gtx') });
  let broken = true;
  const worker = startBackground(world, () => broken ? { networkError: true } : {});
  const rests = [];
  for (let i = 0; i < 5; i++) {
    const result = await settle(world, worker.translate(`안녕 ${i}`));
    assert.match(result.error, /could not connect/);
    rests.push(Math.round((result.retryAt - world.now) / 1000));
    world.now = result.retryAt + 1;
  }
  assert.deepEqual(rests, [30, 60, 120, 300, 300]);
  const spent = worker.requests.length;
  assert.ok(spent <= 7, String(spent));
  broken = false;
  assert.equal((await settle(world, worker.translate('돌아왔어'))).success, true);
  // The next fault starts again with a second try.
  broken = true;
  const again = worker.translate('또');
  await world.run(3000);
  broken = false;
  assert.equal((await settle(world, again)).success, true);
});
async function settle(world, promise) {
  let result;
  promise.then((value) => { result = value; });
  while (!result) await world.run(500);
  return result;
}

test('a Local LLM that hangs or refuses never holds up the engine behind it', async () => {
  for (const [mode, answer] of [['hangs', { delay: 1e9 }], ['refuses', { delay: 5, networkError: true }]]) {
    const world = createWorld({ sync: order('local', 'gtx') });
    const worker = startBackground(world, ({ engine }) => engine === 'local' ? answer : {});
    const results = [];
    for (let i = 0; i < 300; i++) {
      results.push(worker.translate(`안녕 ${i}`));
      await world.run(3000);
    }
    await world.run();
    const { translated } = outcome(await Promise.all(results));
    assert.ok(translated >= 297, `${mode}: ${translated}`);
    const tries = worker.requests.filter(({ engine }) => engine === 'local').length;
    // Refusals are cheap, so the server is noticed within a minute of starting. A hang is tried less often.
    assert.ok(mode === 'hangs' ? tries <= 5 : tries >= 10, `${mode}: ${tries} tries`);
  }
});

test('a Local LLM that comes back is used again, and a slow one alone keeps its queue', async () => {
  const world = createWorld({ sync: order('local', 'gtx') });
  let broken = true;
  const worker = startBackground(world, ({ engine }) => engine === 'local' && broken ? { networkError: true } : {});
  assert.equal((await settle(world, worker.translate('하나'))).engine, 'gtx');
  broken = false;
  await world.run(61000);
  assert.equal((await settle(world, worker.translate('둘'))).engine, 'local');
  assert.equal((await settle(world, worker.translate('셋'))).engine, 'local');

  const slow = createWorld({ sync: order('local') });
  const alone = startBackground(slow, () => ({ delay: 20000 }));
  const results = lines(alone, 3);
  await slow.run();
  // The third waited for a minute, like any line that no engine could take in time.
  assert.deepEqual(outcome(await Promise.all(results)), { translated: 3 });
  assert.ok(alone.requests[1].at - alone.requests[0].at >= 20000, 'one at a time');
});

test('typing never takes most of Free Google’s hour from chat', async () => {
  const world = createWorld({ sync: { ...order('gtx'), composeEnabled: true } });
  const worker = startBackground(world, () => ({ delay: 200 }));
  const chat = [], drafts = [];
  for (let second = 0; second < 3600; second += 5) {
    if (second % 45 === 0) drafts.push(worker.send({ type: 'translate_draft', id: second, text: `my reply ${second}`, source: 'en', target: 'ja', channel: 'x' },
      { id: 'fixture', tab: { id: 1 } }));
    chat.push(worker.translate(`안녕하세요 ${second}`));
    await world.run(5000);
  }
  await world.run();
  const results = outcome(await Promise.all(chat));
  assert.ok(results.translated >= 690, JSON.stringify(results));
  assert.equal(results.stale, undefined);
  const typed = JSON.parse(JSON.stringify(await Promise.all(drafts)));
  assert.ok(outcome(typed).translated >= 30, JSON.stringify(outcome(typed)));
  const refused = typed.find(({ error }) => error);
  assert.match(refused.error, /hourly limit for typing reached/);
  assert.ok(Number.isFinite(refused.retryAt));
  assert.ok(worker.requests.length <= 99);
});

test('a draft that is still being typed costs no request', async () => {
  const world = createWorld({ sync: { ...order('gtx'), composeEnabled: true } });
  const worker = startBackground(world, () => ({}));
  const sender = { id: 'fixture', tab: { id: 1 } };
  const write = (id, text) => worker.send({ type: 'translate_draft', id, text, source: 'en', target: 'ja', channel: 'x' }, sender);
  const first = write(1, 'good');
  await world.run(300);
  worker.send({ type: 'cancel_row', id: 1 }, sender);
  const second = write(2, 'good evening');
  await world.run(2000);
  assert.equal((await first).skipped, 'cancelled');
  assert.equal((await second).success, true);
  assert.deepEqual(worker.requests.map((r) => r.text), ['good evening']);
});

test('services hear what the channel speaks only when every line in the request agrees', async () => {
  const query = (request) => new URL(request.url).searchParams;
  const ask = async (engine, rows, respond = () => ({})) => {
    const world = createWorld({ sync: order(engine), local: { googleApiKey: 'x'.repeat(39), azureApiKey: 'y'.repeat(39), relayEnabled: true } });
    world.azureAllowed = true;
    const worker = startBackground(world, respond);
    const results = rows.map(([text, source, assume], i) => worker.translate(text, 1, { id: i + 1, source, assume }));
    await world.run(MINUTE);
    return { requests: worker.requests, results: await Promise.all(results) };
  };
  const japanese = [['了解', 'ja', true], ['最高', 'ja', true]];
  const mixed = [...japanese, ['안녕', 'ko', false]];

  // With a language given, Free Google answers with plain text.
  const agreed = await ask('gtx', japanese, () => ({ json: ['Got it', 'The best'] }));
  assert.equal(query(agreed.requests[0]).get('sl'), 'ja');
  assert.deepEqual(agreed.results.map((r) => [r.translation, r.source]), [['Got it', 'ja'], ['The best', 'ja']]);
  const free = await ask('gtx', mixed);
  assert.deepEqual(free.requests.map((r) => query(r).get('sl')), ['auto'], 'one request for all');

  const cloud = await ask('official', mixed);
  assert.deepEqual(cloud.requests.map((r) => JSON.parse(r.options.body).source), ['ja', undefined]);
  const azure = await ask('azure', mixed);
  assert.deepEqual(azure.requests.map((r) => query(r).get('from')), ['ja', null]);
  const deepl = await ask('deepl', mixed);
  assert.deepEqual(deepl.requests.map((r) => JSON.parse(r.options.body).source_lang), ['JA', undefined]);
  // A guess made from the text alone is not passed on.
  assert.equal(query((await ask('gtx', [['了解', 'ja', false]])).requests[0]).get('sl'), 'auto');
});

test('each service gets a language code it knows', async () => {
  const codes = {
    gtx: { nn: 'no', no: 'no', zh: 'zh-CN', he: 'iw', sr: 'sr' }, official: { nn: 'no', no: 'no', zh: 'zh-CN', sr: 'sr' },
    azure: { nn: 'nb', no: 'nb', zh: 'zh-Hans', sr: 'sr-Cyrl' }, deepl: { nn: 'NB', no: 'NB', zh: 'ZH-HANS', en: 'EN-US' }
  };
  for (const [engine, expected] of Object.entries(codes)) for (const [target, code] of Object.entries(expected)) {
    const world = createWorld({ sync: { ...order(engine), targetLanguage: target }, local: { googleApiKey: 'x'.repeat(39), azureApiKey: 'y'.repeat(39), relayEnabled: true } });
    world.azureAllowed = true;
    const worker = startBackground(world, () => ({}));
    worker.translate('안녕');
    await world.run(1000);
    const [{ url, options }] = worker.requests;
    const sent = { gtx: () => new URL(url).searchParams.get('tl'), azure: () => new URL(url).searchParams.get('to'),
      official: () => JSON.parse(options.body).target, deepl: () => JSON.parse(options.body).target_lang }[engine]();
    assert.equal(sent, code, `${engine} ${target}`);
  }
});

test('a new line never cuts short the wait before a second try', async () => {
  const world = createWorld({ sync: order('official'), local: { googleApiKey: 'x'.repeat(39) } });
  let calls = 0;
  const worker = startBackground(world, () => calls++ ? {} : { status: 500 });
  const first = worker.translate('하나');
  await world.run(300);
  const second = worker.translate('둘');
  await world.run(10000);
  assert.deepEqual(outcome([await first, await second]), { translated: 2 });
  assert.deepEqual(worker.requests.map((r) => r.text), ['하나', '둘', '하나']);
  assert.ok(worker.requests[2].at - worker.requests[0].at >= 4000);
});

test('the wait that is reported is for the first engine that comes back', async () => {
  const world = createWorld({ sync: { ...order('gtx', 'official'), gtxDailyLimit: 1 }, local: { googleApiKey: 'x'.repeat(39) } });
  const worker = startBackground(world, ({ engine }) => engine === 'official' ? { status: 429 } : {});
  assert.equal((await settle(world, worker.translate('하나'))).engine, 'gtx');
  const failed = await settle(world, worker.translate('둘'));
  assert.match(failed.error, /Free Google: daily limit reached/);
  assert.ok(failed.retryAt - world.now <= 5 * MINUTE, String(failed.retryAt - world.now));
});

test('a line whose language is known does not get the answer for one that was guessed', async () => {
  const world = createWorld({ sync: order('official'), local: { googleApiKey: 'x'.repeat(39) } });
  const worker = startBackground(world, () => ({}));
  await settle(world, worker.translate('was ist das', 1, { source: 'de' }));
  await settle(world, worker.translate('was ist das', 1, { source: 'de', assume: true }));
  assert.deepEqual(worker.requests.map(({ options }) => JSON.parse(options.body).source), [undefined, 'de']);
});

test('a changed model starts without the failures of the last one, also after the worker restarts', async () => {
  const world = createWorld({ sync: order('local') });
  const slow = () => ({ delay: 1e9 });
  let worker = startBackground(world, slow);
  await settle(world, worker.translate('하나'));
  assert.equal(world.session.engineStats.local.failures, 1);
  await worker.set({ localModel: 'another' });
  await world.run(100);
  worker = startBackground(world, slow);
  const sent = world.now;
  await settle(world, worker.translate('둘'));
  assert.ok(world.now - sent >= 60000, String(world.now - sent));
});
