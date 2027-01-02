const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadContent } = require('./helpers');

function classifier({ targetLanguage = 'en', detectLatin = true, prediction = 'es', reliable = false, detector } = {}) {
  let calls = 0;
  const api = { async detectLanguage() {
    calls++;
    return { isReliable: reliable, languages: [{ language: prediction, percentage: 100 }] };
  } };
  const run = loadContent({ LanguageDetector: detector });
  run(`settings = ${JSON.stringify({ targetLanguage, detectLatin })}`);
  const classify = run('(i18n) => { chrome.i18n = i18n; return (text, hint) => resolveLanguage(planLanguage(text, settings, hint), detectLocally); }')(api);
  return { classify, calls: () => calls };
}

test('short greetings and distinctive scripts are identified locally without an API call', async () => {
  const { classify, calls } = classifier();
  for (const [sample, code] of [
    ['hola amigos', 'es'], ['Buenas noches', 'es'], ['Guten Morgen', 'de'], ['Bonjour tout le monde', 'fr'],
    ['obrigado!', 'pt'], ['grazie', 'it'], ['hello friends', 'en'], ['草', 'ja'], ['안녕', 'ko'], ['你好', 'zh'],
    ['ありがとう', 'ja'], ['привет', 'ru'], ['Дякую тобі', 'uk'], ['مرحبا', 'ar'], ['สวัสดี', 'th']
  ]) assert.equal(await classify(sample), code, sample);
  assert.equal(calls(), 0);
});

test('a language saved for a channel has to be one language', () => {
  const run = loadContent();
  for (const [hint, source] of [['"es"', 'es'], ['["es"]', ''], ['{}', ''], ['null', ''], ['"xx"', '']]) assert.equal(run(`channelSource({ test: ${hint} }, 'test')`), source, hint);
});

test('browser sync holds Traditional Chinese in a way that older versions understand', () => {
  const run = loadContent();
  const plain = (code) => JSON.parse(run(`JSON.stringify(${code})`));
  for (const [language, stored] of [['zh-Hant', { targetLanguage: 'zh', targetScript: 'Hant' }], ['zh', { targetLanguage: 'zh', targetScript: '' }], ['ja', { targetLanguage: 'ja' }]]) {
    assert.deepEqual(plain(`toSync({ targetLanguage: '${language}' })`), stored);
    assert.equal(run(`fromSync(${JSON.stringify(stored)}).targetLanguage`), language);
  }
  // An older version only ever changes the language.
  assert.deepEqual(plain("fromSync({ targetLanguage: 'ja', targetScript: 'Hant', color: '#fff' })"), { targetLanguage: 'ja', color: '#fff' });
  assert.deepEqual(plain("toSync({ enabled: false, slangTarget: 'zh-Hant', composeLanguage: '' })"), { enabled: false, slangTarget: 'zh', slangScript: 'Hant', composeLanguage: '' });
});

test('messages in Chinese that the reader skips still show how a channel writes it', () => {
  const run = loadContent();
  run("settings.skippedLanguages = 'zh'; channel = 'c'; sourceHints = { c: 'zh' }; document.querySelectorAll = () => []");
  assert.equal(run('channelLanguage()'), 'zh-Hant');
  for (const text of ['谢谢大家', '这是这个问题']) assert.equal(run('rowLanguage')(text), null);
  assert.equal(run('channelLanguage()'), 'zh');
});

test('an English greeting does not suppress the foreign part of a message', async () => {
  const { classify } = classifier({ detectLatin: false, prediction: 'fr', reliable: true });
  for (const line of ['hello à tous', 'hello кто здесь', 'hello amigos ¿cómo están?', 'good night à demain']) {
    assert.notEqual(await classify(line), 'en');
  }
  assert.equal(await classify('最高'), 'ja');
  assert.equal(await classify('神回'), 'ja');
});

test('short Scandinavian and Romanian chat chooses the right offline pack before a misleading browser guess', async () => {
  const { classify, calls } = classifier({ prediction: 'de' });
  for (const [code, examples] of Object.entries({
    sv: ['Hej allihopa!', 'Snyggt spelat!', 'Tack så mycket!'],
    no: ['Hei alle sammen!', 'Hei verden', 'Tusen takk!', 'Bra spilt'],
    da: ['Hej alle sammen!', 'Hej verden', 'Mange tak!', 'Godt spillet!', 'Tak for streamen!', 'Det var helt utroligt'],
    ro: ['Salut tuturor!', 'Mulțumesc mult!', 'Multumesc', 'Foarte bine!', 'Bine jucat!']
  })) for (const text of examples) assert.equal(await classify(text), code, text);
  assert.equal(calls(), 0);
  assert.equal(await classifier({ prediction: 'nb-NO' }).classify('det var utrolig morsomt'), 'no');
  assert.equal(await classifier({ detectLatin: false }).classify('Hei alle sammen!'), null);
  for (const word of ['hej', 'hei', 'tak']) assert.equal(await classify(word), null);
  assert.equal(await classify('that was a nice tack'), 'en');
});

