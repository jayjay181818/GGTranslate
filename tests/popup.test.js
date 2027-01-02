const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read } = require('./helpers');

async function openSettings({ sync = {}, local = {}, ready = true, failWrite } = {}) {
  const fields = {};
  const writes = [];
  for (const [, id] of read('popup.html').matchAll(/\bid="([^"]+)"/g)) {
    assert.ok(!fields[id], `Duplicate ID ${id}`);
    fields[id] = {
      validity: {}, hidden: true,
      get value() { return this.raw ?? ''; },
      set value(value) { this.raw = String(value); }
    };
  }
  function area(name, saved) {
    return {
      async get(keys) {
        return Object.fromEntries(keys.filter((k) => k in saved).map((k) => [k, saved[k]]));
      },
      async set(items) {
        writes.push([name, items]);
        if (name === failWrite) throw new Error('QUOTA_BYTES_PER_ITEM');
        Object.assign(saved, items);
      }
    };
  }
  const context = vm.createContext({
    TextEncoder,
    document: { getElementById: (id) => fields[id] },
    chrome: {
      storage: { sync: area('sync', sync), local: area('local', local) },
      runtime: { sendMessage: async ({ type }) => type === 'settings_ready' && ready }
    },
    URL
  });
  for (const file of ['text.js', 'languages.js', 'shared.js', 'form.js']) vm.runInContext(read(file), context);
  await context.loadForm();
  return {
    fields, sync, local, writes, order: vm.runInContext('order', context), refresh: async () => Array.from(await context.refreshForm()),
    savedOrder: () => vm.runInContext('savedOrder', context),
    file: (version) => context.settingsFile(version),
    load: (text) => { context.showFile(context.readSettingsFile(text)); return Array.from(context.editedFields()); },
    save: async () => {
      const form = context.readForm();
      await context.checkElsewhere(form.edited);
      await context.storeForm(form);
    }
  };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the form never answers the question about online translation', async () => {
  for (const onlineAllowed of [undefined, false, true]) {
    const { fields, sync, local, save, writes } = await openSettings({ local: { ...(onlineAllowed !== undefined && { onlineAllowed }) } });
    fields.enabled.checked = false;
    fields.relayEnabled.checked = true;
    await save();
    assert.ok(writes.length);
    assert.equal(local.onlineAllowed, onlineAllowed);
    assert.equal(sync.onlineAllowed, undefined);
    assert.ok(writes.every(([, items]) => !('onlineAllowed' in items)));
  }
});

test('busy routing stays on this device and clears if the primary engine changes', async () => {
  const { fields, sync, local, save, order } = await openSettings();
  fields.busyEngine.value = 'official';
  await save();
  assert.equal(local.busyEngine, 'official');
  assert.equal(sync.busyEngine, undefined);
  order.reverse();
  await save();
  assert.equal(local.busyEngine, '');
});

test('a stored backup that shows as off stays off when the order changes', async () => {
  // It was chosen here, then another computer synced an order it doesn't fit.
  const { local, save, order, fields } = await openSettings({ sync: { priority1: 'official', priority2: 'gtx', priority3: 'local' }, local: { busyEngine: 'official' } });
  // The page can't offer it, so its menu says Off.
  fields.busyEngine.value = '';
  order.splice(0, 3, 'local', 'gtx', 'official');
  await save();
  assert.equal(local.busyEngine, '');
});

test('a standalone settings page stays locked if migration or account storage failed', async () => {
  await assert.rejects(openSettings({ ready: false }), /Storage unavailable/);
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.options_page, 'popup.html');
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.match(read('popup.html'), /id="options" disabled/);
  assert.equal(manifest.host_permissions.some((p) => p.includes('microsoft') || p.includes('deepl')), false);
});

test('the same fallback as the worker can be removed permanently, with keys kept off sync', async () => {
  const { order, fields, sync, local, save } = await openSettings({ local: { legacyLocalFallback: true } });
  assert.deepEqual(plain(order), ['gtx', 'official', 'local']);
  order.pop();
  fields.officialMonthlyLimit.value = 0;
  fields.apiKey.value = 'test-only-placeholder-0000';
  fields.azureApiKey.value = 'test-only-placeholder-1234';
  await save();
  assert.equal(sync.priority3, 'none');
  assert.equal(sync.officialMonthlyLimit, 0);
  assert.equal(local.legacyLocalFallback, false);
  assert.equal(local.googleApiKey, fields.apiKey.value);
  assert.equal(local.azureApiKey, fields.azureApiKey.value);
  assert.equal(sync.googleApiKey, undefined);
  assert.equal(sync.azureApiKey, undefined);
  assert.equal(sync.offlineOnly, undefined);
  assert.deepEqual(plain((await openSettings({ sync, local })).order), plain(order));
});

