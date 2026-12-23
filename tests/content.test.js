const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadContent, read, root } = require('./helpers');

test('only messages with foreign letters are translated', () => {
  const run = loadContent();
  const check = (text) => run(`shouldTranslate(${JSON.stringify(text)})`);
  for (const text of ['안녕하세요', 'привет', 'こんにちは', 'très élégant', 'مرحبا', 'สวัสดี', 'hello 안녕']) {
    assert.equal(check(text), true, text);
  }
  for (const text of ['gg', 'gg 😀', 'nice play \u{E0000}', 'don’t “worry”', 'LUL ❤️', 'hola amigos', '']) {
    assert.equal(check(text), false, text);
  }
});

test('the ignore list accepts spaces, capitals and @', () => {
  const run = loadContent();
  assert.equal(run("[...parseIgnoredUsers(' Nightbot, @StreamElements ,,')].join()"), 'nightbot,streamelements');
});

test('the manifest version matches the changelog, and its files exist', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)[1], manifest.version);
  const files = [manifest.background.service_worker, ...manifest.content_scripts[0].js, ...manifest.content_scripts[0].css, ...Object.values(manifest.icons)];
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file);
});
