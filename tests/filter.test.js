const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadContent } = require('./helpers');
const { FOREIGN, ENGLISH } = require('./chat-lines');

const CHOICES = '{ ...CONTENT_DEFAULTS, detectLatin: true }';
const lines = Object.entries(FOREIGN).flatMap(([code, texts]) => texts.map((text) => [code, text]));
// Every word of these is English too, so nothing in them points to another language.
const TOO_SHORT = ['on y va', 'no dai', 'i meni'];

test('short lines in other languages are not taken for English', () => {
  const plan = loadContent()(`(text, hint) => planLanguage(text, ${CHOICES}, hint)`);
  for (const hinted of [false, true]) {
    const skipped = lines.filter(([code, text]) => [null, 'en'].includes(plan(text, hinted ? code : ''))).map(([, text]) => text);
    assert.deepEqual(skipped.filter((text) => !TOO_SHORT.includes(text)), [], hinted ? 'with the channel’s language' : 'without it');
  }
});

test('ordinary English chat stays on this device', () => {
  const plan = loadContent()(`(text) => planLanguage(text, ${CHOICES}, '')`);
  assert.deepEqual(ENGLISH.filter((text) => ![null, 'en'].includes(plan(text))), []);
  for (const text of ['lol lmao', 'gg wp lol', 'LMAO WTF', 'gg']) assert.equal(plan(text), null, text);
});

test('the browser calling a foreign line English is not believed over its own words or the channel', async () => {
  const run = loadContent();
  const says = (language, isReliable = true) => async () => ({ isReliable, languages: [{ language, percentage: 100 }] });
  const classify = run(`(text, hint, detect) => resolveLanguage(planLanguage(text, ${CHOICES}, hint), detect)`);
  assert.equal(await classify('to je easy', '', says('en')), '');
  assert.equal(await classify('trop easy', 'fr', says('en')), 'fr');
  assert.equal(await classify('que crazy mano', 'pt', says('es', false)), 'pt');
  assert.equal(await classify('que crazy mano', '', says('es', false)), 'es');
  // A channel in another alphabet says nothing about a line in this one.
  assert.equal(await classify('que crazy mano', 'ja', says('es')), 'es');
});
