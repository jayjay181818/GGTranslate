// Uses the website's home page the way visitors would: the game, the chat, the flags and the wall.
// It builds the site into a temporary folder and serves it on this computer only. Each part gets its
// own tab and they run side by side. Pictures go to output/playwright/.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const output = process.env.GGT_TEST_OUTPUT || path.join(__dirname, '..', 'output', 'playwright');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', png: 'image/png', woff2: 'font/woff2' };

const scrollTo = (page, selector, block = 'center') => page.evaluate(([to, at]) => document.querySelector(to).scrollIntoView({ block: at }), [selector, block]);
const chat = (page, list) => page.locator(`#${list} li`).allTextContents().then((lines) => lines.map((line) => line.trim()));
const says = (page, id, pattern, timeout = 15000) => page.waitForFunction(([to, words]) => new RegExp(words).test(document.getElementById(to).textContent), [id, pattern.source], { timeout });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

const parts = {
  async 'plays by itself'({ page, picture }) {
    await page.waitForTimeout(4500);
    await picture();
    assert.match(await page.textContent('#how'), /Press space to jump/);
    assert.ok(parseInt(await page.textContent('#met'), 10) > 7, 'Nobody new joined');
  },
  async 'can be played'({ page, picture }) {
    await page.keyboard.press('Space');
    await says(page, 'how', /Go!/);
    // Jumps when a whole column of bricks is just ahead of the player. Loose bits don't count.
    await page.evaluate(() => {
      const canvas = document.getElementById('play');
      const key = (type) => document.body.dispatchEvent(new KeyboardEvent(type, { code: 'Space', bubbles: true, cancelable: true }));
      window.messages = [];
      new MutationObserver(() => window.messages.push(document.getElementById('how').textContent)).observe(document.getElementById('how'), { childList: true });
      (function look() {
        const ground = canvas.height - Math.round(60 * canvas.width / canvas.clientWidth);
        const { data } = canvas.getContext('2d').getImageData(Math.round(canvas.width * .13) + 29, ground - 14, 8, 14);
        const brick = (i) => data[i] > 180 && data[i] - data[i + 2] > 90 && data[i + 1] < 190;
        const column = (x) => [...Array(14).keys()].filter((y) => brick((y * 8 + x) * 4)).length > 11;
        if ([0, 1, 2, 3, 4, 5, 6, 7].some(column)) {
          key('keydown');
          setTimeout(() => key('keyup'), 200);
        }
        requestAnimationFrame(look);
      })();
    });
    await page.waitForTimeout(11000);
    await picture();
    const seen = await page.evaluate(() => window.messages);
    assert.ok(seen.includes('1 wall jumped') && seen.some((words) => /in a row/.test(words)), seen.join());
    assert.equal(await page.evaluate(() => scrollY), 0);
    // Further down, space scrolls as usual.
    await scrollTo(page, '#privacy', 'start');
    const before = await page.evaluate(() => scrollY);
    const scrolled = () => page.evaluate((from) => scrollY > from + 100, before);
    for (let i = 0; i < 20 && !await scrolled(); i++) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(300);
    }
    assert.ok(await scrolled(), 'Space no longer scrolls the page');
  },
  async 'laughs at a crash, and pauses'({ page, picture }) {
    await page.keyboard.press('Space');
    await says(page, 'how', /Ouch/);
    await page.waitForTimeout(1100);
    await picture();
    await page.click('#pause');
    assert.deepEqual([await page.textContent('#live'), await page.textContent('#pause')], ['Paused', 'Play']);
    await page.waitForTimeout(1500);
    const still = () => page.evaluate(() => document.getElementById('play').toDataURL());
    const first = await still();
    await page.waitForTimeout(500);
    assert.equal(await still(), first);
    await page.click('#sound');
    assert.equal(await page.textContent('#sound'), 'Sound on');
    await page.click('#sound');
    assert.equal(await page.textContent('#sound'), 'Sound off');
  },
  async 'shows translations each way'({ page, picture }) {
    const shown = () => page.evaluate(() => {
      const line = document.querySelector('#lines li.done');
      const seen = (selector) => getComputedStyle(line.querySelector(selector)).display !== 'none';
      return { below: getComputedStyle(line.querySelector('.tr')).display === 'block', original: seen('bdi'), badge: seen('.badge'), bracket: getComputedStyle(line.querySelector('em'), '::before').content };
    });
    assert.deepEqual(await shown(), { below: false, original: true, badge: true, bracket: '"("' });
    await page.click('[data-layout=below]');
    await picture();
    assert.deepEqual(await shown(), { below: true, original: true, badge: true, bracket: 'none' });
    await page.click('[data-off=no-original]');
    await page.click('[data-off=no-badge]');
    assert.deepEqual(await shown(), { below: true, original: false, badge: false, bracket: 'none' });
  },
  async 'demonstrates chat'({ page, picture }) {
    await scrollTo(page, '#skip');
    await page.click('[data-know=es]');
    await page.click('[data-know=de]');
    const [spanish, german] = await chat(page, 'skip');
    assert.equal(spanish, 'lucia_vlc: ¿A qué hora es el torneo?');
    assert.match(german, /DEIt’s going really well today$/);

    await scrollTo(page, '#fix');
    await page.click('#fix [role=button]');
    await page.fill('#better', 'Wow, that last play was unreal');
    await picture('-editor');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#fix em').length === 2);
    assert.ok((await chat(page, 'fix')).every((line) => line.endsWith('unreal')));
    assert.equal(await page.isVisible('#editor'), false);

    await scrollTo(page, '#send');
    await page.click('[data-to=ko]');
    const korean = await page.textContent('#typed-out');
    await page.click('#use');
    assert.equal(await page.textContent('#typed'), korean);
    await page.click('#send');
    assert.equal((await chat(page, 'sent')).at(-1), `you: ${korean}`);
    assert.equal(await page.textContent('#typed'), 'hello everyone, great stream today!');
    await picture('-sent');
  },
  async 'lowers and raises the wall'({ page, picture }) {
    await scrollTo(page, '#privacy', 'start');
    assert.match(await page.textContent('#state'), /stays on your computer/);
    await page.click('#agree');
    await says(page, 'state', /The wall is down/);
    await page.waitForTimeout(4200);
    await picture('-down');
    await page.click('#refuse');
    await says(page, 'state', /The wall is up/);
    await page.waitForTimeout(1200);
    await picture('-up');
  },
  async 'lines the flags up'({ page, picture }) {
    await scrollTo(page, '#languages', 'start');
    await page.waitForTimeout(2200);
    await picture('-falling');
    await says(page, 'sort', /Drop them again/);
    await page.waitForTimeout(1400);
    await picture('-list');
    await page.focus('#pile');
    await page.keyboard.press('ArrowRight');
    await says(page, 'say', /^AlbanianLojë e bukur!Nice game!$/);
    await page.keyboard.press('ArrowLeft');
    await says(page, 'say', /^Vietnamese/);
  },
  async 'lets people throw flags'({ page, picture }) {
    await scrollTo(page, '#languages', 'start');
    await page.waitForTimeout(3300);
    const area = await page.locator('#pile').boundingBox();
    const cursor = () => page.evaluate(() => document.getElementById('pile').style.cursor);
    for (let x = 200; x < 1100 && await cursor() !== 'grab'; x += 12) await page.mouse.move(area.x + x, area.y + 690);
    assert.equal(await cursor(), 'grab', 'No flag to pick up');
    await page.mouse.down();
    await page.mouse.move(area.x + 700, area.y + 350, { steps: 12 });
    await picture('-held');
    await page.mouse.up();
    await page.waitForTimeout(2500);
    assert.equal(await page.textContent('#sort'), 'Line them up', 'Flags someone is playing with lined up by themselves');
    await page.click('#sort');
    await page.waitForTimeout(1400);
    await page.mouse.click(area.x + 80, area.y + 270);
    await says(page, 'say', /^Albanian/);
  },
  async 'lists the languages if the flags can’t load'({ page, context, address }) {
    await context.route('**/matter.min.js', (route) => route.abort());
    await page.goto(address);
    await scrollTo(page, '#languages', 'start');
    await page.waitForFunction(() => !document.getElementById('languages').classList.contains('drawn'));
    assert.ok((await page.locator('#names li').last().boundingBox()).height > 30);
  },
  async 'waits when animations are off'({ page, picture }) {
    assert.equal(await page.textContent('#how'), 'Press Play to start');
    await scrollTo(page, '#languages', 'start');
    await page.waitForTimeout(600);
    await picture('-flags');
    await scrollTo(page, '#wall');
    await page.click('#agree');
    await scrollTo(page, '#install', 'start');
    await page.waitForTimeout(200);
    await picture('-end');
  },
  async 'can be read without scripts'({ page }) {
    assert.equal(await page.isVisible('#sort') || await page.isVisible('#agree') || await page.isVisible('#pause') || await page.isVisible('#use'), false);
    assert.ok(await page.isVisible('#names li:last-child'));
    assert.match((await chat(page, 'lines'))[1], /初見です！ First time here!/);
    assert.match(await page.textContent('#state'), /Until you agree/);
    await page.screenshot({ path: path.join(output, 'site-no-scripts.png'), fullPage: true });
  },
  async 'fits every width'({ page, picture }) {
    for (const [width, height] of [[1920, 1000], [1366, 620], [1010, 800], [728, 900], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(500);
      assert.equal(await overflow(page), 0, `Too wide at ${width}`);
      const words = await page.locator('.stream .words').boundingBox();
      assert.ok(words.y + words.height < (await page.locator('#how').boundingBox()).y - 60, `No room to play at ${width}`);
      const [hint, pause] = [await page.locator('#how').boundingBox(), await page.locator('#pause').boundingBox()];
      assert.ok(hint.x + hint.width <= pause.x, `The hint runs into Pause at ${width}`);
      const add = await page.locator('.add').boundingBox();
      assert.ok(add.x + add.width <= width, `Add to Chrome is cut off at ${width}`);
      if (width > 680) assert.ok(add.y + add.height <= height, `Add to Chrome is out of view at ${width}`);
      await picture(`-${width}`);
    }
  },
  async 'can be tapped on a phone'({ page, picture }) {
    assert.match(await page.textContent('#how'), /Tap to jump/);
    await page.touchscreen.tap(200, 300);
    await says(page, 'how', /Go!/);
    await page.waitForTimeout(330);
    await picture();
    for (const [name, block] of [['features', 'start'], ['languages', 'start'], ['engines', 'start'], ['open-source', 'start'], ['install', 'start']]) {
      await scrollTo(page, `#${name}`, block);
      await page.waitForTimeout(name === 'languages' ? 6500 : 300);
      await picture(`-${name}`);
    }
  }
};
const settings = {
  'waits when animations are off': { reducedMotion: 'reduce' },
  'can be read without scripts': { javaScriptEnabled: false },
  'demonstrates chat': { colorScheme: 'dark' },
  'can be tapped on a phone': { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
};

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ggtranslate-site-'));
  (await import('../scripts/build-site.mjs')).buildSite(folder);
  const server = http.createServer((request, response) => {
    let file = decodeURIComponent(new URL(request.url, 'http://site').pathname).replace('/GGTranslate/', '');
    if (!file || file.endsWith('/')) file += 'index.html';
    const found = path.join(folder, file);
    if (!found.startsWith(folder) || !fs.existsSync(found)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] || 'application/octet-stream' }).end(fs.readFileSync(found));
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const address = `${origin}/GGTranslate/`;
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  const chosen = Object.entries(parts).filter(([name]) => !process.argv[2] || name.includes(process.argv[2]));
  const results = await Promise.all(chosen.map(async ([name, part]) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...settings[name] });
    const page = await context.newPage();
    const problems = [];
    page.setDefaultTimeout(15000);
    page.on('pageerror', (error) => problems.push(error.stack));
    page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && !/ERR_FAILED|willReadFrequently/.test(message.text())) problems.push(message.text()); });
    page.on('request', (request) => { if (!request.url().startsWith(origin)) problems.push(`Went to ${request.url()}`); });
    const picture = (suffix = '') => page.screenshot({ path: path.join(output, `site-${name.replace(/[^a-z]+/gi, '-')}${suffix}.png`) });
    try {
      await page.goto(address);
      await page.waitForTimeout(400);
      await part({ page, context, picture, address });
    } catch (error) { problems.push(error.stack); }
    await context.close();
    console.log(`${problems.length ? 'FAILED' : 'ok'}  The home page ${name}`);
    return problems.map((problem) => `${name}: ${problem}`);
  }));
  await browser.close();
  server.close();
  fs.rmSync(folder, { recursive: true, force: true });
  if (results.flat().length) {
    console.error(`\n${results.flat().join('\n\n')}`);
    process.exitCode = 1;
  }
})();