test('an invalid legacy address does not prevent turning off translation', async () => {
  const { fields, sync, save } = await openSettings({ sync: { localUrl: 'http://192.0.2.1:1234/' } });
  assert.equal(fields['local-url-warning'].hidden, false);
  assert.equal(fields.localUrl.value, '');
  fields.enabled.checked = false;
  await save();
  assert.equal(sync.enabled, false);
  assert.equal(sync.localUrl, '');
  fields.localUrl.value = 'https://example.org';
  await assert.rejects(save(), /localhost/);
  assert.equal(sync.localUrl, '');
});

test('a server on your own network is completed, saved and shown again', async () => {
  const { fields, sync, local, save } = await openSettings();
  fields.localUrl.value = 'http://100.101.102.103:1234/v1';
  await save();
  assert.equal(sync.localUrl, 'http://100.101.102.103:1234/v1/chat/completions');
  const reopened = await openSettings({ sync, local });
  assert.equal(reopened.fields.localUrl.value, sync.localUrl);
  assert.equal(reopened.fields['local-url-warning'].hidden, true);
});

test('a failed save distinguishes a rejected form from a failed local write', async () => {
  for (const failWrite of ['local', 'sync']) {
    const { fields, sync, save } = await openSettings({ failWrite });
    fields.enabled.checked = false;
    fields.relayEnabled.checked = true;
    await assert.rejects(save(), failWrite === 'local' ? /Preferences saved, but/ : /too long/);
    assert.equal(sync.enabled, failWrite === 'local' ? false : undefined);
  }
});

test('enabling Local only applies first, disabling it applies last, failures leave it on', async () => {
  const first = await openSettings({ failWrite: 'sync' });
  first.fields.offlineOnly.checked = true;
  first.fields.enabled.checked = false;
  await assert.rejects(first.save(), /Local only is on/);
  assert.equal(first.local.offlineOnly, true);
  assert.equal(first.writes[0][0], 'local');
  const second = await openSettings({ local: first.local, failWrite: 'local' });
  second.fields.offlineOnly.checked = false;
  second.fields.enabled.checked = false;
  await assert.rejects(second.save());
  assert.equal(second.local.offlineOnly, true);
  assert.equal(second.writes[0][0], 'sync');
});

test('limits, channel names and active dictionary entries are validated before writing', async () => {
  for (const [id, value, pattern] of [
    ['azureDailyLimit', '-1', /whole number/], ['deeplTotalLimit', '5.4', /whole number/],
    ['gtxRpm', '121', /1 to 120/], ['channels', 'space name', /channel logins/],
    ['slangDictionary', 'invalid', /phrase/], ['azureRegion', 'invalid region', /region/]
  ]) {
    const { fields, writes, save } = await openSettings();
    fields.slangEnabled.checked = true;
    fields[id].value = value;
    await assert.rejects(save(), pattern);
    assert.equal(writes.length, 0);
  }
});

test('saving writes only what was changed here, so an old tab cannot turn Local only off', async () => {
  const sync = { ignoredUsers: 'nightbot' }, local = { onlineAllowed: true };
  const tab = await openSettings({ sync, local });
  // Changed in another tab or on another computer while this one was open.
  Object.assign(local, { offlineOnly: true, googleApiKey: 'test-only-placeholder-0000' });
  Object.assign(sync, { ignoredUsers: 'nightbot, streamelements', priority1: 'local', gtxHourlyLimit: 20 });
  tab.fields.showEngine.checked = true;
  await tab.save();
  assert.deepEqual(plain(tab.writes), [['sync', { showEngine: true }]]);
  assert.equal(local.offlineOnly, true);
  assert.equal(local.googleApiKey, 'test-only-placeholder-0000');
  assert.equal(sync.ignoredUsers, 'nightbot, streamelements');
  // Nothing left to save.
  await tab.save();
  assert.equal(tab.writes.length, 1);
});

test('an open page shows changes from elsewhere, and keeps what is being edited', async () => {
  const sync = { channels: 'one' }, local = {};
  const tab = await openSettings({ sync, local });
  tab.fields.channels.value = 'one, two';
  tab.fields.color.value = '#112233';
  Object.assign(sync, { channelMode: 'include', targetLanguage: 'de', color: '#445566' });
  Object.assign(local, { offlineOnly: true, onlineAllowed: false });
  assert.deepEqual((await tab.refresh()).sort(), ['offlineOnly', 'onlineAllowed', 'targetLanguage']);
  assert.equal(tab.fields.offlineOnly.checked, true);
  assert.equal(tab.fields.targetLanguage.value, 'de');
  assert.equal(tab.fields.channels.value, 'one, two');
  assert.equal(tab.fields.color.value, '#112233');
  // The two halves of a channel rule belong together, so neither version is lost.
  await assert.rejects(tab.save(), /Channel rules changed elsewhere/);
  assert.equal(tab.writes.length, 0);
  tab.fields.channels.value = 'one';
  await tab.save();
  assert.deepEqual(plain(tab.writes), [['sync', { color: '#112233' }]]);
});

