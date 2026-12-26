const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SITE = 'https://jayjay181818.github.io/GGTranslate/';
let build;
let out;
let pages;

before(async () => {
  build = await import('../scripts/build-site.mjs');
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'ggtranslate-site-'));
  build.buildSite(out);
  pages = fs.readdirSync(out, { recursive: true }).map((name) => name.replaceAll('\\', '/')).filter((name) => name.endsWith('.html'))
    .map((name) => ({ name, html: fs.readFileSync(path.join(out, name), 'utf8') }));
});
after(() => fs.rmSync(out, { recursive: true, force: true }));

const attributes = (html, name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map((match) => match[1]);

// Resolves an address on a page to a file in the built site and a section in it.
function find(page, href) {
  const url = new URL(href, SITE + page);
  assert.ok(url.href.startsWith(SITE), `${page} links outside the site with ${href}`);
  let file = url.pathname.slice(new URL(SITE).pathname.length);
  if (!file || file.endsWith('/')) file += 'index.html';
  return { file, id: decodeURIComponent(url.hash.slice(1)) };
}

test('every link and file on the website exists', () => {
  assert.ok(pages.length > 10);
  for (const { name, html } of pages) {
    for (const href of [...attributes(html, 'href'), ...attributes(html, 'src')]) {
      if (/^https?:/.test(href) && !href.startsWith(SITE)) continue;
      const { file, id } = find(name, href);
      assert.ok(fs.existsSync(path.join(out, file)), `${name} links to a missing file: ${href}`);
      if (id) assert.ok(attributes(pages.find((page) => page.name === file).html, 'id').includes(id), `${name} links to a missing section: ${href}`);
    }
  }
  for (const { href } of JSON.parse(fs.readFileSync(path.join(out, 'guide/search.json'), 'utf8'))) {
    assert.ok(fs.existsSync(path.join(out, find('guide/index.html', href).file)), `Search leads to a missing page: ${href}`);
  }
});

test('the website loads nothing from anywhere else', () => {
  for (const { name, html } of pages) {
    const loaded = [...html.matchAll(/<(?:script|img|iframe|link(?! rel="canonical"))\b[^>]*?\s(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
    assert.ok(loaded.length);
    for (const src of loaded) assert.doesNotMatch(src, /^(?:[a-z]+:|\/\/)/i, name);
  }
  for (const file of ['style.css', 'guide/guide.css', 'guide/guide.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(out, file), 'utf8'), /https?:\/\/|@import/, file);
  }
});

test('home page pictures keep their shape', () => {
  const html = pages.find((page) => page.name === 'index.html').html;
  const shown = [...html.matchAll(/src="([\w-]+\.webp)" width="(\d+)" height="(\d+)"/g)];
  assert.equal(shown.length, 2);
  for (const [, file, width, height] of shown) {
    const size = build.webpSize(fs.readFileSync(path.join(out, file)));
    assert.deepEqual([size.width, size.height].map((n) => Math.round(n / 2)), [Number(width), Number(height)], file);
  }
});
