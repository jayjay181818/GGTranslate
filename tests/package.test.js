const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('the packed extension has every file it uses, and nothing else from the project', async () => {
  const { EXTENSION } = await import('../scripts/build-package.mjs');
  const packed = new Set(execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', ...EXTENSION], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean));
  const manifest = JSON.parse(read('manifest.json'));
  const used = new Set(['manifest.json', `_locales/${manifest.default_locale}/messages.json`, manifest.background.service_worker, manifest.action.default_popup,
    ...Object.values(manifest.icons), ...manifest.content_scripts.flatMap(({ js = [], css = [] }) => [...js, ...css])]);
  for (const page of [...packed].filter((file) => file.endsWith('.html'))) {
    used.add(page);
    for (const [, file] of read(page).matchAll(/<(?:script|link|img)\b[^>]*\b(?:src|href)="([^":]+)"/g)) used.add(file);
  }
  for (const script of [...packed].filter((file) => /^[^/]+\.js$/.test(file))) {
    for (const [, files] of read(script).matchAll(/importScripts\(([^)]*)\)/g)) {
      for (const [, file] of files.matchAll(/'([^':]+)'/g)) used.add(file);
    }
  }
  assert.ok(used.size > 25);
  assert.deepEqual([...used].filter((file) => !packed.has(file)), []);
  assert.deepEqual([...packed].filter((file) => /^(?:docs|scripts|site|tests|tools|dist|output)\//.test(file)), []);
});
