// Exercise an unpacked extension upgrade at the same path, in a fresh profile.
// Inputs come from tagged extension files or an unpacked local build.
const { launch, output, root, SLOW } = require('./browser-fixture.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

async function upgrade(browser, previous, unpacked) {
  const directory = fs.mkdtempSync(path.join(output, 'upgrade-'));
  function write(file, data) {
    const destination = path.join(directory, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, data);
  }
  function copyExtension(source) {
    for (const file of fs.readdirSync(source).filter((name) => /\.(js|html|json|css)$/.test(name))) {
      write(file, fs.readFileSync(path.join(source, file)));
    }
    // Versions before 0.14.0 have no _locales.
    for (const folder of ['icons', 'offline', '_locales']) {
      if (fs.existsSync(path.join(source, folder))) fs.cpSync(path.join(source, folder), path.join(directory, folder), { recursive: true });
    }
  }
  let context;
  try {
    if (unpacked) copyExtension(unpacked);
    else {
      const previousFiles = execFileSync('git', ['ls-tree', '-r', '--name-only', previous], { cwd: root, encoding: 'utf8' }).split('\n');
      for (const file of previousFiles.filter((name) => /^(?:icons\/[\w.-]+\.png|_locales\/\w+\/messages\.json|[\w.-]+\.(?:js|css|json|html))$/.test(name))) {
        write(file, execFileSync('git', ['show', previous + ':' + file], { cwd: root }));
      }
    }
    const fixture = await launch(browser, directory);
    context = fixture.context;
    const { page, worker, url } = fixture;
    // Unpacked reloads require Developer mode in the *temporary* profile,
    // even when the first launch accepted a command-line installation.
    await page.goto('chrome://extensions/');
    const toggle = page.getByRole('switch', { name: 'Developer mode' });
    if (await toggle.getAttribute('aria-checked') !== 'true') await toggle.click();
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
    const version = previous.slice(1);
    // From 0.9.0 a new installation opens its settings. Let that tab finish loading, or
    // the reload below pulls the extension away from under it.
    const asked = !/^0\.[1-8]\./.test(version);
    if (asked) {
      const welcome = context.pages().find((tab) => tab.url() === url) || await context.waitForEvent('page', { timeout: 15000 * SLOW });
      await welcome.waitForURL(url);
      await welcome.waitForFunction(() => !document.getElementById('options').disabled);
      // Use the old extension's cache keys. An update must preserve complete
      // downloads and stop advertising a pack whose files were evicted.
      if (version === '0.9.1') await welcome.evaluate(async () => {
        const cache = await caches.open(PACK_CACHE);
        for (const file of [...OFFLINE_PACKS.ja, ...OFFLINE_PACKS.ko.slice(0, 2)]) {
          await cache.put(PACK_HOST + file.path, new Response('fixture'));
        }
        await chrome.storage.local.set({ offlinePacks: ['ja', 'ko'] });
      });
      if (version === '0.10.0') await welcome.evaluate(async () => {
        const cache = await caches.open(PACK_CACHE);
        for (const file of Object.values(OFFLINE_PACKS).flat()) {
          await cache.put(PACK_HOST + file.path, new Response('fixture'));
        }
        await chrome.storage.local.set({ offlinePacks: Object.keys(OFFLINE_PACKS) });
        await chrome.storage.sync.set({ sourceHints: { fixture: 'no' } });
      });
    }
    assert.equal(await worker.evaluate(() => chrome.runtime.getManifest().version), version);
    const custom = !['0.1.0', '0.2.0'].includes(version);
    await worker.evaluate(async ({ version, custom, asked }) => {
      const key = 'synthetic-fixture-key-only';
      await chrome.storage.sync.set({
        enabled: false, ignoredUsers: 'test_user', color: '#113355', gtxRpm: 7,
        ...(custom && { priority1: 'local', priority2: 'gtx', priority3: 'none' }),
        // What the settings form of that version saved without the prompt being edited.
        localPrompt: asked || ['0.7.1', '0.8.0'].includes(version) ? DEFAULT_PROMPT : 'You are a professional translator. Translate the following text to ' +
          (/^0\.([12]\.|3\.0)/.test(version) ? 'English' : '{target}') + '. Return only the translated text, no explanations.',
        ...(version === '0.1.0' && {
          googleApiKey: key, officialMonthlyLimit: 500000,
          gtxStats: { lastResetDay: new Date().toDateString(), dailyUsage: 8 }
        })
      });
      if (version !== '0.1.0') await chrome.storage.local.set({
        googleApiKey: key, ...(asked && { onlineAllowed: false }), usage: { gtxDay: new Date().toDateString(), gtxDaily: 8 },
        pausedUntil: { gtx: Date.now() + 400000 }
      });
    }, { version, custom, asked });
    const next = process.env.GGT_EXTENSION || root;
    copyExtension(next);
    const restarted = context.waitForEvent('serviceworker', { predicate: (next) => next.url() === worker.url(), timeout: 15000 * SLOW });
    await worker.evaluate(() => { chrome.runtime.reload(); }).catch((e) => {
      if (!/closed|destroyed|disconnected/i.test(e.message)) throw e;
    });
    await restarted;
    await page.goto(url);
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    const state = await page.evaluate(async () => ({
      version: chrome.runtime.getManifest().version,
      selected: [...document.querySelectorAll('#ranks .name button')].map((node) => node.textContent),
      local: await chrome.storage.local.get(['usage', 'pausedUntil', 'googleApiKey', 'onlineAllowed', 'offlinePacks']),
      backup: document.querySelector('#busyEngine').value,
      prompt: document.querySelector('#localPrompt').value,
      synced: await chrome.storage.sync.get(['googleApiKey', 'gtxStats', 'ignoredUsers', 'gtxRpm', 'officialMonthlyLimit']),
      enabled: document.querySelector('#enabled').checked,
      color: document.querySelector('#color').value,
      detector: document.querySelector('#detectLatin').checked
    }));
    assert.equal(state.version, JSON.parse(fs.readFileSync(path.join(next, 'manifest.json'), 'utf8')).version);
    assert.equal(state.enabled, false);
    assert.equal(state.backup, '');
    // Versions before 0.9.0 never asked. A later one keeps the answer it was given.
    assert.equal(state.local.onlineAllowed, !asked);
    if (version === '0.10.0') {
      assert.equal(state.local.offlinePacks.length, 33);
      assert.equal(await page.textContent('#offline-state'), '33 of 42 packs installed');
      assert.equal(await page.textContent('#offline-no'), 'Remove');
      assert.equal(await page.textContent('#offline-nn'), 'Download');
      assert.equal(await page.evaluate(async () => (await chrome.storage.sync.get('sourceHints')).sourceHints.fixture), 'no');
    }
    if (version === '0.9.1') {
      assert.deepEqual(state.local.offlinePacks, ['ja']);
      assert.equal(await page.textContent('#offline-ja'), 'Remove');
      assert.equal(await page.textContent('#offline-ko'), 'Download');
    }
    assert.match(state.prompt, /^You are a professional translator for live Twitch chat.*\{target\}.*\{game\}/);
    assert.equal(state.color, '#113355');
    // On by default since 0.5.0. Older installations keep it off.
    assert.equal(state.detector, !/^0\.[1-4]\./.test(version));
    assert.equal(state.local.googleApiKey, 'synthetic-fixture-key-only');
    assert.equal(state.local.usage.gtxDaily, 8);
    if (version === '0.1.0') assert.equal(state.synced.officialMonthlyLimit, 495000);
    else assert.ok(state.local.pausedUntil.gtx > Date.now());
    assert.equal(state.synced.googleApiKey, undefined);
    assert.equal(state.synced.gtxStats, undefined);
    assert.equal(state.synced.ignoredUsers, 'test_user');
    assert.equal(state.synced.gtxRpm, 7);
    assert.deepEqual(state.selected, custom ? ['Local LLM', 'Free Google'] : ['Free Google', 'Google Cloud', 'Local LLM']);
    assert.deepEqual(fixture.errors, []);
    console.log(browser, previous, '→', state.version, 'preserved preferences, counts, key and engine order');
  } finally {
    await context?.close();
    const resolved = fs.realpathSync(directory);
    if (path.dirname(resolved) === fs.realpathSync(output) && /^upgrade-[\w-]+$/.test(path.basename(resolved))) {
      fs.rmSync(resolved, { recursive: true, maxRetries: 3, retryDelay: 200 });
    }
  }
}

(async () => {
  for (const browser of process.argv.slice(2)) {
    const unpacked = process.env.GGT_PREVIOUS_EXTENSION;
    if (unpacked) {
      const { version } = JSON.parse(fs.readFileSync(path.join(unpacked, 'manifest.json'), 'utf8'));
      await upgrade(browser, 'v' + version, unpacked);
    }
    for (const tag of process.env.TAGS?.split(',') || ['v0.14.1', 'v0.14.0', 'v0.13.0', 'v0.12.0', 'v0.11.0', 'v0.9.1', 'v0.9.0', 'v0.8.0', 'v0.7.1', 'v0.7.0', 'v0.6.0', 'v0.5.0', 'v0.4.0', 'v0.3.1', 'v0.3.0', 'v0.2.1', 'v0.2.0', 'v0.1.0']) await upgrade(browser, tag);
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
