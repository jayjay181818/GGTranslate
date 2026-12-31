// The extension's own text in other languages: every translation is complete and fits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { read } = require('./helpers');

const folder = path.join(__dirname, '../_locales');
const messages = (locale) => JSON.parse(read(`_locales/${locale}/messages.json`));
const locales = fs.readdirSync(folder).filter((name) => name !== 'en');
const own = ['app_name', 'app_description', 'toggle_command', 'language'];
const parts = (text) => [...text.matchAll(/\$[1-9]|<\/?\d>/g)].map((match) => match[0]).sort();

test('every text has its own key, and the script that shows it passes plain text', async () => {
  const { interfaceText } = await import('../scripts/interface-text.mjs');
  const texts = interfaceText();
  assert.ok(texts.length > 300);
  const keys = new Map();
  for (const [key, english] of texts) {
    assert.ok(!keys.has(key) && !own.includes(key), `“${english}” and “${keys.get(key)}” have the same key`);
    keys.set(key, english);
  }
  // Anything but quoted text would be missing from the list above.
  for (const file of fs.readdirSync(path.join(__dirname, '..')).filter((name) => name.endsWith('.js') && name !== 'text.js')) {
    const others = [...read(file).matchAll(/(?<![\w.$])t\((?!\s*')(.*)/g)].map((match) => match[1]);
    // Problems reported by models.html, which are in the list too.
    assert.deepEqual(others, file === 'browser-engine.js' ? ['result.error, ...(result.values || [])));', 'answer.error) } : answer);'] : [], file);
  }
});

test('every language has all the text, with the same values and links in it', async () => {
  const { interfaceText } = await import('../scripts/interface-text.mjs');
  const texts = interfaceText();
  const expected = [...own, ...texts.map(([key]) => key)].sort();
  assert.deepEqual(locales, ['de', 'es', 'fr', 'ja', 'ko', 'pt_BR']);
  for (const locale of locales) {
    const saved = messages(locale);
    assert.deepEqual(Object.keys(saved).sort(), expected, locale);
    assert.equal(saved.language.message, locale.replace('_', '-'));
    for (const [key, english] of texts) {
      const { message } = saved[key];
      assert.ok(message.trim(), `${locale} ${key}`);
      assert.deepEqual(parts(message), parts(english), `${locale} ${key}`);
      // Chrome refuses the whole extension over $anything$, because that names a placeholder.
      assert.doesNotMatch(message, /\$[\w@]+\$/, `${locale} ${key}`);
    }
  }
});

test('the store name and description fit in every language', () => {
  for (const locale of ['en', ...locales]) {
    const { app_name: name, app_description: description } = messages(locale);
    assert.match(name.message, /^GGTranslate – .*Twitch/, locale);
    assert.ok(name.message.length <= 75, locale);
    assert.ok(description.message.length <= 132, `${locale}: ${description.message.length}`);
  }
});

test('text falls back to English, and values keep their order', () => {
  const load = (i18n) => {
    const context = vm.createContext({ chrome: { i18n }, Intl });
    for (const file of ['text.js', 'languages.js']) vm.runInContext(read(file), context);
    return (code) => vm.runInContext(code, context);
  };
  const english = load({ getMessage: () => '' });
  assert.equal(english("t('$1 of $2 packs installed', 3, 42)"), '3 of 42 packs installed');
  assert.equal(english("languageName('ja')"), 'Japanese');

  const saved = { language: 'es', '1_of_2_packs_installed': '$2 paquetes, $1 instalados', off: 'No', lower_off: 'no' };
  const spanish = load({ getMessage: (key, values = []) => (saved[key] || '').replace(/\$(\d)/g, (_, index) => values[index - 1]) });
  assert.equal(spanish("t('$1 of $2 packs installed', 3, 42)"), '42 paquetes, 3 instalados');
  assert.deepEqual([spanish("t('Off')"), spanish("t('off')"), spanish("t('Not in the list')")], ['No', 'no', 'Not in the list']);
  assert.equal(spanish("languageName('ja')"), 'Japonés');
  assert.equal(spanish("languageName('')"), undefined);
  assert.equal(spanish('LANGUAGES.ja'), 'Japanese');
  // Chrome stops answering in a tab that was open during an update.
  const stopped = load({ getMessage: () => { throw new Error('Extension context invalidated.'); } });
  assert.equal(stopped("t('Dismiss')"), 'Dismiss');
});

test('every language name is known in every language', () => {
  for (const locale of locales) {
    const context = vm.createContext({ chrome: { i18n: { getMessage: (key) => key === 'language' ? locale.replace('_', '-') : '' } }, Intl });
    for (const file of ['text.js', 'languages.js']) vm.runInContext(read(file), context);
    const choices = vm.runInContext('languageChoices()', context);
    assert.equal(new Set(choices.map(([, name]) => name)).size, vm.runInContext('Object.keys(LANGUAGES).length', context), locale);
    for (const [code, name] of choices) assert.notEqual(name.toLowerCase(), code, `${locale} ${code}`);
  }
});
