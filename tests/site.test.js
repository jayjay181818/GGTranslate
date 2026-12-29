const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const SITE = 'https://jayjay181818.github.io/GGTranslate/';
const OWNERSHIP = 'googled684daa5b49473e6.html';
const OTHERS = ['de', 'es', 'fr', 'ja', 'ko', 'pt-br'];
let build;
let out;
let pages;

before(async () => {
  build = await import('../scripts/build-site.mjs');
  out = fs.mkdtempSync(path.join(os.tmpdir(), 'ggtranslate-site-'));
  build.buildSite(out);
  pages = fs.readdirSync(out, { recursive: true }).map((name) => name.replaceAll('\\', '/')).filter((name) => name.endsWith('.html') && name !== OWNERSHIP)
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
    const loaded = [...html.matchAll(/<(?:script|img|iframe|link(?! rel="(?:canonical|alternate)"))\b[^>]*?\s(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
    assert.ok(loaded.length);
    for (const src of loaded) assert.doesNotMatch(src, /^(?:[a-z]+:|\/\/)/i, name);
  }
  // Matter.js names its own website in a comment.
  const files = fs.readdirSync(out, { recursive: true }).filter((name) => /\.(?:css|js)$/.test(name) && !name.endsWith('matter.min.js'));
  assert.ok(files.length > 9);
  for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(out, file), 'utf8').replace('http://www.w3.org/2000/svg', ''), /https?:\/\/|@import/, file);
  const home = path.join(out, 'home');
  const fonts = [...fs.readFileSync(path.join(home, 'home.css'), 'utf8').matchAll(/url\(([^)]+)\)/g)].map((match) => match[1]);
  assert.deepEqual(fonts.map((file) => file.replace('fonts/', '')).sort(), fs.readdirSync(path.join(home, 'fonts')).sort());
});

const text = (html, pattern) => pattern.exec(html)?.[1];
const homePage = () => pages.find((page) => page.name === 'index.html').html;
const extensionFile = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8').replace(/\r\n/g, '\n');

test('the home page lists every language the extension knows, and says each thing the same way', () => {
  const html = homePage();
  const languages = vm.runInNewContext(`${extensionFile('languages.js')}; ({ ...LANGUAGES })`);
  const people = [...html.matchAll(/<li data-name="([^"]+)"><b>([^<]+)<\/b> <bdi lang="(\w+)">([^<]+)<\/bdi> <i>([^<]+)<\/i><\/li>/g)]
    .map(([, name, language, code, said, meaning]) => ({ name, language, code, said, meaning }));
  assert.deepEqual(people.map(({ code, language }) => [code, language]).sort(), Object.entries(languages).sort());
  assert.equal(new Set(people.map(({ name }) => name)).size, people.length);
  assert.deepEqual(people.map(({ language }) => language), people.map(({ language }) => language).sort((a, b) => a.localeCompare(b, 'en')));
  assert.equal(Number(text(html, /<h2>(\d+) languages/)), people.length);
  assert.equal(Number(text(html, /turn (\d+) languages into English/)), people.length - 1);

  const chat = text(html, /<ul class="lines" id="lines">([^]+?)<\/ul>/);
  const lines = [...chat.matchAll(/<li><b>([^<]+)<\/b>: <bdi lang="(\w+)">([^<]+)<\/bdi>(?: <span class="tr"><em>([^<]+)<\/em><\/span>)?<\/li>/g)];
  assert.equal(text(html, /id="met">([^<]+)</), `${lines.length} of ${people.length} languages`);
  for (const [, name, code, said, meaning] of lines) {
    const person = people.find((one) => one.code === code);
    assert.deepEqual([name, said, meaning], [person.name, person.said, code === 'en' ? undefined : person.meaning]);
  }
});

test('the code on the home page is the extension’s own', () => {
  const shown = text(homePage(), /<pre><code>([^]+?)<\/code><\/pre>/).replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"');
  assert.match(shown, /onlineAllowed !== true/);
  assert.ok(extensionFile('limits.js').includes(shown.trimEnd().replace(/^/gm, '  ')), shown);
});

