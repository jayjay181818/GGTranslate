const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground, loadContent, read } = require('./helpers');

function chat(world, worker, settings = {}) {
  const notices = [], nodes = [], rendered = [], all = [];
  const container = { contains: (node) => node.isConnected, nodeType: 1, closest: () => null, querySelectorAll: () => all.filter((row) => row.isConnected) };
  const run = loadContent({
    location: { pathname: '' }, Node: { ELEMENT_NODE: 1 }, Date: class extends Date { static now() { return world.now; } },
    setTimeout: world.setTimeout, clearTimeout: world.clearTimeout,
    document: {
      hidden: false, addEventListener() {}, querySelector: () => null, body: { appendChild: (span) => { notices.push(span.textContent); nodes.push(span); } },
      createElement: () => ({ style: {}, dataset: {}, classList: { toggle() {}, add() {} }, setAttribute() {}, addEventListener() {}, append() {}, appendChild() {}, remove() { this.gone = true; } })
    }
  });
  run(`(send, prefs, container) => {
    chrome.runtime.id = 'fixture';
    chrome.runtime.sendMessage = send;
    adapter = ADAPTERS[2];
    chatContainer = container;
    settings = { ...CONTENT_DEFAULTS, ...prefs };
  }`)((message, reply) => worker.send(message, { tab: { id: 1 }, documentId: 'test' }).then(reply), settings, container);
  const mutate = run('handleMutations');
  // `unseen` lines are on the page, but the script hasn't looked at them yet.
  function add(texts, unseen = false) {
    const rows = texts.map((text) => ({
      text, isConnected: true, nodeType: 1, getAttribute: () => null,
      closest(q) { return q === run('adapter.line') ? this : null; },
      matches(q) { return Boolean(this.closest(q)); },
      querySelector() { return null; },
      querySelectorAll() { return [this.text].flat().map((textContent) => ({ textContent })); },
      appendChild(span) { rendered.push(span.textContent); }
    }));
    all.push(...rows);
    if (!unseen) mutate([{ target: container, addedNodes: rows }]);
    return rows;
  }
  function remove(rows) {
    for (const row of rows) row.isConnected = false;
    mutate([{ target: container, removedNodes: rows, addedNodes: [] }]);
  }
  return { add, remove, rendered, notices, showing: () => nodes.filter((node) => !node.gone).map((node) => node.textContent) };
}

test('a burst that is too long for a page shows in the toolbar, unless the lines may be in the reader’s language', async () => {
  for (const [line, behind] of [['こんにちは ', true], ['mi perro duerme siempre ', false]]) {
    const world = createWorld();
    const worker = startBackground(world, () => ({}));
    await world.run(100);
    chat(world, worker).add(Array.from({ length: 60 }, (_, i) => line + i));
    await world.run(1000);
    const status = await worker.send({ type: 'route_status' }, { id: 'fixture', url: 'chrome-extension://fixture/quick.html' });
    assert.equal(Boolean(status.behind), behind, line);
  }
});

test('one hour of steady chat shares paced requests and stays under the cap', async () => {
  const world = createWorld();
  const worker = startBackground(world, () => ({}));
  const page = chat(world, worker);
  for (let i = 0; i < 900; i++) {
    page.add(['こんにちは ' + i]);
    await world.run(4000);
  }
  assert.ok(page.rendered.length >= 880, String(page.rendered.length));
  assert.equal(page.notices.length, 0);
  assert.ok(worker.requests.length <= 99);
  for (const { at } of worker.requests) {
    assert.ok(worker.requests.filter((r) => r.at > at - 3600000 && r.at <= at).length <= 99);
  }
});

test('a low hourly cap is spread over long shared waits, shows one notice and resumes when the oldest slot expires', async () => {
  const world = createWorld({ sync: { gtxHourlyLimit: 40, gtxRpm: 15 } });
  const worker = startBackground(world, () => ({}));
  const page = chat(world, worker);
  for (let i = 0; i < 900; i++) {
    page.add(['こんにちは ' + i]);
    await world.run(4000);
  }
  // Twenty requests at once, then one every 100 seconds for all the lines that came in between.
  assert.ok(page.rendered.length > 480, String(page.rendered.length));
  const before = page.rendered.length;
  assert.equal(page.notices.length, 1);
  assert.match(page.notices[0], /hourly limit reached.*Retry at/);
  assert.equal(worker.requests.length, 40);
  // The first request left a moment after its line, so its slot does too.
  await world.run(100);
  page.add(['こんにちは again']);
  await world.run(1000);
  assert.equal(page.rendered.length, before + 1);
});

