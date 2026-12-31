const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground, loadContent, read } = require('./helpers');

const game = { id: 'monster-hunter-wilds', name: 'Monster Hunter Wilds' };
const local = { priority1: 'local', priority2: 'none' };

async function ask(world, worker, text, extra) {
  const pending = worker.translate(text, 1, extra);
  await world.run();
  return pending;
}
const systemPrompt = (request) => JSON.parse(request.options.body).messages[0].content;

test('only a local model hears about the game, and unknown words get their hints', async () => {
  const world = createWorld({ sync: local });
  const worker = startBackground(world, () => ({}));
  await ask(world, worker, 'また乙った', { game });
  assert.match(systemPrompt(worker.requests[0]), /showing Monster Hunter Wilds, .*乙 = fainted/);
  for (const other of [undefined, 'x', { id: 'just-chatting', name: 'Just Chatting' }, { id: 'a b', name: 'Bad' }, { id: 'x', name: ' ' }]) {
    await ask(world, worker, '次' + JSON.stringify(other), { game: other });
    assert.doesNotMatch(systemPrompt(worker.requests.at(-1)), /The stream is showing|\{game\}|undefined/);
  }
  await ask(world, worker, '長い名前', { game: { id: 'constructor', name: ' $& Long\nname ' + 'x'.repeat(90) } });
  const prompt = systemPrompt(worker.requests.at(-1));
  assert.match(prompt, /showing \$& Long name x{47}, so use/);
  assert.doesNotMatch(prompt, /In this game/);

  const online = createWorld();
  const google = startBackground(online, () => ({}));
  await ask(online, google, 'また乙った', { game });
  assert.doesNotMatch(google.requests[0].url + google.requests[0].options.body, /Monster|monster/);
});

test('a custom prompt chooses where the game goes, and TranslateGemma never gets it', async () => {
  for (const [sync, expected] of [[{ localPrompt: 'To {target}.{game} Go.' }, true], [{ localPrompt: 'To {target}.' }, false],
    [{ localModel: 'translategemma:4b' }, false], [{ localPreset: 'translategemma' }, false]]) {
    const world = createWorld({ sync: { ...local, ...sync } });
    const worker = startBackground(world, () => ({}));
    await ask(world, worker, 'また乙った', { game, source: 'ja' });
    assert.equal(/Monster Hunter/.test(worker.requests[0].options.body), expected, JSON.stringify(sync));
  }
});

test('the same line is asked again for another game, unless no engine would use it', async () => {
  for (const [sync, count] of [[local, 2], [{}, 1]]) {
    const world = createWorld({ sync });
    const worker = startBackground(world, () => ({}));
    await ask(world, worker, '始まり');
    worker.requests.length = 0;
    await ask(world, worker, '漁夫来るよ', { game: { id: 'apex-legends', name: 'Apex Legends' } });
    await ask(world, worker, '漁夫来るよ', { game: { id: 'minecraft', name: 'Minecraft' } });
    await ask(world, worker, '漁夫来るよ', { game: { id: 'minecraft', name: 'Minecraft' } });
    assert.equal(worker.requests.length, count);
  }
});

test('a local answer that only repeats a readable line is hidden, and a copied original is removed', async () => {
  for (const [text, answer, expected] of [
    ['that boss took me ages mate', 'That boss took me ages, mate!', ''],
    ['clean shot there', 'clean shot there lol', ''],
    // Short lines share words by chance, so all of them must match.
    ['nice gol time', 'nice goal time', 'nice goal time'],
    ['bora time', "let's go team", "let's go team"],
    ['vamos ganhar essa hoje time', "we're winning this one today team", "we're winning this one today team"],
    // Another script is never hidden, even when most of the words are names.
    ['Alpha Bravo Charlie Delta 強い', 'Alpha Bravo Charlie Delta strong', 'Alpha Bravo Charlie Delta strong'],
    ['bora time', 'Bora time\n\nLet’s go team', 'Let’s go team'],
    ['bora time', 'bora time', ''],
    ['ボス強い', 'ボス強い\nThe boss is strong', 'The boss is strong']
  ]) {
    const world = createWorld({ sync: local });
    const worker = startBackground(world, () => ({ json: { choices: [{ message: { content: answer } }] } }));
    assert.equal((await ask(world, worker, text)).translation, expected, text + ' / ' + answer);
  }
});

test('an engine test reports a model that thinks first, and chat reports one that never finishes', async () => {
  for (const [message, usage, expected] of [
    [{ content: 'Hello', reasoning_content: 'hmm' }, undefined, true],
    [{ content: 'Hello', reasoning: 'hmm' }, undefined, true],
    [{ content: '<think>hmm</think>Hello' }, undefined, true],
    [{ content: 'Hello' }, { completion_tokens_details: { reasoning_tokens: 40 } }, true],
    // Some models that have thinking switched off still send an empty block.
    [{ content: '<think>\n\n</think>Hello', reasoning_content: '' }, { completion_tokens_details: { reasoning_tokens: 0 } }, false]
  ]) {
    const world = createWorld({ sync: local });
    const worker = startBackground(world, () => ({ json: { choices: [{ message }], usage } }));
    const pending = worker.send({ type: 'engine_test', engine: 'local', source: 'ja' });
    await world.run();
    const response = await pending;
    assert.equal(response.translation, 'Hello');
    assert.equal(response.thinks, expected);
    assert.equal('thinks' in await ask(world, worker, 'こんばんは'), false);
  }
  const world = createWorld({ sync: local });
  const worker = startBackground(world, () => ({ json: { choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'hmm' } }] } }));
  assert.match((await ask(world, worker, 'こんばんは')).error, /thought for too long/);
});

