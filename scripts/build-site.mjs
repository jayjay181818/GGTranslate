// Builds the website into site-dist/: the home page (site/), the guide (site/guide/*.md) with its
// search, and the privacy page from PRIVACY.md, so the policy is only written once.
// Published by .github/workflows/pages.yml. Nothing needs installing.
//
// A link or picture that goes nowhere stops the build, so a small edit can't publish a broken page.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { escapeHtml, renderMarkdown } from './guide-markdown.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://jayjay181818.github.io/GGTranslate/';
const REPOSITORY = 'https://github.com/jayjay181818/GGTranslate';
const COPIED = ['icons/icon48.png', 'icons/icon128.png', 'site/guide/images/correct.webp', 'site/guide/images/question.webp', 'docs/images/social.png'];

/** A .webp picture's size in pixels, from its header. */
export function webpSize(bytes) {
  const kind = bytes.toString('latin1', 12, 16);
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') return null;
  if (kind === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8 ') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const bits = bytes.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }; }
  return null;
}

const head = ({ title, summary, base, path, extra = '' }) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(summary)}">
  <meta name="theme-color" content="#101014">
  <link rel="canonical" href="${SITE}${path}">
  <link rel="icon" href="${base}icon48.png" type="image/png">
  <link rel="stylesheet" href="${base}style.css">${extra}
</head>`;

const header = (base, current) => `  <a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <a class="brand" href="${base || './'}"><img src="${base}icon48.png" width="32" height="32" alt=""><span>GGTranslate</span></a>
    <nav aria-label="Site"><a href="${base || './'}">Home</a>${[['guide/', 'Guide'], ['privacy.html', 'Privacy']].map(([to, name]) =>
    `<a class="keep" href="${base}${to}"${name === current ? ' aria-current="true"' : ''}>${name}</a>`).join('')}<a href="${REPOSITORY}">GitHub</a></nav>
  </header>`;

const footer = (base) => `  <footer class="bottom">
    <nav aria-label="Project links"><a href="${base}guide/">Guide</a><a href="${REPOSITORY}/releases">Releases</a><a href="${REPOSITORY}/blob/main/CHANGELOG.md">Changelog</a><a href="${REPOSITORY}">Source code</a><a href="${REPOSITORY}/issues">Report an issue</a><a href="${base}privacy.html">Privacy policy</a></nav>
    <p>GGTranslate is an independent project. It is not affiliated with, endorsed by or sponsored by Twitch, Google or Mozilla. Twitch is a trademark of Twitch Interactive, Inc. Google Translate is a trademark of Google LLC.</p>
  </footer>