test('one block produces one notice across all countdown minutes and new tries, then a new block can notify', async () => {
  const world = createWorld();
  let blocked = true;
  const worker = startBackground(world, () => blocked ? { status: 429 } : {});
  const page = chat(world, worker);
  for (let i = 0; i < 88; i++) {
    page.add(['こんばんは ' + i]);
    await world.run(10000);
  }
  assert.equal(worker.requests.length, 1);
  assert.equal(page.notices.length, 1);
  // Nobody writes anything new. The newest failed lines are tried again when the pause ends.
  await world.run(30000);
  assert.equal(worker.requests.length, 2);
  assert.equal(page.notices.length, 1);
  assert.equal(page.rendered.length, 0);
  blocked = false;
  await world.run(16 * 60000);
  assert.deepEqual(page.rendered.map((text) => text.trim()), Array.from({ length: 10 }, (_, i) => `(EN こんばんは ${i + 78})`));
  blocked = true;
  page.add(['こんばんは 再び']);
  await world.run(500);
  assert.equal(page.notices.length, 2);
});

test('removed rows never spend an unsent slot, including a row waiting on the rate timer', async () => {
  const world = createWorld();
  const worker = startBackground(world, () => ({}));
  const page = chat(world, worker);
  page.add(['こんにちは']);
  await world.run(250);
  const rows = page.add(Array.from({ length: 10 }, (_, i) => 'こんにちは ' + i));
  await world.run(250);
  page.remove(rows);
  await world.run();
  assert.equal(worker.requests.length, 1);
  assert.equal(world.local.usage.gtxDaily, 1);
  assert.equal(page.rendered.length, 1);
});

test('row cancellation preserves duplicate waiters even in the same tab', async () => {
  const world = createWorld();
  const worker = startBackground(world, () => ({}));
  const page = chat(world, worker);
  const rows = page.add(['こんにちは', 'こんにちは']);
  await world.run(10);
  page.remove([rows[0]]);
  await world.run();
  assert.equal(worker.requests.length, 1);
  assert.equal(page.rendered.length, 1);
  assert.equal(worker.requests[0].options.signal.aborted, false);
});

test('a chat that Twitch draws twice as it opens is translated from one request', async () => {
  // The second drawing arrives while the answer is on its way, or just after it.
  for (const gap of [0, 40, 500]) {
    const world = createWorld();
    const worker = startBackground(world, () => ({ delay: 200 }));
    const page = chat(world, worker);
    const texts = ['こんにちは', 'こんばんは', 'おはよう'];
    const rows = page.add(texts);
    await world.run(60);
    page.remove(rows);
    await world.run(gap);
    page.add(texts);
    await world.run(600 - gap);
    assert.equal(page.rendered.length, 3, String(gap));
    assert.equal(worker.requests.length, 1, String(gap));
    assert.equal(world.local.usage.gtxDaily, 1);
  }
});

test('lines that arrive together share the first free request, and a single line hardly waits', async () => {
  const world = createWorld();
  const worker = startBackground(world, () => ({}));
  await worker.settingsReady();
  const burst = [];
  for (let i = 0; i < 12; i++) {
    burst.push(worker.translate('こんにちは ' + i));
    await world.run(2);
  }
  await world.run();
  assert.equal(worker.requests.length, 1);
  assert.equal(worker.requests[0].text.length, 12);
  assert.ok((await Promise.all(burst)).every((r) => r.success && r.took <= 150));
  await world.run(10000);
  const single = worker.translate('こんばんは');
  await world.run();
  assert.equal((await single).took, 150);
});

test('a redrawn line falls back normally when the request it joined fails', async () => {
  const world = createWorld({ sync: { priority1: 'gtx', priority2: 'local', priority3: 'none' } });
  const worker = startBackground(world, (r) => r.engine === 'gtx' ? { status: 500, delay: 200 } : {});
  const page = chat(world, worker);
  const rows = page.add(['こんにちは']);
  await world.run(60);
  page.remove(rows);
  page.add(['こんにちは']);
  await world.run(1000);
  assert.deepEqual(worker.requests.map((r) => r.engine), ['gtx', 'local']);
  assert.equal(page.rendered.length, 1);
  assert.equal(page.notices.length, 0);
});

