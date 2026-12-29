// Builds the website into site-dist/: the home page (site/home.html and site/home/), the feedback
// pages, the guide (site/guide/*.md) with its search, one page in each other language
// (site/languages/), and the privacy page from PRIVACY.md, so the policy is only written once.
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
const STORE = 'https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg';
// Tells the store's statistics which page a link was on. See docs/store-statistics.md.
const storeLink = (campaign) => `${STORE}?utm_source=website&utm_medium=referral&utm_campaign=${campaign}`;
// A Google Form that asks for no name, email address or sign-in. It fills in a choice from the
// address only if the words match one of its own exactly.
const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdmyAQ9crrBdl2LvsYg2UGRN1z85gDpDV_nnLfroH_xnNxYfw/viewform';
const TOPICS = ['Something didn’t work', 'Poor translations', 'Something was missing, or I have an idea', 'Hard to set up',
  'Slow, or it kept pausing', 'Privacy', 'I don’t need it any more', 'I use something else now', 'Something else'];
// Proves to Google Search Console who owns the website. Google checks it again now and then, so it has to stay.
const OWNERSHIP = 'site/googled684daa5b49473e6.html';
const COPIED = [OWNERSHIP, 'site/style.css', 'icons/icon48.png', 'icons/icon128.png', 'docs/images/social.png'];
const HOME_SCRIPTS = ['flags', 'world', 'chat', 'game', 'pile', 'wall', 'finish'];

/** A .webp picture's size in pixels, from its header. */
function webpSize(bytes) {
  const kind = bytes.toString('latin1', 12, 16);
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') return null;
  if (kind === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8 ') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') { const bits = bytes.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }; }
  return null;
}

// Two ways to send feedback: a GitHub issue, or the form. Both start with what it's about.
function sendLinks(about, issue, removed, file) {
  if (!TOPICS.includes(about) || !['problem', 'idea', ''].includes(issue)) throw new Error(`${file}: The form has no “${about}”, or there’s no ${issue} issue form.`);
  const query = (values) => new URLSearchParams(values).toString().replaceAll('+', '%20');
  const github = `${REPOSITORY}/issues/new?${query({ template: `${issue}.yml`, ...(removed && { what: `${about}. I removed GGTranslate because ` }) })}`;
  const form = `${FORM}?${query({ usp: 'pp_url', 'entry.1821433036': about, ...(removed && { 'entry.1882094028': 'Yes' }) })}`;
  return `<p class="send">${issue && `<a class="button primary" href="${escapeHtml(github)}">Open an issue on GitHub</a>`}<a class="button" href="${escapeHtml(form)}">Send it without an account</a></p>`;
}

// Words around the page in each language, by language tag. The page itself is in the .md file beside them.
const LANGUAGE_FILES = join(ROOT, 'site/languages');
const WORDS = Object.fromEntries(readdirSync(LANGUAGE_FILES).filter((name) => name.endsWith('.json')).map((name) => [name.slice(0, -5), JSON.parse(readFileSync(join(LANGUAGE_FILES, name), 'utf8'))]));
const TAGS = Object.keys(WORDS).filter((tag) => tag !== 'en').sort((a, b) => WORDS[a].name.localeCompare(WORDS[b].name, 'en'));
const folderOf = (tag) => (tag === 'en' ? '' : `${tag.toLowerCase()}/`);
// The same page in each language, so a search engine can show people their own.
const SAME_PAGE = 'guide/translate-twitch-chat.html';
const sameInOthers = () => ['x-default', 'en', ...TAGS].map((tag) =>
  `\n  <link rel="alternate" hreflang="${tag}" href="${SITE}${WORDS[tag] && tag !== 'en' ? folderOf(tag) : SAME_PAGE}">`).join('');