test('the engines in use are known while another order is being edited', async () => {
  const { sync, order, refresh, savedOrder } = await openSettings({ sync: { priority1: 'gtx', priority2: 'none' } });
  order.push('local');
  Object.assign(sync, { priority1: 'deepl' });
  assert.deepEqual(await refresh(), ['savedOrder']);
  assert.equal(savedOrder(), 'deepl');
  assert.deepEqual(Array.from(order), ['gtx', 'local']);
});

test('a long dictionary is spread over several items, and is one list on the page', async () => {
  const long = Array.from({ length: 900 }, (_, i) => `こんにちは ${i} = hello <3 ${i}`).join('\n');
  const { fields, sync, writes, save } = await openSettings({ sync: { slangEnabled: true } });
  fields.slangDictionary.value = long;
  await save();
  assert.equal(writes.length, 1);
  const parts = ['', 2, 3, 4, 5, 6].map((n) => sync['slangDictionary' + n]);
  assert.equal(parts.filter(Boolean).join('\n'), long);
  assert.ok(parts.filter(Boolean).length > 3);
  // Chrome counts each < as six bytes.
  parts.forEach((part, i) => assert.ok(Buffer.byteLength(JSON.stringify(part).replaceAll('<', '\\u003C')) + 15 + (i > 0) <= 8192));
  const again = await openSettings({ sync });
  assert.equal(again.fields.slangDictionary.value, long);
  assert.deepEqual(await again.refresh(), []);
  again.fields.slangDictionary.value = 'gg = good game';
  await again.save();
  assert.deepEqual(['', 2, 3, 4, 5, 6].map((n) => again.sync['slangDictionary' + n]), ['gg = good game', '', '', '', '', '']);
});

test('a settings file carries everything but keys and what belongs to one device', async () => {
  const sync = { targetLanguage: 'de', skippedLanguages: 'fr,no', priority1: 'local', priority2: 'gtx', color: '#00ff00', gtxRpm: 30, detectLatin: false,
    channels: 'one, two', slangEnabled: true, slangTarget: 'de', slangDictionary: 'gg = gut', slangDictionary2: 'wp = stark', localUrl: 'http://192.168.1.20:1234/v1/chat/completions',
    localModel: 'my-model', sourceHints: { zoe: 'ja', adam: 'pl', 'Not a login': 'fr', eve: 'xx' } };
  const from = await openSettings({ sync, local: { googleApiKey: 'SECRET-google-key-0123456789', azureApiKey: 'SECRET-azure-key-0123456789', offlineOnly: true, onlineAllowed: true, relayEnabled: true, busyEngine: 'gtx' } });
  const text = await from.file('0.15.0');
  for (const word of ['SECRET', 'offlineOnly', 'onlineAllowed', 'relayEnabled', 'busyEngine', 'ApiKey']) assert.equal(text.includes(word), false, word);
  const file = JSON.parse(text);
  assert.equal(file.app, 'GGTranslate');
  assert.deepEqual(file.settings.engines, ['local', 'gtx']);
  assert.equal(file.settings.slangDictionary, 'gg = gut\nwp = stark');
  assert.deepEqual(file.settings.sourceHints, { adam: 'pl', zoe: 'ja' });

  const to = await openSettings({ sync: { priority3: 'azure' }, local: { googleApiKey: 'x'.repeat(39), offlineOnly: true } });
  assert.ok(to.load(text).includes('order'));
  assert.equal(to.writes.length, 0);
  await to.save();
  for (const key of ['targetLanguage', 'skippedLanguages', 'color', 'gtxRpm', 'detectLatin', 'channels', 'slangEnabled', 'slangTarget', 'localUrl', 'localModel']) assert.deepEqual(to.sync[key], sync[key], key);
  assert.equal(to.sync.slangDictionary, 'gg = gut\nwp = stark');
  assert.deepEqual(plain(to.sync.sourceHints), { adam: 'pl', zoe: 'ja' });
  assert.deepEqual([1, 2, 3, 4].map((n) => to.sync['priority' + n]), ['local', 'gtx', 'none', 'none']);
  assert.equal(to.local.googleApiKey, 'x'.repeat(39));
  assert.equal(to.local.offlineOnly, true);
  assert.equal('onlineAllowed' in to.local, false);
  // The same file again has nothing left to change.
  assert.deepEqual(to.load(text), []);
});

