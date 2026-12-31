// "Translate what I type", the toolbar's totals, and how translations look.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createWorld, startBackground, loadContent, read } = require('./helpers');

const only = (engine) => ({ priority1: engine, priority2: 'none', priority3: 'none' });
const typing = { composeEnabled: true };
const draft = (background, text, extra = {}) => background.send(
  { type: 'translate_draft', id: 1, text, source: 'en', target: 'ja', channel: 'fixture', ...extra }, { tab: { id: 1 } });
async function finish(world, promise) {
  await world.run();
  return JSON.parse(JSON.stringify(await promise));
}
const toolbar = (background, type = 'toolbar_status') =>
  background.send({ type }, { id: 'fixture', url: 'chrome-extension://fixture/quick.html' });

test('a draft goes nowhere until "Translate what I type" is on', async () => {
  const world = createWorld();
  const background = startBackground(world, () => {});
  assert.equal((await finish(world, draft(background, 'hello friends'))).success, false);
  assert.equal(background.requests.length, 0);
  await background.set(typing);
  assert.equal((await finish(world, draft(background, 'hello friends'))).translation, 'EN hello friends');
  // Turning translation off, or leaving out a channel, covers drafts too.
  await background.set({ channels: 'fixture' });
  assert.equal((await finish(world, draft(background, 'good night'))).skipped, 'filtered');
  await background.set({ channels: '', enabled: false });
  await finish(world, draft(background, 'good night'));
  assert.equal(background.requests.length, 1);
});

test('a draft goes into its own language with every engine, and chat keeps its own', async () => {
  const sent = {
    gtx: ({ url }) => new URL(url).searchParams.get('tl'),
    official: ({ options }) => JSON.parse(options.body).target,
    azure: ({ url }) => new URL(url).searchParams.get('to'),
    deepl: ({ options }) => JSON.parse(options.body).target_lang,
    local: ({ options }) => /into (\w+)/.exec(JSON.parse(options.body).messages[0].content)[1]
  };
  const expected = { gtx: ['iw', 'en'], official: ['he', 'en'], azure: ['he', 'en'], deepl: ['HE', 'EN-US'], local: ['Hebrew', 'English'] };
  for (const [engine, target] of Object.entries(sent)) {
    const world = createWorld({ sync: { ...typing, ...only(engine), localModel: 'fixture' },
      local: { googleApiKey: 'test-key-not-real-000000', azureApiKey: 'test-key-not-real-000000', relayEnabled: true } });
    world.azureAllowed = true;
    const background = startBackground(world, () => {});
    await background.settingsReady();
    const answers = await finish(world, Promise.all([draft(background, 'hello friends', { target: 'he' }), background.translate('こんにちは')]));
    assert.deepEqual(answers.map((answer) => answer.success), [true, true], engine);
    // They share no request, because one request has one language.
    assert.deepEqual(background.requests.map(target).sort(), [...expected[engine]].sort(), engine);
  }
});

test('a draft into a Chinese channel stays on this device with whichever Chinese is prepared', async () => {
  const route = { priority1: 'browser', priority2: 'gtx', priority3: 'none' };
  for (const [pairs, extra, expected] of [
    // Prepared before Traditional was a choice. The channel only looks Traditional.
    [['en:zh', 'zh:en'], { guessed: true }, 'zh'],
    [['en:zh', 'en:zh-Hant'], { guessed: true }, 'zh-Hant'],
    // Someone who chose Traditional gets it, even if that means their next engine.
    [['en:zh'], {}, 'gtx'],
    [['ja:zh'], { guessed: true }, 'gtx']
  ]) {
    const world = createWorld({ sync: { ...typing, ...route }, local: { browserPairs: pairs } });
    const targets = [];
    world.model = async (message) => { if (message.type === 'model_translate') { targets.push(message.target); return { translation: '大家好' }; } };
    const background = startBackground(world, () => {});
    const answer = await finish(world, draft(background, 'hello friends', { target: 'zh-Hant', ...extra }));
    assert.equal(answer.success, true);
    assert.deepEqual(expected === 'gtx' ? [answer.engine, targets.length] : targets, expected === 'gtx' ? ['gtx', 0] : [expected], JSON.stringify(pairs));
    assert.equal(background.requests.length, expected === 'gtx' ? 1 : 0);
  }
});

test('a draft that nothing can translate says why, and not what is wrong for chat', async () => {
  const world = createWorld({ sync: { ...typing, ...only('offline') } });
  world.model = async () => {};
  assert.match((await finish(world, draft(startBackground(world, () => {}), 'hello friends'))).error, /only translates into English$/);
});