const head = ({ title, summary, base, path, lang = 'en', style = 'style.css', extra = '' }) => `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(summary)}">
  <meta name="theme-color" content="#101014">
  <link rel="canonical" href="${SITE}${path}">
  <link rel="icon" href="${base}icon48.png" type="image/png">
  <link rel="stylesheet" href="${base}${style}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="GGTranslate">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(summary)}">
  <meta property="og:url" content="${SITE}${path}">
  <meta property="og:image" content="${SITE}social.png">
  <meta property="og:image:width" content="1280">
  <meta property="og:image:height" content="640">
  <meta property="og:image:alt" content="${escapeHtml(WORDS[lang].preview)}">
  <meta name="twitter:card" content="summary_large_image">${path === SAME_PAGE || lang !== 'en' ? sameInOthers() : ''}${extra}
</head>`;

// Search titles and descriptions sit in a comment on a page's first line: <!-- title | description -->.
function searchText(source, file) {
  const [first, ...rest] = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const match = /^<!-- ([^|]+?) \| ([^|]+?) -->$/.exec(first);
  if (!match) throw new Error(`${file}:1: Start with <!-- search title | search description -->.`);
  // The empty line keeps line numbers in error messages right.
  return { title: match[1], summary: match[2], body: ['', ...rest].join('\n') };
}

// Describes the extension to search engines. Leave out ratings and user counts unless they are real.
const about = (summary) => JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'GGTranslate',
  description: summary,
  url: SITE,
  image: `${SITE}social.png`,
  applicationCategory: 'BrowserApplication',
  operatingSystem: 'Chrome and other Chromium browsers on Windows, macOS and Linux',
  installUrl: STORE,
  softwareHelp: `${SITE}guide/`,
  license: `${REPOSITORY}/blob/main/LICENSE`,
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  sameAs: [REPOSITORY, STORE]
}).replace(/</g, '\\u003c');

const header = (base, current, lang = 'en') => {
  const words = WORDS[lang];
  return `  <a class="skip" href="#main">${words.skip}</a>
  <header class="top">
    <a class="brand" href="${base || './'}"><img src="${base}icon48.png" width="32" height="32" alt=""><span>GGTranslate</span></a>
    <nav aria-label="${words.site}"><a href="${base || './'}">${words.home}</a>${[['guide/', 'guide'], ['privacy.html', 'privacy']].map(([to, name]) =>
    `<a class="keep" href="${base}${to}"${name === current ? ' aria-current="true"' : ''}>${words[name]}</a>`).join('')}<a href="${REPOSITORY}">GitHub</a></nav>
  </header>`;
};

const footer = (base, lang = 'en') => {
  const words = WORDS[lang];
  const links = [[storeLink('footer'), 'store'], [`${base}guide/`, 'guide'], [`${REPOSITORY}/releases`, 'releases'], [`${base}guide/whats-new.html`, 'news'],
    [REPOSITORY, 'source'], [`${base}feedback.html`, 'feedback'], [`${base}privacy.html`, 'policy']];
  return `  <footer class="bottom">
    <nav aria-label="${words.links}">${links.map(([to, name]) => `<a href="${escapeHtml(to)}">${words[name]}</a>`).join('')}</nav>
    <nav aria-label="${words.languages}">${['en', ...TAGS].filter((tag) => tag !== lang).map((tag) =>
    `<a href="${base}${folderOf(tag) || (base ? '' : './')}" lang="${tag}" hreflang="${tag}">${WORDS[tag].name}</a>`).join('')}</nav>
    <p>${escapeHtml(words.about)}</p>
  </footer>
</body>
</html>
`;
};

const address = (page) => (page === 'index' ? './' : `${page}.html`);

