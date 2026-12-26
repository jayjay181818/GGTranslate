const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground, loadContent, read } = require('./helpers');

function chat(world, worker, settings = {}) {
  const notices = [], rendered = [];
  const container = { contains: (node) => node.isConnected, nodeType: 1, closest: () => null };
  const run = loadContent({
    location: { pathname: '' }, Node: { ELEMENT_NODE: 1 }, Date: class extends Date { static now() { return world.now; } },
    setTimeout: world.setTimeout, clearTimeout: world.clearTimeout,
    document: {
      hidden: false, addEventListener() {}, querySelector: () => null, body: { appendChild: (span) => notices.push(span.textContent) },
      createElement: () => ({ style: {}, dataset: {}, classList: { toggle() {} }, setAttribute() {}, appendChild() {}, remove() {} })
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
  function add(texts) {
    const rows = texts.map((text) => ({
      text, isConnected: true, nodeType: 1,
      closest(q) { return q === run('adapter.line') ? this : null; },
      matches(q) { return Boolean(this.closest(q)); },
      querySelector() { return null; },
      querySelectorAll() { return [this.text].flat().map((textContent) => ({ textContent })); },
      appendChild(span) { rendered.push(span.textContent); }
    }));
    mutate([{ target: container, addedNodes: rows }]);
    return rows;
  }
  function remove(rows) {
    for (const row of rows) row.isConnected = false;
    mutate([{ target: container, removedNodes: rows, addedNodes: [] }]);
  }
  return { add, remove, rendered, notices };
}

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

test('a low hourly cap is used up quickly, shows one notice and resumes when the oldest slot expires', async () => {
  const world = createWorld({ sync: { gtxHourlyLimit: 40, gtxRpm: 15 } });
  const worker = startBackground(world, () => ({}));
  const page = chat(world, worker);
  for (let i = 0; i < 900; i++) {
    page.add(['こんにちは ' + i]);
    await world.run(4000);
  }
  assert.equal(page.rendered.length, 40);
  assert.equal(page.notices.length, 1);
  assert.match(page.notices[0], /hourly limit reached.*Retry at/);
  assert.equal(worker.requests.length, 40);
  page.add(['こんにちは again']);
  await world.run(1000);
  assert.equal(page.rendered.length, 41);
});

test('one block produces one notice across all countdown minutes, then a new block can notify', async () => {
  const world = createWorld();
  const worker = startBackground(world, () => ({ status: 429 }));
  const page = chat(world, worker);
  for (let i = 0; i < 91; i++) {
    page.add(['こんばんは ' + i]);
    await world.run(10000);
  }
  assert.equal(worker.requests.length, 1);
  assert.equal(page.notices.length, 1);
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