test('every service is asked for Traditional Chinese by its own name', async () => {
  const sent = {
    gtx: ({ url }) => new URL(url).searchParams.get('tl'),
    official: ({ options }) => JSON.parse(options.body).target,
    azure: ({ url }) => new URL(url).searchParams.get('to'),
    deepl: ({ options }) => JSON.parse(options.body).target_lang,
    local: ({ options }) => /Translate the user's message into ([\w ]+)\./.exec(JSON.parse(options.body).messages[0].content)[1]
  };
  const expected = { gtx: ['zh-TW', 'zh-CN'], official: ['zh-TW', 'zh-CN'], azure: ['zh-Hant', 'zh-Hans'], deepl: ['ZH-HANT', 'ZH-HANS'],
    local: ['Traditional Chinese', 'Chinese'] };
  for (const [engine, target] of Object.entries(sent)) {
    const world = createWorld({ sync: { ...typing, ...only(engine), localModel: 'fixture', targetLanguage: 'zh-Hant' },
      local: { googleApiKey: 'test-key-not-real-000000', azureApiKey: 'test-key-not-real-000000', relayEnabled: true } });
    world.azureAllowed = true;
    const background = startBackground(world, () => {});
    await background.settingsReady();
    const chat = await finish(world, background.translate('こんにちは', 1, { source: 'ja' }));
    assert.equal(chat.success, true, engine);
    assert.equal((await finish(world, draft(background, 'hello friends', { target: 'zh' }))).success, true, engine);
    assert.deepEqual(background.requests.map(target), expected[engine], engine);
    // A message that is already Chinese needs no engine.
    assert.equal((await finish(world, background.translate('你好', 1, { source: 'zh' }))).skipped, 'filtered', engine);
  }
});

test('Local only, a missing agreement and a used-up limit stop a draft like any message', async () => {
  for (const [local, sync, reason] of [
    [{ offlineOnly: true }, {}, /Local only/], [{ onlineAllowed: undefined }, {}, /agreement/],
    [{ onlineAllowed: false }, {}, /online translation is off/], [{}, { gtxHourlyLimit: 0 }, /turned off/]
  ]) {
    const world = createWorld({ sync: { ...typing, ...only('gtx'), ...sync }, local });
    const background = startBackground(world, () => {});
    const answer = await finish(world, draft(background, 'hello friends'));
    assert.equal(answer.success, false);
    assert.match(answer.error, reason);
    assert.equal(background.requests.length, 0);
  }
});

test('a draft goes ahead of waiting chat', async () => {
  const world = createWorld({ sync: { ...typing, ...only('local'), localModel: 'fixture' } });
  const background = startBackground(world, () => {});
  await background.settingsReady();
  const chat = Promise.all(Array.from({ length: 6 }, (_, i) => background.translate('こんにちは' + i)));
  await finish(world, Promise.all([draft(background, 'hello friends'), chat]));
  const order = background.requests.map((request) => request.text);
  assert.ok(order.indexOf('hello friends') <= 3, order.join());
});

test('the dictionary and the languages someone reads do not touch a draft', async () => {
  const world = createWorld({ sync: { ...typing, ...only('gtx'), skippedLanguages: 'en,ja', slangEnabled: true, slangDictionary: 'gg = good game' } });
  const background = startBackground(world, () => {});
  assert.equal((await finish(world, draft(background, 'gg'))).translation, 'EN gg');
  assert.equal((await finish(world, draft(background, 'もう終わり', { source: 'ja' }))).skipped, 'filtered');
});

test('a draft with an unknown language, no text or too much text is refused', async () => {
  const world = createWorld({ sync: typing });
  const background = startBackground(world, () => {});
  for (const extra of [{ target: 'xx' }, { target: 'constructor' }, { source: '' }, { text: '  ' }, { text: 'a'.repeat(501) }]) {
    assert.equal((await draft(background, 'hello', extra)).skipped, 'invalid');
  }
  // Only a tab can send one, so other extension pages get no answer.
  assert.equal(await background.send({ type: 'translate_draft', text: 'hello', source: 'en', target: 'ja' }, { id: 'fixture' }), undefined);
  assert.equal(background.requests.length, 0);
});

test('a local model gets its own instructions for a draft, unless someone wrote their own', async () => {
  for (const [localPrompt, expected] of [[undefined, /viewer is about to post into Japanese/], ['Say it in {target}.', /^Say it in Japanese\./]]) {
    const world = createWorld({ sync: { ...typing, ...only('local'), localModel: 'fixture', ...(localPrompt && { localPrompt }) } });
    const background = startBackground(world, () => {});
    await finish(world, draft(background, 'hello friends'));
    assert.match(JSON.parse(background.requests[0].options.body).messages[0].content, expected);
  }
});

test('today’s totals hold no text, survive a restart, clear, and start again the next day', async () => {
  const world = createWorld({ sync: only('gtx') });
  let fail = false;
  const respond = () => fail ? { status: 400 } : {};
  let background = startBackground(world, respond);
  await finish(world, background.translate('안녕'));
  await finish(world, background.translate('안녕'));
  fail = true;
  await finish(world, background.translate('실패'));
  const totals = async () => {
    const { day, ...counts } = JSON.parse(JSON.stringify((await finish(world, toolbar(background))).today));
    return counts;
  };
  assert.deepEqual(await totals(), { translated: 1, cached: 1, failed: 1 });
  assert.deepEqual(Object.keys(world.local.today).sort(), ['cached', 'day', 'failed', 'translated']);
  background = startBackground(world, respond);
  assert.deepEqual(await totals(), { translated: 1, cached: 1, failed: 1 });
  world.now += 24 * 60 * 60 * 1000;
  assert.deepEqual(await totals(), { translated: 0, cached: 0, failed: 0 });

  // Clear also forgets the translations themselves.
  fail = false;
  await world.run();
  background = startBackground(world, () => {});
  await finish(world, background.translate('감사'));
  const before = background.requests.length;
  await finish(world, toolbar(background, 'toolbar_clear'));
  assert.deepEqual(await totals(), { translated: 0, cached: 0, failed: 0 });
  assert.equal((await finish(world, background.translate('감사'))).cached, undefined);
  assert.equal(background.requests.length, before + 1);
});

