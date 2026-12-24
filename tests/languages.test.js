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
  const classify = run('(i18n) => { chrome.i18n = i18n; return (text) => resolveLanguage(planLanguage(text, settings), detectLocally); }')(api);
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

test('an English greeting does not suppress the foreign part of a message', async () => {
  const { classify } = classifier({ detectLatin: false, prediction: 'fr', reliable: true });
  for (const line of ['hello à tous', 'hello кто здесь', 'hello amigos ¿cómo están?', 'good night à demain']) {
    assert.notEqual(await classify(line), 'en');
  }
  assert.equal(await classify('最高'), 'ja');
  assert.equal(await classify('神回'), 'ja');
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

test('a disabled or differently targeted dictionary never substitutes a translation', () => {
  const entries = loadContent()('dictionaryEntries');
  const options = { slangEnabled: true, slangTarget: 'en', targetLanguage: 'en', slangDictionary: ' hola = hi\n GG = Good Game\nx = y = 1' };
  assert.equal(entries(options).get('gg'), 'Good Game');
  assert.equal(entries(options).get('x'), 'y = 1');
  assert.equal(entries(options).get('hola amigos'), undefined);
  assert.equal(entries({ ...options, targetLanguage: 'fr' }).size, 0);
  assert.equal(entries({ ...options, slangEnabled: false }).size, 0);
});
