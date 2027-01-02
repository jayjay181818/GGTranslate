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
    await page.waitForSelector('#welcome:visible');
    await page.locator('#read-list label').first().waitFor();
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

    // The browser may already use these keys for something else, so show what they really are.
    await page.locator('nav [data-page="translation"]').click();
    const shortcut = await worker.evaluate(() => chrome.commands.getAll().then((all) => all.find(({ name }) => name === 'toggle-translation')));
    assert.equal(shortcut.description, 'Turn translation on or off on Twitch');
    assert.equal(await page.textContent('#shortcut'), shortcut.shortcut || 'Not set');
    console.log(name, 'shortcut:', shortcut.shortcut || 'not set');
    await page.evaluate(() => scrollTo(0, 0));
    await shot('shortcut');
    const [keys] = await Promise.all([context.waitForEvent('page'), page.click('#change-shortcut')]);
    assert.match(keys.url(), /^(chrome|helium|edge):\/\/extensions\/shortcuts/);
    await keys.close();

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

    // Another computer changes the order and changes it back. The backup works again, so it has to show.
    const kept = await saved('sync', ...[1, 2, 3, 4, 5, 6, 7].map((n) => 'priority' + n));
    await worker.evaluate(() => Promise.all([chrome.storage.local.set({ busyEngine: 'gtx' }), chrome.storage.sync.set({ ...Object.fromEntries(ENGINE_SLOTS.map((slot) => [slot, 'none'])), priority1: 'local', priority2: 'gtx' })]));
    const backup = (value) => page.waitForFunction((value) => order.length === 2 && document.querySelector('#busyEngine').value === value, value);
    await backup('gtx');
    await worker.evaluate(() => chrome.storage.sync.set({ priority1: 'gtx', priority2: 'local' }));
    await backup('');
    await worker.evaluate(() => chrome.storage.sync.set({ priority1: 'local', priority2: 'gtx' }));
    await backup('gtx');
    assert.ok(await page.isDisabled('#save'));
    await worker.evaluate((kept) => Promise.all([chrome.storage.local.set({ busyEngine: '' }), chrome.storage.sync.set(kept)]), kept);
    await page.waitForFunction((first) => order[0] === first && document.querySelector('#busyEngine').value === '', kept.priority1);

    // Someone who writes in a Chinese channel needs both ways of writing it.
    const pairs = (source, typing) => page.evaluate(([source, typing]) => {
      byId('pack-source').value = source;
      byId('pack-typing').checked = typing;
      return packPairs().map(({ sourceLanguage, targetLanguage }) => sourceLanguage + ':' + targetLanguage);
    }, [source, typing]);
    assert.deepEqual(await pairs('zh', false), ['zh:en']);
    assert.deepEqual(await pairs('zh', true), ['zh:en', 'en:zh', 'en:zh-Hant']);
    assert.deepEqual(await pairs('ja', true), ['ja:en', 'en:ja']);

    // The browser counts the size of an item the way we do, to the byte.
    const limits = await worker.evaluate(async () => {
      const results = [];
      for (const filler of ['a', '<', 'é', '猫', '😀', '\u2028', '"', '\n', '\u0001', '&>']) {
        let text = '';
        while (syncBytes('slangDictionary6', text + filler) <= SYNC_ITEM_BYTES) text += filler;
        while (syncBytes('slangDictionary6', text + 'a') <= SYNC_ITEM_BYTES) text += 'a';
        const write = (value) => chrome.storage.sync.set({ slangDictionary6: value }).then(() => 'saved', (error) => error.message);
        results.push([filler, await write(text), /quota_?bytes_?per_?item/i.test(await write(text + 'a'))]);
      }
      await chrome.storage.sync.remove('slangDictionary6');
      return results;
    });
    for (const [filler, fits, over] of limits) assert.deepEqual([filler, fits, over], [filler, 'saved', true]);
    // A long dictionary takes several items, and is one list here and in chat.
    const long = Array.from({ length: 900 }, (_, i) => `いい試合 <${i}> = good match ${i}`).join('\n');
    await page.locator('nav [data-page="chat"]').click();
    await page.fill('#slangDictionary', long);
    await page.locator('#slangEnabled').check();
    await page.click('#save');
    await status('Settings saved');
    assert.ok((await saved('sync', 'slangDictionary4')).slangDictionary4);
    await open();
    assert.equal(await page.inputValue('#slangDictionary'), long);
    assert.ok(await page.isDisabled('#save'));
    assert.equal(await worker.evaluate(() => dictionaryEntries(settings).get('いい試合 <899>')), 'good match 899');
    await page.locator('nav [data-page="chat"]').click();
    await page.fill('#slangDictionary', long + '\n' + long.replaceAll('good', 'very good'));
    await page.click('#save');
    await page.locator('#notice').getByText('Custom translations is too long').waitFor();
    page.once('dialog', (dialog) => dialog.accept());
    await open();

    // Settings can move to another browser in a file. Nothing in it counts until it is saved there.
    await page.locator('nav [data-page="chat"]').click();
    await page.fill('#slangDictionary', 'gg = good game');
    await page.click('#save');
    await status('Settings saved');
    await worker.evaluate(() => chrome.storage.sync.set({ sourceHints: { fixture: 'ja' } }));
    await page.locator('nav [data-page="translation"]').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-file')]);
    assert.match(download.suggestedFilename(), /^GGTranslate-settings-\d{4}-\d\d-\d\d\.json$/);
    const file = require('node:fs').readFileSync(await download.path(), 'utf8');
    assert.equal(JSON.parse(file).settings.slangDictionary, 'gg = good game');
    const choose = (text) => page.setInputFiles('#settings-file', { name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    const result = (text) => page.locator('#file-result', { hasText: text }).waitFor();
    await choose(file);
    await result('This file matches the settings you have.');
    assert.ok(await page.isDisabled('#save'));
    await choose('{"app":"Something else"}');
    await result('That isn’t a GGTranslate settings file.');
    await worker.evaluate(() => chrome.storage.sync.clear());
    await page.waitForFunction(() => document.querySelector('#slangDictionary').value !== 'gg = good game');
    await choose(file);
    await result('Loaded.');
    assert.deepEqual(await saved('sync', 'skippedLanguages', 'slangDictionary'), {});
    await page.locator('#save-file').scrollIntoViewIfNeeded();
    await shot('file');
    await page.click('#save');
    await status('Settings saved');
    assert.deepEqual(await saved('sync', 'skippedLanguages', 'slangDictionary', 'sourceHints'),
      { skippedLanguages: 'no', slangDictionary: 'gg = good game', sourceHints: { fixture: 'ja' } });
    assert.equal((await order())[0], 'offline');

    // A backup that doesn't fit the order shows as off, and a new order doesn't wake it.
    await worker.evaluate(() => Promise.all([chrome.storage.local.set({ busyEngine: 'official' }), chrome.storage.sync.set({ priority1: 'official', priority2: 'gtx', priority3: 'local', priority4: 'none' })]));
    await open();
    assert.equal(await page.inputValue('#busyEngine'), '');
    assert.equal(await page.textContent('#status'), '');
    await page.evaluate(() => { order = ['local', 'gtx', 'official']; renderOrder(); changed(); });
    assert.equal(await page.inputValue('#busyEngine'), '');
    await page.click('#save');
    await status('Settings saved');
    assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('busyEngine')).busyEngine), '');

    assert.deepEqual(errors, []);
    console.log(name, 'settings page passed');
  } finally {
    await context.close();
  }
}

(async () => {
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['helium']) await check(name);
})().catch((error) => { console.error(error); process.exit(1); });