test('the home page can only run and load files from this website', () => {
  const html = homePage();
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'"/);
  // The rule above would block these without saying so.
  assert.doesNotMatch(html, /\s(?:style|on\w+)="|<style|<script>/);
  assert.equal(fs.readFileSync(path.join(out, 'home/flags.js'), 'utf8').replace(/\r\n/g, '\n'), extensionFile('flags.js'));
});

test('each page has its own search title, description and link preview', () => {
  const seen = new Set();
  for (const { name, html } of pages) {
    const title = text(html, /<title>([^<]+)<\/title>/);
    const description = text(html, /<meta name="description" content="([^"]+)">/);
    for (const words of [title, description]) {
      assert.ok(words && !seen.has(words), `${name} repeats or lacks “${words}”`);
      seen.add(words);
    }
    assert.ok(title.length <= 65, `${name}: “${title}” is too long for a search result`);
    // Japanese and Korean say as much in fewer characters.
    const [least, most] = /^(?:ja|ko)\//.test(name) ? [50, 130] : [100, 160];
    if (name !== 'privacy.html') assert.ok(description.length >= least && description.length <= most, `${name}: the description has ${description.length} characters`);
    assert.equal(text(html, /<meta property="og:title" content="([^"]+)">/), title, name);
    assert.equal(text(html, /<meta property="og:url" content="([^"]+)">/), text(html, /<link rel="canonical" href="([^"]+)">/), name);
  }
});

