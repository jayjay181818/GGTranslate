// A message that someone clicked to translate it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground, loadContent } = require('./helpers');

const ask = (background, text, extra) => background.translate(text, 1, { asked: true, ...extra });
async function settle(world, promise, ms = 20000) {
  await world.run(ms);
  return promise;
}

test('a clicked message is translated whatever the language filters say', async () => {
  const world = createWorld({ sync: { skippedLanguages: 'es' } });
  const background = startBackground(world, () => {});
  for (const [text, source] of [['hola amigos', 'es'], ['to je easy', 'en']]) {
    assert.equal((await settle(world, background.translate(text, 1, { source }))).skipped, 'filtered');
    assert.equal((await settle(world, ask(background, text, { source }))).translation, 'EN ' + text);
  }
  assert.equal(background.requests.length, 2);
  // Where translation is off, it stays off.
  await background.set({ channels: 'quiet' });
  assert.equal((await settle(world, ask(background, 'hola', { source: 'es', channel: 'quiet' }))).skipped, 'filtered');
  await background.set({ enabled: false });
  assert.equal((await settle(world, ask(background, 'hola', { source: 'es' }))).success, false);
  assert.equal(background.requests.length, 2);
});

test('a clicked message goes ahead of chat, and waiting messages share its request', async () => {
  const world = createWorld();
  // Free Google has used its quick requests, so chat waits its turn.
  world.local.usage = { gtxTimestamps: Array.from({ length: 30 }, (_, i) => world.now - (30 - i) * 6000), gtxDay: new Date(world.now).toDateString(), gtxDaily: 30 };
  const background = startBackground(world, () => {});
  const chat = background.translate('안녕하세요', 1, { source: 'ko' });
  await world.run(6000);
  assert.equal(background.requests.length, 0);
  const answer = await settle(world, ask(background, 'to je easy', { source: 'cs' }), 1000);
  assert.equal(answer.translation, 'EN to je easy');
  assert.deepEqual(background.requests.map(({ text }) => text), [['to je easy', '안녕하세요']]);
  assert.equal((await chat).success, true);
});

test('a clicked message reuses an answer that was shown, but not one that was hidden', async () => {
  const world = createWorld();
  const hidden = 'this could be english';
  const background = startBackground(world, ({ text }) => ({ json: [[text === hidden ? 'This might well be something else' : 'EN ' + text, text === hidden ? 'en' : 'es']] }));
  assert.equal((await settle(world, background.translate('hola amigos'))).translation, 'EN hola amigos');
  assert.equal((await settle(world, ask(background, 'hola amigos'))).cached, true);
  assert.equal(background.requests.length, 1);
  assert.equal((await settle(world, background.translate(hidden))).translation, '');
  assert.equal((await settle(world, ask(background, hidden))).translation, 'This might well be something else');
  assert.equal(background.requests.length, 3);
  // The same click again has its own answer already.
  assert.equal((await settle(world, ask(background, hidden))).cached, true);
  assert.equal(background.requests.length, 3);
});

test('clicking a message that an online service is busy with waits for that answer', async () => {
  const world = createWorld({ sync: { priority1: 'official', priority2: 'none' }, local: { googleApiKey: 'k'.repeat(30) } });
  const background = startBackground(world, () => ({ delay: 3000 }));
  const first = background.translate('hola amigos', 1, { source: 'es' });
  await world.run(1000);
  // The page gives the row up before it asks again.
  await background.send({ type: 'cancel_row', id: 1 }, { tab: { id: 1 } });
  const answer = await settle(world, ask(background, 'hola amigos', { source: 'es' }));
  assert.equal(answer.translation, 'EN hola amigos');
  assert.equal(background.requests.length, 1);
  assert.equal(world.local.usage.officialDailyChars, 'hola amigos'.length);
  await first;
});

test('a click on a line that another tab waits for changes nothing there, and costs nothing more', async () => {
  const world = createWorld({ sync: { priority1: 'official', priority2: 'none', skippedLanguages: 'fr' }, local: { googleApiKey: 'k'.repeat(30) } });
  const background = startBackground(world, ({ text }) => ({ delay: 3000, json: { data: { translations: [text].flat().map((line) => ({ translatedText: 'EN ' + line, detectedSourceLanguage: 'fr' })) } } }));
  const text = 'salut toi';
  const first = background.translate(text, 1, { id: 1 }), second = background.translate(text, 2, { id: 1 });
  await world.run(1000);
  await background.send({ type: 'cancel_row', id: 1 }, { tab: { id: 1 } });
  const click = ask(background, text, { id: 2 });
  await world.run(100);
  const third = background.translate(text, 3, { id: 1 });
  assert.equal((await settle(world, click)).translation, 'EN ' + text);
  assert.equal((await first).skipped, 'cancelled');
  for (const other of [second, third]) assert.equal((await other).translation, '');
  // Both answers are kept, each for its own kind of request.
  assert.equal((await settle(world, background.translate(text, 4))).translation, '');
  assert.equal((await settle(world, ask(background, text))).translation, 'EN ' + text);
  assert.equal(background.requests.length, 1);
  assert.equal(world.local.usage.officialDailyChars, text.length);
  assert.equal(world.local.today.translated, 1);
});

test('a click moves a waiting line to the front instead of asking for it twice', async () => {
  const world = createWorld({ sync: { priority1: 'local', priority2: 'none' } });
  const background = startBackground(world, () => ({ delay: 1000 }));
  const lines = ['안녕 하나', '안녕 둘', '안녕 셋', '안녕 넷'].map((text) => background.translate(text, 1, { source: 'ko' }));
  await world.run(100);
  const click = background.translate('안녕 넷', 2, { source: 'ko', asked: true });
  await settle(world, click);
  await Promise.all(lines);
  assert.deepEqual(background.requests.map(({ text }) => text), ['안녕 하나', '안녕 넷', '안녕 둘', '안녕 셋']);
});

test('a clicked message that says the same in the reader’s language shows nothing', async () => {
  const world = createWorld();
  const background = startBackground(world, ({ text }) => ({ json: [[text.replace('gonna', 'going to'), 'en']] }));
  assert.equal((await settle(world, ask(background, 'he is gonna win this one'))).translation, '');
  assert.equal((await settle(world, ask(background, 'pog'))).translation, '');
});

test('the best other guess is used for a message the filters took for the reader’s language', async () => {
  const guesses = [{ language: 'en', percentage: 60 }, { language: 'cy', percentage: 20 }, { language: 'cs', percentage: 10 }];
  const run = loadContent({ chrome: {
    storage: { onChanged: { addListener() {} }, sync: { get() {} } }, runtime: { onMessage: { addListener() {} } },
    i18n: { detectLanguage: async () => ({ isReliable: false, languages: guesses }) }
  } });
  const source = (text) => run(`likelySource(${JSON.stringify(text)})`);
  assert.equal(await source('to je easy'), 'cs');
  assert.equal(await source('hola amigos'), 'es');
  // What someone chose for this channel counts for more than a guess.
  run("channel = 'fixture'; sourceHints = { fixture: 'pl' }");
  assert.equal(await source('to je easy'), 'pl');
  run("sourceHints = { fixture: 'ja' }");
  assert.equal(await source('to je easy'), 'cs');
  guesses.length = 1;
  assert.equal(await source('to je easy'), '');
});