test('Cyrillic chat uses distinctive letters and words instead of assigning shared letters to a single language', async () => {
  const { classify, calls } = classifier({ prediction: 'ru' });
  for (const [code, lines] of Object.entries({
    be: ['Прывітанне ўсім!', 'Вялікі дзякуй за дапамогу!', 'Як справы?', 'Дзякуй за падтрымку!', 'Гульня ідзе', 'Віншую з перамогай!'],
    uk: ['Щиро дякую!', 'Дякую тобі!', 'Вітаю з перемогою!', 'Як справи?', 'Калібр зброї'],
    ru: ['Добрый вечер!', 'Большое спасибо!', 'У подъезда', 'Как дела?'],
    bg: ['Благодаря много!', 'Здравейте!', 'Български', 'Къде си?'],
    sr: ['Хвала вам на помоћи!', 'Здраво свима!', 'Одлично одиграно!', 'Ђорђе']
  })) for (const line of lines) assert.equal(await classify(line), code, line);
  assert.equal(calls(), 0);
  for (const [line, code] of [['Ці будзеш гуляць?', 'be'], ['Іде гра', 'uk'], ['Всем доброй ночи', 'ru'], ['Здраво другари', 'sr']]) {
    const detector = classifier({ prediction: code });
    assert.equal(await detector.classify(line), code);
    assert.equal(detector.calls(), 1);
  }
});

test('distinctive greetings and accents disambiguate neighbouring Latin-script languages', async () => {
  const { classify } = classifier({ prediction: 'de' });
  for (const [code, lines] of Object.entries({
    ca: ['Hola a tothom!', 'Hola, com estàs?', 'Gràcies!', 'Bona nit!'],
    gl: ['Grazas!', 'Moitas grazas!', 'Que tal estades?', 'Boas noites!'],
    es: ['Hola a todos!', 'Muchas gracias!', 'Buenas noches!'],
    pt: ['Olá a todos!', 'Boa noite!'],
    sq: ['Përshëndetje!', 'Pershendetje te gjitheve!', 'Faleminderit shumë!'],
    eu: ['Kaixo!', 'Eskerrik asko!', 'Egun on!', 'Zer moduz?'],
    az: ['Təşəkkürlər!', 'Çox sağ ol!', 'Sən necə oynayırsan?'],
    tr: ['Çok teşekkürler!', 'Herkese merhaba!'],
    is: ['Takk fyrir!', 'Góðan daginn!', 'Hvenær byrjar næsti leikur?', 'Þetta var frábært!'],
    nn: ['Korleis går det?', 'Eg veit ikkje', 'Kva spelar du?', 'Når byrjar den neste kampen?', 'Eg likar dette spelet!'],
    no: ['Hei verden!', 'Jeg liker dette spillet!']
  })) for (const line of lines) assert.equal(await classify(line), code, line);
  assert.equal(await classify('Moitas grazas!'.normalize('NFD')), 'gl');
  assert.equal(await classify('@viewer Gràcies!'.normalize('NFD')), 'ca');
  assert.equal(await classify('I need a 10 kVA generator'), 'en');
  assert.equal(await classify('Das Wetter ist heiter und sonnig'), 'de');
  assert.equal(await classifier({ detectLatin: false }).classify('Kaixo denoi!'), null);
});

test('channel hints settle short shared phrases without overriding strong evidence or treating Bokmål as Nynorsk', async () => {
  const { classify } = classifier({ prediction: 'nb-NO' });
  assert.equal(await classify('Tusen takk!', 'nn'), 'nn');
  assert.equal(await classify('Tusen takk!'), 'no');
  assert.equal(await classify('Hei verden', 'nn'), 'no');
  assert.equal(await classify('Korleis går det?', 'no'), 'nn');
  assert.equal(await classifier({ prediction: 'nn-NO' }).classify('Uvanleg bra spelt'), 'nn');
  assert.equal(await classifier({ prediction: 'tr' }).classify('Burada kim var?', 'az'), 'az');
  assert.equal(await classifier({ prediction: 'tr', reliable: true }).classify('Burada kim var?', 'az'), 'tr');
  assert.equal(await classifier({ prediction: 'bs' }).classify('Salam dostlar!', 'az'), 'az');
  assert.equal(await classifier({ prediction: 'und' }).classify('uncertain text', 'be'), '');
  assert.equal(await classifier({ prediction: 'be' }).classify('uncertain text'), '');
});