test('the sitemap lists every page once, at the address the page gives itself', () => {
  const listed = [...fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  // Only the page after removal stays out of search results.
  const [hidden, shown] = [true, false].map((state) => pages.filter(({ html }) => html.includes('<meta name="robots" content="noindex">') === state));
  assert.deepEqual(hidden.map(({ name }) => name), ['goodbye.html']);
  assert.deepEqual([...listed].sort(), shown.map(({ html }) => text(html, /<link rel="canonical" href="([^"]+)">/)).sort());
});

test('each other language has one page, and search engines can find the same page in every language', () => {
  const tagOf = (html) => text(html, /<html lang="([\w-]+)">/);
  assert.deepEqual(pages.filter(({ html }) => tagOf(html) !== 'en').map(({ name }) => name).sort(), OTHERS.map((tag) => `${tag}/index.html`));
  const same = pages.filter(({ html }) => html.includes('rel="alternate"'));
  assert.equal(same.length, OTHERS.length + 1);
  const expected = same.map(({ html }) => [tagOf(html), text(html, /<link rel="canonical" href="([^"]+)">/)]);
  const english = expected.find(([tag]) => tag === 'en')[1];
  for (const { name, html } of same) {
    const listed = [...html.matchAll(/<link rel="alternate" hreflang="([\w-]+)" href="([^"]+)">/g)].map((match) => match.slice(1));
    assert.deepEqual(listed.sort(), [['x-default', english], ...expected].sort(), name);
  }
  // Every page lists the other languages at the bottom, each in its own words.
  for (const { name, html } of pages) assert.equal((html.match(/<a href="[^"]*" lang="[\w-]+" hreflang=/g) || []).length, OTHERS.length, name);
  const words = fs.readdirSync(path.join(__dirname, '../site/languages')).filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(fs.readFileSync(path.join(__dirname, '../site/languages', name), 'utf8')));
  assert.equal(words.length, OTHERS.length + 1);
  for (const one of words) {
    assert.deepEqual(Object.keys(one), Object.keys(words[0]));
    assert.ok(Object.values(one).every((value) => value.trim()));
  }
});

test('the newest versions on the website come from the changelog', () => {
  const html = pages.find((page) => page.name === 'guide/whats-new.html').html;
  const versions = [...extensionFile('CHANGELOG.md').matchAll(/^## \[([\d.]+)\]/gm)].map((match) => match[1]);
  const shown = [...html.matchAll(/<h2 id="[^"]+">([\d.]+) · /g)].map((match) => match[1]);
  assert.ok(shown.length > 5);
  assert.deepEqual(shown, versions.slice(0, shown.length));
});

test('the file that proves ownership to Google Search Console is published unchanged', () => {
  assert.equal(fs.readFileSync(path.join(out, OWNERSHIP), 'utf8'), `google-site-verification: ${OWNERSHIP}`);
});

test('the home page leads to the Chrome Web Store and describes the extension truthfully', () => {
  const html = homePage();
  const about = JSON.parse(text(html, /<script type="application\/ld\+json">(.+?)<\/script>/));
  assert.match(about.installUrl, /^https:\/\/chromewebstore\.google\.com\/detail\/ggtranslate\/[a-p]{32}$/);
  assert.equal(text(html, /class="add cut" href="([^"?]+)/), about.installUrl);
  assert.equal(about.description, text(html, /<meta name="description" content="([^"]+)">/));
  assert.ok(!('aggregateRating' in about));
});

// The labels are explained in docs/store-statistics.md.
test('links to the store say which page they are on, the same for everyone', () => {
  const STORE = /https:\/\/chromewebstore\.google\.com\/detail\/[^\s"')<`]*/g;
  const labels = (source) => (source.match(STORE) || []).map((link) => {
    const { origin, pathname, searchParams } = new URL(link.replaceAll('&amp;', '&'));
    assert.equal(origin + pathname, 'https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg');
    assert.deepEqual([...searchParams.keys()], ['utm_source', 'utm_medium', 'utm_campaign'], link);
    return [...searchParams.values()].join(' ');
  });
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  assert.deepEqual(labels(read('README.md')), Array(2).fill('github referral readme'));
  const own = { ...Object.fromEntries(OTHERS.map((tag) => [`${tag}/index.html`, Array(2).fill(`website referral page-${tag}`)])), 'index.html': Array(2).fill('website referral home'), 'guide/install.html': ['website referral install-guide'], 'goodbye.html': ['website referral goodbye'] };
  for (const { name, html } of pages) {
    // The description for search engines keeps the plain address.
    const shown = html.replace(/<script type="application\/ld\+json">.+?<\/script>/, '');
    assert.deepEqual(labels(shown), [...(own[name] || []), 'website referral footer'], name);
  }
  const ready = labels(read('docs/store-statistics.md'));
  assert.ok(ready.length > 10);
  assert.equal(new Set(ready).size, ready.length);
  for (const label of ready) assert.match(label, /^[a-z0-9-]+ (?:referral|social|video|email) [a-z0-9-]+$/);
});

test('neither the extension nor the website contains analytics', () => {
  const root = path.join(__dirname, '..');
  const extension = fs.readdirSync(root).filter((name) => /\.(?:js|html|json)$/.test(name));
  assert.ok(extension.includes('background.js') && extension.includes('manifest.json'));
  const sources = [...extension.map((name) => [name, fs.readFileSync(path.join(root, name), 'utf8')]), ...pages.map(({ name, html }) => [name, html]),
    ...['guide', 'home'].flatMap((folder) => fs.readdirSync(path.join(out, folder)).filter((name) => name.endsWith('.js')).map((name) => [name, fs.readFileSync(path.join(out, folder, name), 'utf8')]))];
  for (const [name, source] of sources) {
    assert.doesNotMatch(source, /google-analytics\.com|googletagmanager|\bgtag\b|\bdataLayer\b|sendBeacon|measurement_id/i, name);
  }
});

test('feedback can be sent with or without a GitHub account, and starts with what it is about', () => {
  const repository = path.join(__dirname, '..');
  const links = (name) => attributes(pages.find((page) => page.name === name).html, 'href').map((href) => href.replaceAll('&amp;', '&'));
  const at = (name, start) => links(name).filter((href) => href.startsWith(start)).map((href) => new URL(href).searchParams);
  const count = { 'goodbye.html': [8, 9], 'feedback.html': [2, 2] };
  for (const [name, [issues, forms]] of Object.entries(count)) {
    const github = at(name, 'https://github.com/jayjay181818/GGTranslate/issues/new');
    const form = at(name, 'https://docs.google.com/forms/d/e/');
    assert.deepEqual([github.length, form.length], [issues, forms], name);
    for (const query of github) {
      // A form or field that GitHub doesn't know is ignored, so a typo would go unnoticed.
      const template = fs.readFileSync(path.join(repository, '.github/ISSUE_TEMPLATE', query.get('template')), 'utf8');
      for (const field of query.keys()) if (field !== 'template') assert.match(template, new RegExp(`^    id: ${field}$`, 'm'));
    }
    assert.match(pages.find((page) => page.name === name).html, /http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; /, name);
    const removed = name === 'goodbye.html';
    assert.equal(new Set(form.map((query) => query.get('entry.1821433036'))).size, forms);
    for (const query of form) assert.equal(query.get('entry.1882094028'), removed ? 'Yes' : null);
    for (const query of github) assert.equal(/removed GGTranslate/.test(query.get('what')), removed);
  }
});

test('the extension’s links to the website lead somewhere', () => {
  const root = path.join(__dirname, '..');
  const linked = ['background.js', 'popup.html', 'quick.html', 'popup.js'].flatMap((name) =>
    [...fs.readFileSync(path.join(root, name), 'utf8').matchAll(/https:\/\/jayjay181818\.github\.io\/GGTranslate\/[\w./#-]*/g)].map((match) => match[0]));
  assert.ok(linked.some((href) => href.endsWith('goodbye.html')) && linked.some((href) => href.endsWith('feedback.html#idea')));
  for (const href of linked) {
    const { file, id } = find('index.html', href);
    assert.ok(fs.existsSync(path.join(out, file)), href);
    if (id) assert.ok(attributes(pages.find((page) => page.name === file).html, 'id').includes(id), href);
  }
});

test('the store summary fits', () => {
  assert.ok(JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8')).description.length <= 132);
});