test('a settings file from elsewhere can only set what this version understands', async () => {
  const page = await openSettings();
  for (const text of ['', 'hello', '[]', 'null', '{"settings":{}}', '{"app":"GGTranslate"}', '{"app":"Other","settings":{"color":"#000000"}}']) {
    assert.throws(() => page.load(text), /isn’t a GGTranslate settings file/, text);
  }
  const load = (settings) => page.load(JSON.stringify({ app: 'GGTranslate', version: '9.0', settings }));
  assert.deepEqual(load({
    color: 'url(x)', gtxRpm: 0, gtxHourlyLimit: -1, gtxDailyLimit: 1.5, enabled: 'yes', targetLanguage: 'tlh', layout: 'above', localUrl: 'http://example.com/v1',
    channelMode: 'none', googleApiKey: 'x'.repeat(39), offlineOnly: true, onlineAllowed: true, relayEnabled: true, priority1: 'deepl', slangDictionary2: 'a = b', future: 1, constructor: 'x'
  }), []);
  assert.deepEqual(load({ skippedLanguages: 'de, klingon', engines: ['gtx', 'warp', 'gtx', {}, 'azure'], sourceHints: ['ja'] }).sort(), ['order', 'skippedLanguages']);
  assert.equal(page.fields.skippedLanguages.value, 'de');
  assert.equal(page.fields.apiKey.value, '');
  await page.save();
  assert.equal(page.sync.priority2, 'azure');
  assert.equal('sourceHints' in page.sync, false);
  // The page keeps this one as text, but a file has to spell it out.
  for (const sourceHints of ['not json', '"text"', '[1,2]', 5]) assert.deepEqual(load({ sourceHints }), []);
  assert.deepEqual(load({ sourceHints: { someone: 'ja', 'not a channel': 'ja', other: 'tlh' } }), ['sourceHints']);
  await page.save();
  assert.deepEqual(plain(page.sync.sourceHints), { someone: 'ja' });
});

test('a settings file with the wrong kind of value in a list sets nothing', async () => {
  const page = await openSettings();
  const load = (settings) => page.load(JSON.stringify({ app: 'GGTranslate', version: '9.0', settings }));
  assert.deepEqual(load({ sourceHints: { someone: ['ja'] }, engines: ['gtx', ['gtx'], 'official', ['azure']] }), []);
});

test('a settings file leaves out a key in the address of a Local LLM', async () => {
  const address = 'http://localhost:1234/v1/chat/completions';
  for (const [localUrl, kept] of [[address + '?api_key=SECRET#SECRET', address], ['http://me:SECRET@localhost:1234/v1', ''], ['https://example.com/?key=SECRET', ''], ['', '']]) {
    const text = await (await openSettings({ sync: { localUrl } })).file('0.15.0');
    assert.equal(text.includes('SECRET'), false, localUrl);
    assert.equal(JSON.parse(text).settings.localUrl, kept);
  }
});

test('after a failed save, the same form can be saved again', async () => {
  const page = await openSettings({ sync: { priority1: 'local', priority2: 'gtx' }, local: { busyEngine: 'gtx' }, failWrite: 'sync' });
  page.order.reverse();
  await assert.rejects(page.save(), /Not saved/);
  assert.equal(page.local.busyEngine, '');
  // Trying again fails for the same reason, and not because of what this page did itself.
  await assert.rejects(page.save(), /Not saved/);
});

test('Traditional Chinese is saved as Chinese with its script, and shown again', async () => {
  const page = await openSettings();
  for (const id of ['targetLanguage', 'slangTarget', 'composeLanguage']) page.fields[id].value = 'zh-Hant';
  await page.save();
  assert.deepEqual(page.sync, { targetLanguage: 'zh', targetScript: 'Hant', slangTarget: 'zh', slangScript: 'Hant', composeLanguage: 'zh', composeScript: 'Hant' });
  assert.equal((await openSettings({ sync: page.sync })).fields.targetLanguage.value, 'zh-Hant');
  assert.equal(JSON.parse(await page.file('0.15.0')).settings.targetLanguage, 'zh-Hant');
});

test('a list that is too long is named before anything is saved', async () => {
  const { fields, writes, save } = await openSettings();
  fields.enabled.checked = false;
  fields.slangDictionary.value = '配信 = stream\n'.repeat(3000);
  await assert.rejects(save(), /Custom translations is too long/);
  assert.equal(writes.length, 0);
  // One saved by another version must not stop other changes from being saved.
  const old = await openSettings({ sync: { slangDictionary: '配信 = stream\n'.repeat(600) } });
  old.fields.enabled.checked = false;
  await old.save();
  assert.equal(old.sync.enabled, false);
});
