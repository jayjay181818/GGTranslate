const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createHelper } = require('../tools/deepl-helper.cjs');

const extensionId = 'a'.repeat(32);
const apiKey = 'test-placeholder-only';
const headers = { Origin: 'chrome-extension://' + extensionId, 'Content-Type': 'application/json' };
const body = JSON.stringify({ text: ['hello'], target_lang: 'FR', extra: 'ignored' });

test('DeepL helper requires a specific extension and its own paid key', () => {
  assert.throws(() => createHelper({ apiKey }), /extension ID/);
  for (const key of ['', undefined, apiKey + ':fx']) {
    assert.throws(() => createHelper({ extensionId, apiKey: key }), /paid/);
  }
});

test('the forwarding helper accepts only the configured browser origin, request shape and size', async (t) => {
  let attempts = 0;
  const server = createHelper({
    extensionId, apiKey,
    request: async (url, options) => {
      attempts++;
      assert.equal(url, 'https://api.deepl.com/v2/translate');
      assert.equal(options.headers.Authorization, 'DeepL-Auth-Key ' + apiKey);
      assert.equal(options.redirect, 'error');
      assert.deepEqual(JSON.parse(options.body), { text: ['hello'], target_lang: 'FR', ...(attempts > 1 && { source_lang: 'EN' }) });
      return { ok: true, json: async () => ({ translations: [{ text: 'bonjour', detected_source_language: 'EN', ignored: true }] }) };
    }
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/translate';
  const post = (options) => fetch(endpoint, { method: 'POST', headers, body, ...options });
  assert.equal((await post({ headers: { ...headers, Origin: 'https://www.twitch.tv' } })).status, 403);
  assert.equal((await post({ body: 'bad JSON' })).status, 400);
  assert.equal((await post({ body: JSON.stringify({ text: ['x'.repeat(5001)], target_lang: 'EN' }) })).status, 400);
  assert.equal((await post({ method: 'OPTIONS', body: undefined })).status, 204);
  assert.equal(attempts, 0);
  const response = await post();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { translations: [{ text: 'bonjour', detected_source_language: 'EN' }] });
  assert.equal(attempts, 1);
  assert.equal((await post({ body: JSON.stringify({ text: ['hello'], target_lang: 'FR', source_lang: 'en; x' }) })).status, 400);
  assert.equal((await post({ body: JSON.stringify({ text: ['hello'], target_lang: 'FR', source_lang: 'EN' }) })).status, 200);
  assert.equal(attempts, 2);
});
