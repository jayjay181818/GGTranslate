const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read } = require('./helpers');

// Use the real form IDs and scripts with isolated storage. No key or browser required.
async function openSettings({ sync = {}, local = {}, ready = true, failWrite } = {}) {
  const fields = {};
  const events = {};
  const messages = [];
  for (const [, id] of read('popup.html').matchAll(/\bid="([^"]+)"/g)) {
    fields[id] = {
      style: {}, validity: {}, hidden: true, disabled: id === 'save',
      get value() { return this.raw ?? ''; },
      set value(value) { this.raw = String(value); },
      addEventListener(type, fn) { this[type] = fn; }
    };
  }
  function area(name, saved) {
    return {
      async get(keys) {
        if (typeof keys === 'string') keys = [keys];
        const names = Array.isArray(keys) ? keys : Object.keys(keys);
        const defaults = Array.isArray(keys) ? {} : keys;
        return { ...defaults, ...Object.fromEntries(names.filter((k) => k in saved).map((k) => [k, saved[k]])) };
      },
      async set(items) {
        if (name === failWrite) throw new Error('QUOTA_BYTES_PER_ITEM');
        Object.assign(saved, items);
      }
    };
  }
  const context = vm.createContext({
    document: {
      getElementById: (id) => fields[id],
      addEventListener(event, fn) { events[event] = fn; }
    },
    chrome: {
      storage: { sync: area('sync', sync), local: area('local', local), onChanged: { addListener() {} } },
      runtime: { sendMessage: async ({ type }) => type === 'settings_ready' && ready }
    },
    window: { parent: { postMessage: (message) => messages.push(message.type) } },
    URL, clearTimeout() {}, setTimeout() {}, console: { error() {} }
  });
  vm.runInContext(read('shared.js'), context);
  await vm.runInContext(read('popup.js'), context);
  return { fields, events, messages, sync, local };
}

test('settings stay locked if migration or account storage failed', async () => {
  const { fields } = await openSettings({ ready: false });
  assert.equal(fields.save.disabled, true);
  assert.match(fields.status.textContent, /Could not load settings/);
});

test('popup uses the same fallback as the worker and can opt out permanently', async () => {
  const { fields, sync, local } = await openSettings({ local: { legacyLocalFallback: true } });
  assert.equal(fields.priority3.value, 'local');
  assert.equal(fields.save.disabled, false);
  fields.priority3.value = 'none';
  fields.officialMonthlyLimit.value = 0;
  fields.apiKey.value = 'test-only-placeholder-0000';
  await fields.save.click();
  assert.equal(sync.priority3, 'none');
  assert.equal(sync.officialMonthlyLimit, 0);
  assert.equal(local.legacyLocalFallback, false);
  assert.equal(local.googleApiKey, fields.apiKey.value);
  assert.equal(sync.googleApiKey, undefined);
  assert.equal(fields.status.textContent, 'Settings saved.');
  assert.equal((await openSettings({ sync, local })).fields.priority3.value, 'none');
});

test('an invalid legacy address does not prevent turning off translation', async () => {
  const { fields, sync } = await openSettings({ sync: { localUrl: 'http://192.0.2.1:1234/' } });
  assert.equal(fields['local-url-warning'].hidden, false);
  assert.equal(fields.localUrl.value, '');
  fields.enabled.checked = false;
  await fields.save.click();
  assert.equal(sync.enabled, false);
  assert.equal(sync.localUrl, '');
  assert.equal(fields['local-url-warning'].hidden, true);
  fields.localUrl.value = 'https://example.org';
  await fields.save.click();
  assert.match(fields.status.textContent, /localhost/);
  assert.equal(sync.localUrl, '');
});

test('a failed save distinguishes a rejected form from a failed local write', async () => {
  for (const failWrite of ['local', 'sync']) {
    const { fields, sync } = await openSettings({ failWrite });
    fields.enabled.checked = false;
    await fields.save.click();
    assert.equal(fields.save.disabled, false);
    assert.equal(sync.enabled, failWrite === 'local' ? false : undefined);
    assert.match(fields.status.textContent, failWrite === 'local' ? /Preferences saved, but/ : /too long/);
  }
});

test('Escape and the close button ask the parent to close the settings overlay', async () => {
  const { events, fields, messages } = await openSettings();
  events.keydown({ key: 'Enter' });
  events.keydown({ key: 'Escape' });
  fields.closeBtn.click();
  assert.deepEqual(messages, ['close_translator_settings', 'close_translator_settings']);
});
