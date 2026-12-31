// Checks that the toolbar menu and settings fit in every language. Browsers cut a toolbar menu
// off at 600 pixels, so its longest usual version has to stay below that.
// node tests/browser-menu.cjs chrome, or with some languages: node tests/browser-menu.cjs helium de fr
const { launch, output, root, SLOW } = require('./browser-fixture.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const [browser = 'chrome', ...chosen] = process.argv.slice(2);
const locales = chosen.length ? chosen : fs.readdirSync(path.join(root, '_locales'));
const WIDTH = 380;

async function check(locale) {
  const { context, page, url, errors } = await launch(browser, process.env.GGT_EXTENSION || root, { args: [`--lang=${locale.replace('_', '-')}`] });
  const shot = (name) => page.screenshot({ path: path.join(output, `${browser}-${locale}-${name}.png`) });
  try {
    await page.goto(url);
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    await page.evaluate(async () => {
      await chrome.storage.local.set({ onlineAllowed: true });
      await chrome.storage.sync.set({ composeEnabled: true, priority1: 'browser', priority2: 'gtx', priority3: 'local', priority4: 'official' });
    });
    await page.setViewportSize({ width: WIDTH, height: 600 });
    await page.goto(url.replace('popup.html', 'quick.html'));
    await page.waitForSelector('#status-group:visible');
    await page.waitForFunction(() => !document.querySelector('#everywhere').disabled && document.querySelector('#route').textContent);
    const tall = await page.evaluate(() => {
      document.querySelector('#feedback').textContent = '';
      for (const id of ['controls', 'compose-row']) document.getElementById(id).hidden = false;
      document.querySelector('#login').textContent = t('Translate #$1', 'a_channel_with_25_letters');
      const line = document.querySelector('#route');
      line.className = '';
      line.textContent = t('Ready · $1 · $2 of $3 requests left this hour', t('Free Google'), 99, 99);
      line.append(Object.assign(document.createElement('small'), { textContent: [t('Prepare a language in settings to translate on this device.'), t('Only for the languages you have downloaded or prepared.'),
        t('Chat is faster than your engines, so some messages are skipped.')].sort((a, b) => b.length - a.length)[0] }));
      for (const [id, total] of [['translated', 1240], ['cached', 318], ['failed', 12]]) document.getElementById(id).textContent = total.toLocaleString();
      return Math.ceil(document.querySelector('main').getBoundingClientRect().height);
    });
    await shot('menu');
    if (process.env.GGT_ROWS) console.log(locale, await page.evaluate(() => [...document.querySelectorAll('main > *, main .line, #route, dl, ol')].map((n) => (n.id || n.className || n.tagName) + ':' + Math.round(n.getBoundingClientRect().height)).join(' ')));
    assert.ok(tall <= 600, `${locale}: the toolbar menu is ${tall} pixels tall`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), WIDTH, locale + ': the toolbar menu is too wide');
    // Language names must not be cut off, or two of them can look the same.
    await page.click('#targetLanguage-button');
    const cut = await page.locator('.gg-languages .gg-name').evaluateAll((names) => names.filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent));
    await page.goto(url);
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    for (const width of [320, 540, 768, 1240]) {
      await page.setViewportSize({ width, height: 840 });
      for (const tab of ['translation', 'engines', 'chat', 'usage']) {
        await page.locator(`nav button[data-page="${tab}"]`).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `${locale}: ${tab} is too wide at ${width}`);
      }
    }
    assert.deepEqual(errors, []);
    return `${locale}: menu ${tall} pixels${cut.length ? `, shortened: ${cut.join(', ')}` : ''}`;
  } finally {
    await context.close();
  }
}

(async () => {
  // A few at a time, so a busy computer stays quick enough for the waits.
  const waiting = [...locales];
  const failures = [];
  await Promise.all(Array.from({ length: Math.max(1, Math.round(4 / SLOW)) }, async () => {
    while (waiting.length) await check(waiting.shift()).then(console.log, (error) => failures.push(error));
  }));
  for (const error of failures) console.error(error.message);
  if (failures.length) process.exitCode = 1;
  else console.log(browser, 'the toolbar menu and settings fit in', locales.length, 'languages');
})();