// The "What's new" page shows the newest versions from CHANGELOG.md, so they're only written once.
const VERSIONS_SHOWN = 8;
function newestVersions() {
  const versions = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n').split(/^(?=## \[)/m).slice(1, VERSIONS_SHOWN + 1);
  return versions.map((version) => version
    .replace(/^## \[([\d.]+)\] - (.+)/, (_, number, when) => {
      const date = /^\d{4}-\d\d-\d\d$/.test(when) && new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
      return `## ${number} · ${date || when}`;
    })
    .replace(/^### (.+)/gm, '**$1**')
    .replace(/\]\((?!https:)([^)]+)\)/g, `](${REPOSITORY}/blob/main/$1)`).trim()).join('\n\n');
}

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
    const file = `site/guide/${page}.md`;
    const search = searchText(readFileSync(join(source, `${page}.md`), 'utf8'), file);
    return [page, { search, ...renderMarkdown(search.body.replace('<!-- changelog -->', newestVersions), { file, link, image }) }];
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
    const { title, search, html } = pages.get(page);
    const step = (to, words, rel) => (to ? `<a rel="${rel}" href="${address(to)}"><span>${words}</span>${escapeHtml(name(to))}</a>` : '<span></span>');
    writeFileSync(join(target, `${page}.html`), `${head({
      title: search.title, summary: search.summary, base: '../', path: `guide/${page === 'index' ? '' : `${page}.html`}`,
      extra: '\n  <link rel="stylesheet" href="guide.css">\n  <script src="guide.js" defer></script>'
    })}
<body class="guide-page">
${header('../', 'guide')}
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
  return order;
}

// One page in each other language. The rest of the website is in English.
function buildLanguages(out) {
  for (const tag of TAGS) {
    const file = `site/languages/${tag}.md`;
    const picture = `chat-${tag}.webp`;
    const { title, summary, body } = searchText(readFileSync(join(ROOT, file), 'utf8'), file);
    const page = renderMarkdown(body, {
      file,
      // Links are "store", a page on this website such as guide/typing.html, or a full address.
      link: (href) => (href === 'store' ? storeLink(`page-${tag.toLowerCase()}`) : /^(?:https:|#)/.test(href) ? href : `../${href}`),
      image: ({ src, alt }, fail) => {
        if (src !== `images/${picture}`) fail(`The picture for this page is images/${picture}.`);
        const { width, height } = webpSize(readFileSync(join(LANGUAGE_FILES, 'images', picture)));
        return `<img src="${picture}" alt="${escapeHtml(alt)}" width="${Math.round(width / 2)}" height="${Math.round(height / 2)}">`;
      }
    });
    const target = join(out, folderOf(tag));
    mkdirSync(target);
    cpSync(join(LANGUAGE_FILES, 'images', picture), join(target, picture));
    writeFileSync(join(target, 'index.html'), `${head({ title, summary, base: '../', path: folderOf(tag), lang: tag, extra: '\n  <link rel="stylesheet" href="../guide/guide.css">' })}
<body class="guide-page">
${header('../', '', tag)}
  <main id="main" class="guide policy"><article>
    <h1>${escapeHtml(page.title)}</h1>
${page.html.replace('</p>', () => `</p>\n<p><a class="button primary" href="${escapeHtml(storeLink(`page-${tag.toLowerCase()}`))}">${escapeHtml(WORDS[tag].add)}</a></p>`)}
  </article></main>
${footer('../', tag)}`);
  }
}

function buildPrivacy(out) {
  // Files in the repository are linked there. Everything else is a full address.
  const { html, summary } = renderMarkdown(readFileSync(join(ROOT, 'PRIVACY.md'), 'utf8'), {
    file: 'PRIVACY.md', link: (href) => (/^(?:https:|#)/.test(href) ? href : `${REPOSITORY}/blob/main/${href}`)
  });
  writeFileSync(join(out, 'privacy.html'), `${head({ title: 'GGTranslate privacy policy', summary, base: '', path: 'privacy.html', extra: '\n  <link rel="stylesheet" href="guide/guide.css">' })}
<body class="guide-page">
${header('', 'privacy')}
  <main id="main" class="guide policy"><article>
    <h1>Privacy policy</h1>
${html}
  </article></main>
${footer('')}`);
}

// The page after removal is left out of search results: it only makes sense at that moment.
// Neither page can load anything from another site or run a script, so nothing can count visitors.
function buildFeedback(out, name, removed) {
  const file = `site/${name}.html`;
  const { title, summary, body } = searchText(readFileSync(join(ROOT, file), 'utf8'), file);
  const page = body.split('<!-- page -->\n')[1].trimEnd()
    .replace(/<!-- send: ([^|]+?) \| ?(\w*) ?-->/g, (_, about, issue) => sendLinks(about, issue, removed, file))
    .replace('<!-- ways -->', '<p class="fine">GitHub needs an account. Issues are public, and you can get an answer. The form is a Google Form that asks for no name, email address or sign-in, so the developer can’t reply.</p>');
  writeFileSync(join(out, `${name}.html`), `${head({ title, summary, base: '', path: `${name}.html`, extra: `
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">${removed ? '\n  <meta name="robots" content="noindex">' : ''}` })}
<body>
${header('', '')}
${page}
${footer('')}`);
}

// The lines in limits.js that keep chat offline until someone agrees, with their notes and quoted
// words marked. Shown on the home page straight from the extension, so they can't be out of date.
function agreementCode() {
  const source = readFileSync(join(ROOT, 'limits.js'), 'utf8').replace(/\r\n/g, '\n');
  const lines = /^  \/\/ Chat never goes online before[^]+?^  \}$/m.exec(source)?.[0].split('\n');
  if (!lines || !lines.some((line) => line.includes('onlineAllowed !== true'))) throw new Error('limits.js: The home page can’t find the lines about agreeing to online translation.');
  return lines.map((line) => {
    const code = line.slice(2).split(/('[^']*')/).map((part, i) => (i % 2 ? `<span class="quoted">${escapeHtml(part)}</span>` : escapeHtml(part))).join('');
    return `<span>${line.startsWith('  //') ? `<span class="note">${escapeHtml(line.slice(2))}</span>` : code}\n</span>`;
  }).join('');
}

// The home page has its own look and header. It can only run and load what's on this website.
function buildHome(out) {
  const { title, summary, body } = searchText(readFileSync(join(ROOT, 'site/home.html'), 'utf8'), 'site/home.html');
  cpSync(join(ROOT, 'site/home'), join(out, 'home'), { recursive: true });
  cpSync(join(ROOT, 'flags.js'), join(out, 'home/flags.js'));
  writeFileSync(join(out, 'index.html'), `${head({ title, summary, base: '', path: '', style: 'home/home.css', extra: `
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
  ${['jersey-15', 'onest-latin'].map((name) => `<link rel="preload" href="home/fonts/${name}.woff2" as="font" type="font/woff2" crossorigin>`).join('\n  ')}
  ${HOME_SCRIPTS.map((name) => `<script src="home/${name}.js" defer></script>`).join('\n  ')}
  <script type="application/ld+json">${about(summary)}</script>` })}
<body>
${body.split('<!-- page -->\n')[1].trimEnd().replace('<!-- agreement -->', agreementCode)}
${footer('')}`);
}

/** Builds the whole website into `out`, replacing what's there. Returns how many pages the guide has. */
export function buildSite(out) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const file of COPIED) cpSync(join(ROOT, file), join(out, basename(file)));
  buildHome(out);
  buildPrivacy(out);
  buildFeedback(out, 'feedback', false);
  buildFeedback(out, 'goodbye', true);
  buildLanguages(out);
  const guide = buildGuide(join(ROOT, 'site/guide'), out);
  const addresses = ['', ...TAGS.map(folderOf), ...guide.map((page) => (page === 'index' ? 'guide/' : `guide/${page}.html`)), 'feedback.html', 'privacy.html'];
  writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${addresses.map((path) => `  <url><loc>${SITE}${path}</loc></url>`).join('\n')}
</urlset>
`);
  return guide.length;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  console.log(`Built the home page, the feedback pages, the privacy policy and a guide of ${buildSite(join(ROOT, 'site-dist'))} pages into site-dist/`);
}