</body>
</html>
`;

const address = (page) => (page === 'index' ? './' : `${page}.html`);

function buildGuide(source, out) {
  const files = readdirSync(source);
  const pictures = readdirSync(join(source, 'images'));
  const contents = JSON.parse(readFileSync(join(source, 'contents.json'), 'utf8'));
  const order = contents.flatMap((group) => group.pages);
  const written = files.filter((name) => name.endsWith('.md')).map((name) => name.slice(0, -3));
  if ([...written].sort().join() !== [...order].sort().join()) throw new Error('site/guide: contents.json has to list every page once.');

  const links = [];
  const used = new Set();
  const pages = new Map(order.map((page) => {
    let shown = 0;
    const link = (href, fail) => {
      if (href.startsWith(SITE)) return `../${href.slice(SITE.length)}`;
      if (/^https?:\/\//.test(href)) return href;
      const local = /^(?:([\w-]+)\.md)?(?:#([^#]+))?$/.exec(href);
      if (!href || !local) fail(`Link to a page as name.md, a section as name.md#section, or a full address, not “${href}”.`);
      const to = local[1] || page;
      links.push({ to, id: local[2], fail });
      return (local[1] ? address(to) : '') + (local[2] ? `#${local[2]}` : '');
    };
    const image = ({ src, alt }, fail) => {
      const name = /^images\/([\w-]+\.webp)$/.exec(src)?.[1];
      if (!pictures.includes(name)) fail(`There’s no picture ${src}.`);
      const size = webpSize(readFileSync(join(source, 'images', name)));
      if (!size) fail(`${src} isn’t a .webp picture.`);
      used.add(name);
      // Captured at twice their size, so they stay sharp.
      return `<a href="${src}"><img src="${src}" alt="${escapeHtml(alt)}" width="${Math.round(size.width / 2)}" height="${Math.round(size.height / 2)}"${shown++ ? ' loading="lazy"' : ''}></a>`;
    };
    return [page, renderMarkdown(readFileSync(join(source, `${page}.md`), 'utf8'), { file: `site/guide/${page}.md`, link, image })];
  }));
  for (const { to, id, fail } of links) {
    if (!pages.has(to)) fail(`There’s no page ${to}.md.`);
    if (id && !pages.get(to).sections.some((section) => section.id === id)) fail(`${to}.md has no section #${id}.`);
  }
  const unused = pictures.filter((name) => !used.has(name));
  if (unused.length) throw new Error(`site/guide/images: no page shows ${unused.join(', ')}.`);

  const name = (page) => (page === 'index' ? 'Start here' : pages.get(page).title);
  const menu = (current) => contents.map(({ title, pages: group }) => `<section><h2>${escapeHtml(title)}</h2><ul>${group.map((page) => {
    if (page !== current) return `<li><a href="${address(page)}">${escapeHtml(name(page))}</a></li>`;
    const inside = pages.get(page).sections.filter((section) => section.level === 2);
    return `<li><a href="${address(page)}" aria-current="page">${escapeHtml(name(page))}</a>${inside.length ? `<ul>${inside.map((s) => `<li><a href="#${s.id}">${escapeHtml(s.title)}</a></li>`).join('')}</ul>` : ''}</li>`;
  }).join('')}</ul></section>`).join('\n');

  const target = join(out, 'guide');
  mkdirSync(target, { recursive: true });
  for (const file of ['guide.css', 'guide.js', 'images']) cpSync(join(source, file), join(target, file), { recursive: true });
  order.forEach((page, i) => {
    const { title, summary, html } = pages.get(page);
    const step = (to, words, rel) => (to ? `<a rel="${rel}" href="${address(to)}"><span>${words}</span>${escapeHtml(name(to))}</a>` : '<span></span>');
    writeFileSync(join(target, `${page}.html`), `${head({
      title: page === 'index' ? title : `${title} · GGTranslate guide`, summary, base: '../', path: `guide/${page === 'index' ? '' : `${page}.html`}`,
      extra: '\n  <link rel="stylesheet" href="guide.css">\n  <script src="guide.js" defer></script>'
    })}
<body class="guide-page">
${header('../', 'Guide')}
  <div class="guide">
    <div class="side">
      <form class="search" role="search" hidden>
        <label for="search">Search the guide</label>
        <input id="search" type="search" autocomplete="off" spellcheck="false" placeholder="Korean, key, limit…" aria-controls="results">
        <div class="results" id="results" hidden><p class="found" role="status"></p><ul></ul></div>
      </form>
      <details class="contents" open>
        <summary>All pages</summary>
        <nav aria-label="Guide">${menu(page)}</nav>
      </details>
      <script>if (matchMedia('(max-width: 860px)').matches) document.querySelector('.contents').open = false;</script>
    </div>
    <main id="main">
      <article>
        <h1>${escapeHtml(title)}</h1>
${html}
      </article>
      <nav class="turn" aria-label="Previous and next page">${step(order[i - 1], 'Previous', 'prev')}${step(order[i + 1], 'Next', 'next')}</nav>
      <p class="edit">Something wrong or missing? <a href="${REPOSITORY}/edit/main/site/guide/${page}.md">Edit this page on GitHub</a> or <a href="${REPOSITORY}/issues">report it</a>.</p>
    </main>
  </div>
${footer('../')}`);
  });
  writeFileSync(join(target, 'search.json'), JSON.stringify(order.flatMap((page) => pages.get(page).sections.map((section) => ({
    page: name(page), title: section.id ? section.title : name(page), href: address(page) + (section.id && `#${section.id}`), text: section.text
  })))));
  return order.length;
}

function buildPrivacy(out) {
  // Files in the repository are linked there. Everything else is a full address.
  const { html, summary } = renderMarkdown(readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8'), {
    file: 'PRIVACY.md', link: (href) => (/^(?:https:|#)/.test(href) ? href : `${REPOSITORY}/blob/main/${href}`)
  });
  writeFileSync(join(out, 'privacy.html'), `${head({ title: 'GGTranslate privacy policy', summary, base: '', path: 'privacy.html', extra: '\n  <link rel="stylesheet" href="guide/guide.css">' })}
<body class="guide-page">
${header('', 'Privacy')}
  <main id="main" class="guide policy"><article>
    <h1>Privacy policy</h1>
${html}
  </article></main>
${footer('')}`);
}

/** Builds the whole website into `out`, replacing what's there. Returns how many pages the guide has. */
export function buildSite(out) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(ROOT, 'site/style.css'), join(out, 'style.css'));
  for (const file of COPIED) cpSync(join(ROOT, file), join(out, basename(file)));
  const [start, body] = readFileSync(join(ROOT, 'site/home.html'), 'utf8').replace(/\r\n/g, '\n').split('<!-- page -->\n');
  const [, title, summary] = /^<!-- (.+?) \| (.+?) -->/.exec(start);
  writeFileSync(join(out, 'index.html'), `${head({ title, summary, base: '', path: '', extra: `
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(summary)}">
  <meta property="og:url" content="${SITE}">
  <meta property="og:image" content="${SITE}social.png">
  <meta property="og:image:alt" content="GGTranslate: a Japanese chat message with its English translation beside it.">
  <meta name="twitter:card" content="summary_large_image">` })}
<body>
${header('', 'Home')}
${body.trimEnd()}
${footer('')}`);
  buildPrivacy(out);
  return buildGuide(join(ROOT, 'site/guide'), out);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  console.log(`Built the home page, the privacy policy and a guide of ${buildSite(join(ROOT, 'site-dist'))} pages into site-dist/`);
}