test('only the toolbar menu can read or clear the totals', async () => {
  const world = createWorld();
  const background = startBackground(world, () => {});
  for (const sender of [{ tab: { id: 1 } }, { id: 'other', url: 'chrome-extension://fixture/quick.html' }]) {
    assert.equal(await background.send({ type: 'toolbar_clear' }, sender), undefined);
  }
  assert.deepEqual((await finish(world, toolbar(background))).engines.map(({ name, problem }) => [name, problem]),
    [['Free Google', undefined], ['Google Cloud', 'no API key']]);
});

test('display and typing settings never start chat again', async () => {
  const world = createWorld({ sync: only('gtx') });
  world.signals = [];
  const background = startBackground(world, () => {});
  await background.settingsReady();
  for (const change of [{ layout: 'below' }, { showOriginal: false }, { languageBadge: true }, { composeEnabled: true }, { composeLanguage: 'ko' }]) {
    await background.set(change);
    await world.run();
    assert.deepEqual(world.signals, [], JSON.stringify(change));
  }
});

test('the language of a stream comes from the tag Twitch adds', () => {
  const run = loadContent();
  const read = (...tags) => run(`tagLanguage(${JSON.stringify(tags)})`);
  for (const [tag, code] of [['日本語', 'ja'], ['한국어', 'ko'], ['Русский', 'ru'], ['Español', 'es'], ['Português', 'pt'], ['Norsk', 'no'],
    ['TiếngViệt', 'vi'], ['BahasaIndonesia', 'id'], ['ภาษาไทย', 'th'], ['中文', 'zh'], ['Türkçe', 'tr'], ['Română', 'ro'], ['English', 'en'], ['turkish', 'tr']]) {
    assert.equal(read(tag), code, tag);
  }
  // As seen on a Danish stream. Tags typed by hand are mostly in English.
  assert.equal(read('PVP', 'English', 'Turkish', 'Dansk', 'DropsEnabled'), 'da');
  assert.equal(read('gaming', 'Vtuber', ''), '');
});

test('a draft is read in its own language, and commands or emotes are left alone', () => {
  const run = loadContent();
  const read = (text, own = 'en') => run(`draftLanguage(${JSON.stringify(text)}, ${JSON.stringify(own)})`);
  assert.equal(read('hello everyone, great stream today'), 'en');
  assert.equal(read('hallo zusammen, wie geht es euch', 'de'), 'de');
  assert.equal(read('hello everyone, how are you today', 'de'), 'en');
  assert.equal(read('こんにちは'), 'ja');
  assert.equal(read('привет всем', 'ru'), 'ru');
  for (const text of ['/ban someone', '', '😀', 'https://example.com']) assert.equal(read(text), null, text);
});

test('every language has its own flag, a short code and its own name', () => {
  const run = loadContent();
  const codes = [...run('Object.keys(LANGUAGES)'), 'hbs'];
  const shapes = codes.map((code) => run(`JSON.stringify(FLAG_SHAPES[${JSON.stringify(code)}])`));
  shapes.forEach((shape, i) => assert.ok(shape, codes[i]));
  // Both forms of Norwegian share a flag, and their codes tell them apart.
  const repeated = codes.filter((code, i) => shapes.indexOf(shapes[i]) !== shapes.lastIndexOf(shapes[i]));
  assert.deepEqual(repeated, ['no', 'nn']);
  for (const code of codes) assert.match(run(`languageCode(${JSON.stringify(code)})`), /^[A-Z]{2,3}$/);
  for (const code of codes.slice(0, -1)) assert.ok(run(`nativeName(${JSON.stringify(code)})`).length > 1, code);
});

test('the toolbar offers every display and typing setting, and nothing in the extension sends a message', () => {
  const page = read('quick.html');
  const settings = vm.runInNewContext(read('text.js') + read('languages.js') + ';[...DISPLAY_FIELDS, ...COMPOSE_FIELDS]');
  for (const field of settings.filter((name) => !['color', 'showEngine'].includes(name))) {
    assert.match(page, new RegExp(`(?:id|name)="${field}"`), field);
    assert.match(read('popup.html'), new RegExp(`id="${field}"`), field);
  }
  for (const file of ['compose.js', 'content.js']) {
    assert.doesNotMatch(read(file), /send-button|chat-send|\.submit\(|requestSubmit|key: ?'Enter'/, file);
  }
});