test('Bosnian, Croatian and Serbian keep their own hints and filters while sharing ambiguous chat', async () => {
  const { classify } = classifier({ prediction: 'sl' });
  assert.equal(await classify('Bok svima!', 'bs'), 'hr');
  assert.equal(await classify('Хвала пуно!', 'hr'), 'sr');
  assert.equal(await classify('Kada počinje sledeća utakmica?'), 'sr');
  assert.equal(await classify('Hvala puno!'), 'hbs');
  const skip = loadContent()('skipLanguage');
  for (const code of ['bs', 'hr', 'sr']) {
    assert.equal(await classify('Pozdrav svima!', code), code);
    assert.equal(await classify('Dobra igra!', code), code);
    assert.equal(skip({ skippedLanguages: code, targetLanguage: 'en' }, 'hbs'), true);
    assert.equal(skip({ skippedLanguages: 'hr', targetLanguage: 'en' }, code), code === 'hr');
  }
  assert.equal(await classifier({ prediction: 'sr_Latn' }).classify('Volim ovu igru'), 'sr');
  assert.equal(skip({ skippedLanguages: 'sl', targetLanguage: 'en' }, 'hbs'), false);
});

test('noise and likely English stay on the device, and uncertain lines keep a usable guess', async () => {
  for (const text of ['Nice!', 'I love Pokémon', 'that café scene was so good', 'idk ¯\\_(ツ)_/¯', 'ಠ_ಠ bro what', 'he is so bad at this game']) {
    assert.equal(await classifier({ prediction: 'cs' }).classify(text), 'en', text);
  }
  for (const text of ['gg wp', 'jajaja', '༼ つ ◕_◕ ༽つ', 'ʕ•ᴥ•ʔ', '(ง •̀_•́)ง', 'LOL 😂', 'https://example.test/日本語', '@준수', '  !song 다음', '🎉 8888']) {
    assert.equal(await classifier().classify(text), null);
  }
  assert.equal(await classifier({ detectLatin: false }).classify('hola amigos'), null);
  assert.equal(await classifier({ prediction: 'ceb' }).classify('amazing play today'), 'en');
  assert.equal(await classifier({ prediction: 'ceb' }).classify('ang galing mo naman'), '');
  assert.equal(await classifier({ prediction: 'es' }).classify('que buena jugada'), 'es');
  assert.equal(await classifier({ reliable: true, prediction: 'pt-BR' }).classify('como voce esta hoje'), 'pt');
  assert.equal(await classifier({ prediction: 'en', targetLanguage: 'fr' }).classify('what are we doing now'), 'en');
  assert.equal(await classifier({ prediction: 'und' }).classify('café'), '');
});

test('a prepared language detector is used only when available, without triggering downloads', async () => {
  let created = 0;
  function mock(state) {
    return {
      availability: async () => state,
      async create() {
        created++;
        return { detect: async () => [{ detectedLanguage: 'it', confidence: 0.98 }] };
      }
    };
  }
  const offline = classifier({ detector: mock('downloadable') });
  assert.equal(await offline.classify('come stai oggi'), 'es');
  assert.equal(offline.calls(), 1);
  assert.equal(created, 0);
  const ready = classifier({ detector: mock('available') });
  assert.equal(await ready.classify('come stai oggi'), 'it');
  assert.equal(await ready.classify('parli italiano'), 'it');
  assert.equal(created, 1);
  assert.equal(ready.calls(), 0);
});

test('channel rules cover normal, moderator, popout, embedded and replay URLs with unresolved owner protection', () => {
  for (const pathname of ['/Some_User', '/moderator/some_user', '/popout/some_user/chat', '/embed/some_user/chat', '/some_user/videos', '/u/some_user/stream-manager', '/popout/u/some_user/stream-manager/chat']) {
    assert.equal(loadContent({ location: { pathname } })('getChannel()'), 'some_user');
  }
  const replay = loadContent({ location: { pathname: '/videos/111' }, document: {
    addEventListener() {}, querySelector: () => ({ pathname: '/TheOwner' })
  } });
  assert.equal(replay('getChannel()'), 'theowner');
  assert.equal(loadContent({ location: { pathname: '/directory' } })('getChannel()'), '');
  const allowed = replay('allowedChannel');
  assert.equal(allowed({ channels: 'theowner' }, ''), false);
  assert.equal(allowed({ channels: '#TheOwner, test' }, 'theowner'), false);
  assert.equal(allowed({ channels: 'theowner' }, 'another'), true);
  assert.equal(allowed({ channelMode: 'include', channels: 'theowner' }, 'theowner'), true);
  assert.equal(allowed({ channelMode: 'include', channels: '' }, 'unknown'), false);
});