test('a correction is added or replaced, and the reader keeps other entries', () => {
  const run = loadContent();
  const correct = run('(saved, text, value) => correctDictionary({ ...CONTENT_DEFAULTS, ...saved }, text, value)');
  const first = correct({}, 'Bora TIME', '  let’s go\n team ').changes;
  assert.equal(first.slangEnabled, true);
  assert.equal(first.slangDictionary, '草 = lol\nㅋㅋㅋ = hahaha\n8888 = applause\nBora TIME = let’s go team');
  const second = correct(first, 'bora time', 'go = team').changes;
  assert.equal(second.slangDictionary.split('\n').length, 4);
  assert.equal(run('dictionaryEntries')({ ...second, targetLanguage: 'en' }).get('bora time'), 'go = team');
  assert.match(correct({}, 'a', ' ').error, /Write/);
  assert.match(correct({}, 'a = b', 'c').error, /=/);
  // The examples are English, so another reader starts with an empty list.
  const german = correct({ targetLanguage: 'de' }, 'bora', 'los').changes;
  assert.equal(german.slangDictionary, 'bora = los');
  assert.equal(german.slangTarget, 'de');
  assert.match(correct({ targetLanguage: 'de', slangDictionary: 'mine = yes' }, 'bora', 'los').error, /for English/);
  assert.match(correct({ targetLanguage: 'de', slangEnabled: true }, 'bora', 'los').error, /for English/);
});

test('corrections go on in the next item when one is full, and only the changed ones are written', () => {
  const run = loadContent();
  const correct = run('(saved, text, value) => correctDictionary({ ...CONTENT_DEFAULTS, ...saved }, text, value)');
  const entries = (saved) => run('(saved) => dictionaryEntries({ ...CONTENT_DEFAULTS, ...saved })')(saved);
  const line = (i) => [`いい試合だった ${i}`, `what a good match ${i}`];
  let saved = {}, count = 0, result;
  while (!(result = correct(saved, ...line(count))).error && count < 5000) {
    assert.ok(Object.keys(result.changes).length <= 4);
    saved = { ...saved, ...result.changes };
    count++;
  }
  assert.match(result.error, /dictionary is full/);
  assert.ok(count > 700, String(count));
  assert.equal(entries(saved).size, count + 3);
  assert.equal(entries(saved).get('いい試合だった 0'), 'what a good match 0');
  // Changing one still works when all is full, and so does using a gap.
  result = correct(saved, 'いい試合だった 5', 'good one').changes;
  assert.ok('slangDictionary' in result);
  assert.equal('slangDictionary3' in result, false);
  saved = { ...saved, ...result };
  assert.equal(entries(saved).get('いい試合だった 5'), 'good one');
  assert.equal(entries(saved).size, count + 3);
});

test('a correction neither clears answers that were paid for nor cancels waiting lines', async () => {
  const world = createWorld({ sync: { gtxRpm: 60 } });
  const worker = startBackground(world, () => ({ delay: 2000 }));
  await ask(world, worker, '最初');
  const waiting = worker.translate('待って');
  await world.run(100);
  await worker.set({ slangEnabled: true, slangDictionary: '最初 = first!', slangTarget: 'en' });
  await world.run();
  assert.equal((await waiting).translation, 'EN 待って');
  assert.equal((await ask(world, worker, '最初')).translation, 'first!');
  await worker.set({ slangDictionary: '' });
  assert.equal((await ask(world, worker, '最初')).cached, true);
  assert.equal(worker.requests.length, 2);
});

test('queued lines see dictionary edits, including disabling and changing the target', async () => {
  const world = createWorld({ sync: { gtxRpm: 60, slangEnabled: true, slangTarget: 'en', slangDictionary: '猫 = cat' } });
  const worker = startBackground(world, () => ({ delay: 2000 }));
  assert.equal((await ask(world, worker, '猫')).translation, 'cat');
  const first = worker.translate('先');
  await world.run(100);
  const waiting = worker.translate('犬');
  await world.run(100);
  await worker.set({ slangDictionary: '犬 = dog' });
  await world.run();
  await first;
  assert.equal((await waiting).translation, 'dog');
  assert.equal(worker.requests.length, 1);
  await worker.set({ slangEnabled: false });
  assert.equal((await ask(world, worker, '犬')).translation, 'EN 犬');
  await worker.set({ slangEnabled: true, slangTarget: 'fr' });
  assert.equal((await ask(world, worker, '犬')).cached, true);
  await worker.set({ slangTarget: 'en' });
  assert.equal((await ask(world, worker, '犬')).translation, 'dog');
});

test('the game is read from the category link', () => {
  const link = (href, textContent) => ({ document: { addEventListener() {}, hidden: false,
    querySelector: () => href && { getAttribute: () => href, textContent } } });
  const read = (...args) => JSON.stringify(loadContent(link(...args))('getGame()'));
  assert.equal(read('/directory/category/dota-2', 'Dota 2'), '{"id":"dota-2","name":"Dota 2"}');
  assert.equal(read('https://www.twitch.tv/directory/category/apex-legends?x=1', 'Apex'), '{"id":"apex-legends","name":"Apex"}');
  assert.equal(read('/directory/all', 'Browse'), undefined);
  assert.equal(read(), undefined);
});

test('every game hint has a word and a meaning', () => {
  const terms = loadContent()(read('games.js') + '\nGAME_TERMS');
  for (const [id, list] of Object.entries(terms)) {
    assert.match(id, /^[a-z0-9-]+$/);
    for (const term of list.split(', ')) assert.match(term, /^[^=\s]+ = [^=]+$/, id);
  }
});