test('a request stopped by new settings is neither reused nor remembered', async () => {
  const world = createWorld({ sync: { gtxRpm: 120 } });
  const worker = startBackground(world, () => ({ delay: 200 }));
  const first = worker.translate('草', 1);
  await world.run(60);
  worker.cancel(1);
  const change = worker.set({ targetLanguage: 'de' });
  const again = worker.translate('草', 1);
  await change;
  const last = worker.translate('草', 1);
  await world.run();
  assert.equal((await first).skipped, 'cancelled');
  assert.ok((await again).skipped === 'cancelled' || (await again).success);
  assert.ok((await last).success);
  assert.ok(worker.requests[0].options.signal.aborted);
  assert.match(worker.requests.at(-1).url, /tl=de/);
  assert.equal(worker.requests.length, 2);
});

test('commands, faces, mentions and skipped languages cannot evict a useful live row', async () => {
  const world = createWorld();
  const worker = startBackground(world, () => ({}));
  const page = chat(world, worker, { skippedLanguages: 'ja', detectLatin: true });
  page.add([['hola', ' amigos'], '안녕', ...Array(3).fill(['こんにちは', '!song 次', '@준수', '¯\\_(ツ)_/¯', 'ಠ_ಠ']).flat()]);
  await world.run();
  assert.deepEqual(worker.requests.map((r) => r.text), [['hola amigos', '안녕']]);
});

test('ambiguous ideographs and mixed Latin messages can reach a detector', async () => {
  const plan = loadContent()('(t,detect) => resolveLanguage(planLanguage(t, {...CONTENT_DEFAULTS, detectLatin:true}), detect)');
  const detect = async () => ({ isReliable: true, languages: [{ language: 'ja', percentage: 99 }] });
  assert.equal(await plan('一石二鳥', detect), 'ja');
  assert.equal(await plan('一石二鳥'), '');
  for (const t of ['初見歓迎', '配信開始', '優勝確定', '草', 'ツイッチ']) assert.equal(plan(t), 'ja');
  for (const t of ['(ノಠ益ಠ)ノ彡┻━┻', '(´・ω・`)', '( ͡° ͜ʖ ͡°)']) assert.equal(plan(t), null);
  assert.equal(plan('thanks por el stream amigo'), 'es');
  assert.equal(plan('Hallo Welt'), 'de');
  assert.equal(plan('你好'), 'zh');
});

test('a sustained Free Google backlog shares slots without paid overflow', async () => {
  const world = createWorld({ local: { googleApiKey: 'fixture' } });
  const worker = startBackground(world, () => ({}));
  const pending = [];
  for (let i = 0; i < 75; i++) {
    pending.push(worker.translate('안녕 ' + i));
    await world.run(4000);
  }
  await world.run();
  const answers = (await Promise.all(pending)).filter((r) => r.success);
  assert.equal(answers.length, 75);
  assert.ok(answers.every((r) => r.engine === 'gtx' && r.took === r.waitMs + r.ms));
  assert.ok(Math.max(...answers.map((r) => r.took)) < 50000);
});

test('old default prompts move to the new Twitch prompt and custom ones stay', async () => {
  const [current, casual, plain, legacy] = loadContent()(read('shared.js') + '\n[DEFAULT_PROMPT, CASUAL_PROMPT, PLAIN_PROMPT, LEGACY_PROMPT]');
  const promptFor = async (sync) => {
    const world = createWorld({ sync: { priority1: 'local', targetLanguage: 'fr', ...sync } });
    const worker = startBackground(world, () => ({}));
    const result = worker.translate('こんにちは');
    await world.run();
    assert.ok((await result).success);
    return JSON.parse(worker.requests[0].options.body).messages[0].content;
  };
  const start = (prompt) => prompt.replaceAll('{target}', 'French').replace('{game}', '') + '\n';
  for (const sync of [{}, { localPrompt: '' }, { localPrompt: casual }, { localPrompt: plain }, { localPrompt: legacy }, { localPrompt: current }]) {
    assert.ok((await promptFor(sync)).startsWith(start(current)), JSON.stringify(sync));
  }
  assert.ok((await promptFor({ localPrompt: plain + ' Keep names.' })).startsWith(start(plain + ' Keep names.')));
  assert.ok((await promptFor({ localPrompt: 'Mine {target}' })).startsWith(start('Mine {target}')));
  // TranslateGemma repeats a long prompt in its answer, but a custom prompt is still the user's choice.
  for (const localModel of ['translategemma-12b-it', 'translate-gemma:4b']) {
    assert.ok((await promptFor({ localModel })).startsWith(start(plain)));
    assert.ok((await promptFor({ localModel, localPrompt: 'Mine {target}' })).startsWith(start('Mine {target}')));
  }
});

