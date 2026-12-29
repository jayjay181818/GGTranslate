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
    document: { getElementById: (id) => fields[id] },
    chrome: {
      storage: { sync: area('sync', sync), local: area('local', local) },
      runtime: { sendMessage: async ({ type }) => type === 'settings_ready' && ready }
    },
    URL
  });
  for (const file of ['text.js', 'languages.js', 'shared.js', 'form.js']) vm.runInContext(read(file), context);
  const order = Array.from(await context.loadForm());
  return { fields, sync, local, writes, order, save: async () => context.storeForm(context.readForm(order)) };
}

test('the form never answers the question about online translation', async () => {
  for (const onlineAllowed of [undefined, false, true]) {
    const { sync, local, save, writes } = await openSettings({ local: { ...(onlineAllowed !== undefined && { onlineAllowed }) } });
    await save();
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
  assert.deepEqual(order, ['gtx', 'official', 'local']);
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
  assert.deepEqual((await openSettings({ sync, local })).order, order);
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
    await assert.rejects(save(), failWrite === 'local' ? /Preferences saved, but/ : /too long/);
    assert.equal(sync.enabled, failWrite === 'local' ? false : undefined);
  }
});

test('enabling Local only applies first, disabling it applies last, failures leave it on', async () => {
  const first = await openSettings({ failWrite: 'sync' });
  first.fields.offlineOnly.checked = true;
  await assert.rejects(first.save(), /Local only is on/);
  assert.equal(first.local.offlineOnly, true);
  assert.equal(first.writes[0][0], 'local');
  const second = await openSettings({ local: first.local, failWrite: 'local' });
  second.fields.offlineOnly.checked = false;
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