test('channel hints only fill uncertain sources and respect existing filters', async () => {
  const run = loadContent();
  const classify = run('(t,h) => resolveLanguage(planLanguage(t, CONTENT_DEFAULTS, h))');
  const hint = run('channelSource');
  assert.equal(hint({ foo: 'ja' }, 'bar'), '');
  assert.equal(hint({ foo: 'invalid' }, 'foo'), '');
  assert.equal(classify('初見', hint({ foo: 'ja' }, 'foo')), 'ja');
  assert.equal(classify('안녕하세요', 'ja'), 'ko');
  assert.equal(classify('!song 神回', 'ja'), null);
  assert.equal(classify('uncertain plain words', 'ja'), '');
  assert.equal(classify('uncertain plain words', 'es'), 'es');
  assert.equal(await run("resolveLanguage(planLanguage('初見', CONTENT_DEFAULTS, 'ja'), async () => ({isReliable:true,languages:[{language:'zh',percentage:100}]}))"), 'zh');
});

test('toolbar changes preserve other channel rules in both modes', () => {
  const toggle = loadContent()('channelRule');
  for (const channelMode of ['exclude', 'include']) {
    const settings = { channelMode, channels: 'other' };
    const enabled = channelMode === 'include';
    settings.channels = toggle(settings, 'fixture', enabled);
    assert.equal(settings.channels, 'other, fixture');
    assert.equal(toggle(settings, 'fixture', !enabled), 'other');
  }
});

test('Traditional Chinese is a language to translate into, while messages are only ever Chinese', () => {
  const run = loadContent();
  const all = (list) => JSON.parse(run(`JSON.stringify(${list})`));
  assert.equal(all('Object.keys(LANGUAGES)').includes('zh-Hant'), false);
  assert.deepEqual(all('Object.keys(TARGETS).filter((code) => !Object.hasOwn(LANGUAGES, code))'), ['zh-Hant']);
  // Someone who reads one also reads the other, so neither is translated for them.
  for (const target of ['zh', 'zh-Hant']) {
    assert.equal(run(`skipLanguage({ targetLanguage: '${target}', skippedLanguages: '' }, 'zh')`), true, target);
    assert.equal(run(`skipLanguage({ targetLanguage: '${target}', skippedLanguages: '' }, 'ja')`), false, target);
  }
  // The choice is named everywhere someone picks between the two, and nowhere else.
  assert.deepEqual(all("['zh', 'zh-Hant', 'ja'].map(targetName)"), ['Chinese (Simplified)', 'Chinese (Traditional)', 'Japanese']);
  assert.equal(run("languageName('zh')"), 'Chinese');
  assert.deepEqual(all("['zh-TW', 'zh-HK', 'zh_MO', 'zh-Hant-SG', 'zh-CN', 'zh', 'zh-SG', 'pt-BR', 'sw', ''].map(ownTarget)"),
    ['zh-Hant', 'zh-Hant', 'zh-Hant', 'zh-Hant', 'zh', 'zh', 'zh', 'pt', '', '']);
});

test('what someone types follows the way a channel writes Chinese', () => {
  const run = loadContent();
  // A character in both lists would tell nothing.
  const [traditional, simplified] = ['TRADITIONAL', 'SIMPLIFIED'].map((name) => [...run(name + '.source').slice(1, -1)]);
  assert.deepEqual(traditional.filter((character) => simplified.includes(character)), []);
  assert.equal(new Set(traditional).size, traditional.length);
  assert.equal(new Set(simplified).size, simplified.length);
  const written = (...texts) => run(`writtenChinese(${JSON.stringify(texts)})`);
  assert.equal(written('這個主播好強', '什麼時候開始'), 'zh-Hant');
  assert.equal(written('这个主播好强', '什么时候开始'), 'zh');
  assert.equal(written('这个主播好强', '這個', '什么时候开始'), 'zh');
  // Nothing to go by, as in "good" or "ha ha".
  assert.equal(written('好', '哈哈'), 'zh-Hant');
  assert.equal(written(), 'zh-Hant');
  // 死 is written the same in both.
  assert.equal(written('笑死', '太强了'), 'zh');
});

test('a disabled or differently targeted dictionary never substitutes a translation', () => {
  const entries = loadContent()('dictionaryEntries');
  const options = { slangEnabled: true, slangTarget: 'en', targetLanguage: 'en', slangDictionary: ' hola = hi\n GG = Good Game\nx = y = 1' };
  assert.equal(entries(options).get('gg'), 'Good Game');
  assert.equal(entries(options).get('x'), 'y = 1');
  assert.equal(entries(options).get('hola amigos'), undefined);
  assert.equal(entries({ ...options, targetLanguage: 'fr' }).size, 0);
  assert.equal(entries({ ...options, slangEnabled: false }).size, 0);
});
