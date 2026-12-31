// What the settings page saves, and when.
// Usage: node tests/browser-settings.cjs helium|chrome
const { launch, output, root } = require('./browser-fixture.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');

async function check(name) {
  const { context, worker, url, errors } = await launch(name, process.env.GGT_EXTENSION || root);
  try {
    const saved = (area, ...keys) => worker.evaluate(([area, keys]) => chrome.storage[area].get(keys), [area, keys]);
    const order = async () => {
      const slots = await saved('sync', 'priority1', 'priority2', 'priority3', 'priority4');
      return ['priority1', 'priority2', 'priority3', 'priority4'].map((slot) => slots[slot]).filter((engine) => engine && engine !== 'none');
    };
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => errors.push(error.message));
    const ready = () => page.waitForFunction(() => !document.getElementById('options').disabled);
    const open = async () => { await page.goto(url); await ready(); };
    const status = (text) => page.waitForFunction((text) => document.getElementById('status').textContent === text, text);
    const shot = (label) => page.screenshot({ path: path.join(output, `${name}-settings-${label}.png`) });
    for (const other of context.pages()) if (other !== page) await other.close();

    // Setup asks what someone reads, starting from the languages of their browser.
    await page.addInitScript(() => Object.defineProperty(navigator, 'languages', { get: () => ['en-GB', 'en', 'de-AT', 'nb-NO', 'xx'] }));
    await open();
    await page.click('#agree');
    const read = page.locator('#read-list');
    assert.deepEqual(await read.locator('label').allTextContents(), ['German', 'Norwegian Bokmål']);
    assert.equal(await read.locator('input:checked').count(), 0);
    await shot('welcome');
    await read.getByLabel('German').check();
    await status('Settings saved');
    assert.equal((await saved('sync', 'skippedLanguages')).skippedLanguages, 'de');
    assert.ok(await page.locator('#language-list input[value="de"]').isChecked());
    await read.getByLabel('German').uncheck();
    await page.waitForFunction(() => chrome.storage.sync.get('skippedLanguages').then((s) => s.skippedLanguages === ''));
    await read.getByLabel('Norwegian Bokmål').check();
    await page.waitForFunction(() => chrome.storage.sync.get('skippedLanguages').then((s) => s.skippedLanguages === 'no'));
    await ready();
    await page.click('#read-more');
    assert.ok(await page.locator('#language-list input[value="no"]').isVisible());

    // Offline packs can go first with one click, once there is one, and never without being asked.
    await page.locator('nav [data-page="engines"]').click();
    const first = page.locator('#offline-first');
    assert.equal(await first.isVisible(), false);
    await page.evaluate(() => { document.querySelector('#config-offline').open = true; });
    assert.equal(await first.isVisible(), false);
    const before = await page.evaluate(() => order.join());
    await worker.evaluate(() => chrome.storage.local.set({ offlinePacks: ['es'] }));
    await first.waitFor();
    assert.equal(await first.textContent(), 'Use Offline packs first');
    await first.scrollIntoViewIfNeeded();
    await shot('offline-first');
    assert.equal(await page.evaluate(() => order.join()), before);
    await first.click();
    await status('Settings saved');
    assert.equal(await first.isVisible(), false);
    assert.equal((await order())[0], 'offline');
    assert.deepEqual((await order()).slice(1), before.split(',').filter((engine) => engine !== 'offline').slice(0, 3));

    // Other changes still wait for Save, and so does this one then.
    await page.evaluate(() => { order = ['gtx', 'offline']; renderOrder(); changed(); });
    await first.click();
    await status('Unsaved changes');
    assert.equal(await page.evaluate(() => order.join()), 'offline,gtx');
    assert.ok(await page.isEnabled('#save'));
    // Packs only write English.
    await page.evaluate(() => { order = ['gtx', 'offline']; renderOrder(); byId('targetLanguage').value = 'fr'; changed(); });
    assert.equal(await first.isVisible(), false);
    page.once('dialog', (dialog) => dialog.accept());
    await open();

    assert.deepEqual(errors, []);
    console.log(name, 'settings page passed');
  } finally {
    await context.close();
  }
}

(async () => {
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['helium']) await check(name);
})().catch((error) => { console.error(error); process.exit(1); });