test('new and extended legacy prompt templates follow non-English targets', async () => {
  const legacy = loadContent()(read('shared.js') + '\nLEGACY_PROMPT');
  for (const localPrompt of [legacy, legacy + ' Keep names.', 'Write in {target}.']) {
    const world = createWorld({ sync: { priority1: 'local', targetLanguage: 'fr', localPrompt } });
    const worker = startBackground(world, () => ({}));
    const result = worker.translate('こんにちは');
    await world.run();
    assert.ok((await result).success);
    const prompt = JSON.parse(worker.requests[0].options.body).messages[0].content;
    assert.match(prompt, /French/);
    assert.doesNotMatch(prompt, /English|\{target\}/);
    if (localPrompt.includes('Keep')) assert.match(prompt, /Keep names/);
  }
});

test('a notice stays while nothing can translate at all, and fades when waiting is enough or other languages work', async () => {
  for (const [sync, local, text, stays] of [
    [{ priority1: 'official', priority2: 'none' }, {}, /^GGTranslate · Google Cloud: no API key$/, true],
    [{ priority1: 'none', priority2: 'none' }, {}, /No translation engine selected$/, true],
    // A short pause ends by itself.
    [{ priority1: 'gtx', priority2: 'none', gtxHourlyLimit: 0 }, {}, /turned off$/, true],
    [{ priority1: 'gtx', priority2: 'none', gtxHourlyLimit: 1 }, { usage: { gtxTimestamps: [Date.UTC(2026, 0, 15, 20)] } }, /hourly limit reached · Retry at/, false],
    // Another language is prepared, so this isn't the whole chat.
    [{ priority1: 'browser', priority2: 'none' }, { browserPairs: ['ko:en'] }, /language not prepared$/, false]
  ]) {
    const world = createWorld({ sync, local });
    world.model = async () => ({});
    const page = chat(world, startBackground(world, () => ({})));
    page.add(['こんばんは']);
    await world.run(7000);
    assert.equal(page.showing().length, 1, text);
    assert.match(page.showing()[0], text);
    await world.run(5000);
    assert.equal(page.showing().length, stays ? 1 : 0, text);
  }
});

test('while nothing can translate at all, one notice gives the reason, whatever is wrong with each line', async () => {
  const world = createWorld({ sync: { priority1: 'browser', priority2: 'none' }, local: { browserPairs: [] } });
  world.model = async () => ({});
  const page = chat(world, startBackground(world, () => ({})));
  // Nothing here can tell which language the first line is in.
  for (const text of ['mira esto', 'こんばんは', '안녕 여러분']) {
    page.add([text]);
    await world.run(1000);
  }
  assert.equal(page.notices.length, 1);
  assert.match(page.notices[0], /prepare a language in settings/);
});

test('a line that was never looked at does not stop failed ones from being tried again', async () => {
  const world = createWorld();
  let blocked = true;
  const worker = startBackground(world, () => blocked ? { status: 429 } : {});
  const page = chat(world, worker);
  page.add(['こんばんは']);
  await world.run(1000);
  page.add(['おやすみなさい'], true);
  assert.equal(page.rendered.length, 0);
  blocked = false;
  await world.run(16 * 60000);
  assert.deepEqual(page.rendered.map((text) => text.trim()).sort(), ['(EN おやすみなさい)', '(EN こんばんは)']);
});

test('an engine that keeps refusing does not get the same messages again and again', async () => {
  const world = createWorld({ sync: { priority1: 'official', priority2: 'none' }, local: { googleApiKey: 'x'.repeat(39) } });
  const worker = startBackground(world, () => ({ status: 403 }));
  const page = chat(world, worker);
  page.add(['こんばんは']);
  await world.run(3 * 3600000);
  assert.equal(worker.requests.length, 3);
  assert.equal(page.notices.length, 1);
  // Another message in the same row is a new one.
  page.add(['またね、みんな']);
  await world.run(3600000);
  assert.equal(worker.requests.filter(({ text }) => [text].flat().includes('こんばんは')).length, 3);
});
