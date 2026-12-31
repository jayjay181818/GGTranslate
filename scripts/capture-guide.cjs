// Retakes the guide's pictures from the real extension, with invented chat and nothing sent online.
// Needs Playwright Core, like the browser tests: node scripts/capture-guide.cjs
const { launch, root } = require('../tests/browser-fixture.cjs');
const { createServer } = require('node:http');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(root, 'site', 'guide', 'images');
const LINES = [
  ['mochi_cat', '#ff9d5c', '初見です！配信楽しいですね', 'First time here! This stream is fun'],
  ['haneul_02', '#7fb2ff', '와 방금 플레이 진짜 미쳤다', 'Wow, that last play was insane'],
  ['RioPlays', '#5cd6a9', 'gg that was so close'],
  ['lucia_vlc', '#f58ad1', '¿A qué hora empieza el torneo mañana?', 'What time does the tournament start tomorrow?'],
  ['north_wolf', '#d7c85c', 'Удачи в финальном бою, ты справишься', 'Good luck in the final fight, you’ve got this'],
  ['MoonlitFox', '#a99bff', 'save the potion for phase two']
];
const answers = new Map([...LINES.filter((line) => line[3]).map(([, , text, answer]) => [text, answer]), ['こんにちは', 'Hello'], ['hello everyone, great stream today!', 'みなさんこんにちは、今日の配信最高です！']]);
const chatPage = `<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#18181b;color:#efeff1;font:16px/1.5 "Segoe UI",system-ui,sans-serif}
  main{box-sizing:border-box;height:346px;padding:14px 8px} .chat-line__message{padding:7px 16px}
  .chat-input{padding:4px 16px 16px} [data-slate-editor]{padding:9px 12px;border:2px solid #a970ff;border-radius:6px;background:#0e0e10}</style>
  <main class="chat-scrollable-area__message-container">${LINES.map(([name, colour, line]) => `<div class="chat-line__message" data-a-user="${name}">
  <b class="chat-author__display-name" style="color:${colour}">${name}</b>: <span data-a-target="chat-line-message-body"><span class="text-fragment">${line}</span></span></div>`).join('')}</main>`;

(async () => {
  fs.mkdirSync(folder, { recursive: true });
  const server = createServer(async (request, response) => {
    let input = '';
    for await (const chunk of request) input += chunk;
    const text = JSON.parse(input).messages.at(-1).content;
    setTimeout(() => response.writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ choices: [{ message: { content: answers.get(text) || text } }] })), 180);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { context, page, worker, url } = await launch('chrome', root, { scale: 2 });
  context.setDefaultTimeout(90000);
  page.setDefaultTimeout(90000);
  // Capturing past the window's edge ignores the browser's own scale, so the clip asks for double size.
  // Playwright has no .webp screenshots of its own, so ask the browser.
  async function shot(target, name, selector, { pad = 0, to } = {}) {
    const clip = await target.evaluate(({ selector, pad, to }) => {
      document.activeElement?.blur();
      const box = document.querySelector(selector).getBoundingClientRect();
      const end = to ? document.querySelector(to).getBoundingClientRect() : box;
      return { x: box.x - pad + scrollX, y: box.y - pad + scrollY, width: box.width + pad * 2, height: end.bottom - box.y + pad * 2, scale: 2 };
    }, { selector, pad, to });
    await target.waitForTimeout(200);
    const session = await context.newCDPSession(target);
    const { data } = await session.send('Page.captureScreenshot', { format: 'webp', quality: 84, clip, captureBeyondViewport: true });
    await session.detach();
    fs.writeFileSync(path.join(folder, name + '.webp'), Buffer.from(data, 'base64'));
  }
  const tab = (name) => page.click(`nav [data-page=${name}]`);
  const save = async () => {
    await page.click('#save');
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Settings saved');
  };
  const engine = async (name) => {
    await page.evaluate((id) => { for (const node of document.querySelectorAll('.providers details')) node.open = node.id === id; }, 'config-' + name);
    await shot(page, { browser: 'on-device', offline: 'offline-packs', local: 'local-llm', official: 'google-cloud' }[name], '#config-' + name, { pad: 14 });
  };
  try {
    await page.goto(url);
    await page.waitForSelector('#consent:visible');
    // Narrow, so the words stay readable at the size the home page shows.
    await page.setViewportSize({ width: 600, height: 910 });
    await shot(page, 'question', '#consent');
    await page.setViewportSize({ width: 1240, height: 910 });
    await page.click('#agree');
    await page.waitForSelector('#welcome:visible');

    await page.goto(url);
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    // The header stays in view while scrolling, and would cover part of a picture.
    await page.addStyleTag({ content: 'header{position:static!important}' });
    await shot(page, 'languages', '#translation .panel:nth-of-type(2)');
    await shot(page, 'settings-file', '#translation .panel:has(#save-file)', { pad: 12 });
    await tab('engines');
    await shot(page, 'engines', '#ranks', { pad: 12 });
    await engine('browser');
    await engine('offline');
    await engine('official');
    await page.selectOption('#add-choice', 'local');
    await page.click('#add-engine');
    await page.click('#lm-studio');
    await page.fill('#localModel', 'hy-mt3-7b');
    await engine('local');
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Move Local LLM up' }).click();
    await page.fill('#localUrl', `http://127.0.0.1:${server.address().port}/v1/chat/completions`);
    await tab('translation');
    await page.click('#skip-details summary');
    await page.check('#language-list input[value="fr"]');
    await page.click('#skip-details summary');
    await tab('chat');
    await page.fill('#channels', 'example_channel');
    await page.fill('#ignoredUsers', 'Nightbot\nStreamElements');
    await page.check('#slangEnabled');
    await page.evaluate(() => {
      const box = document.querySelector('#slangDictionary');
      box.value += '\nこんばんは = good evening';
      box.scrollTop = box.scrollHeight;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await save();
    await shot(page, 'channels', '#chat .panel');
    await shot(page, 'dictionary', '#chat .panel:nth-of-type(2)');

    await worker.evaluate(async () => {
      usage = { ...usage, gtxDay: dayKey(), gtxDaily: 212, gtxTimestamps: Array.from({ length: 31 }, (_, i) => Date.now() - (31 - i) * 60000),
        officialDay: dayKey(), officialDailyChars: 8420, officialMonth: billingMonthKey(), officialMonthlyChars: 96300 };
      await saveUsage();
    });
    await tab('usage');
    await page.click('#test-local button');
    await page.waitForFunction(() => document.querySelector('#test-local .result').textContent.includes('Hello'));
    await shot(page, 'tests', '#diagnostics', { pad: 12, to: '#test-local' });
    await shot(page, 'usage', '#meters');
    await page.click('#why summary');
    await page.fill('#sample-text', 'bonjour');
    await page.click('#check-sample');
    await page.waitForFunction(() => document.querySelector('#sample-feedback').textContent.includes('Languages I read'));
    await shot(page, 'checker', '#why', { pad: 14 });

    await context.route('https://www.twitch.tv/**', (route) => route.fulfill({ contentType: 'text/html', body: chatPage }));
    const chat = await context.newPage();
    await chat.setViewportSize({ width: 600, height: 346 });
    await chat.goto('https://www.twitch.tv/example_streamer');
    await chat.waitForFunction((count) => document.querySelectorAll('.pink-translation').length === count, LINES.filter((line) => line[3]).length);
    const quick = await context.newPage();
    await quick.setViewportSize({ width: 350, height: 600 });
    await chat.bringToFront();
    await quick.goto(url.replace('popup.html', 'quick.html'));
    await quick.waitForSelector('#controls:visible');
    await quick.waitForSelector('#status-group:visible');
    await shot(quick, 'toolbar', 'body');
    await quick.close();
    await chat.locator('.pink-translation').nth(1).click();
    await chat.fill('.ggtranslate-correction textarea', 'Wow, that last play was unreal');
    await shot(chat, 'correct', 'main');
    await chat.getByRole('button', { name: 'Cancel' }).click();
    // French is one of the languages this reader knows, so the line stays as it is until they ask.
    await chat.evaluate(() => {
      const line = document.querySelector('.chat-line__message:last-child'), extra = line.cloneNode(true);
      extra.dataset.aUser = 'petit_lapin';
      extra.querySelector('.chat-author__display-name').textContent = 'petit_lapin';
      extra.querySelector('.text-fragment').textContent = 'Bonne chance pour la finale ce soir !';
      line.replaceWith(extra);
    });
    await chat.waitForTimeout(1500);
    await chat.locator('.chat-line__message:last-child .text-fragment').hover();
    await chat.waitForSelector('.ggtranslate-ask');
    await shot(chat, 'ask', 'main');
    await chat.mouse.move(0, 0);

    await worker.evaluate(() => chrome.storage.sync.set({ layout: 'below', languageBadge: true, composeEnabled: true, composeLanguage: 'ja' }));
    await chat.waitForFunction(() => document.querySelectorAll('.gg-below .gg-language').length > 3);
    await chat.addStyleTag({ content: 'main{height:auto!important}' });
    await shot(chat, 'below', 'main');
    await chat.evaluate(() => {
      document.querySelectorAll('.chat-line__message').forEach((line, i) => { if (i > 2) line.remove(); });
      document.body.insertAdjacentHTML('beforeend', '<div class="chat-input"><div data-a-target="chat-input" data-slate-editor="true"><span data-slate-string="true"></span></div></div>');
    });
    await chat.waitForSelector('.ggtranslate-compose');
    await chat.evaluate(() => { document.querySelector('[data-slate-string]').textContent = 'hello everyone, great stream today!'; });
    await chat.waitForSelector('.gg-preview[data-state=ready]');
    await shot(chat, 'typing', 'body');

    // The picture shown when the website is shared.
    const icon = fs.readFileSync(path.join(root, 'icons', 'icon128.png')).toString('base64');
    const card = await context.newPage();
    await card.setViewportSize({ width: 640, height: 320 });
    await card.setContent(`<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;padding:44px 48px;background:#18181b;color:#fff;font-family:"Segoe UI",system-ui,sans-serif}
      div{display:flex;align-items:center;gap:14px;font-size:38px;font-weight:700;letter-spacing:-1.2px} img{width:60px} p{margin:34px 0 0;font-size:29px;line-height:1.35} em{font-style:normal;font-weight:700;color:#ff75b8;display:block}
      small{display:block;margin-top:24px;font-size:18px;color:#b1afbe}</style><div><img src="data:image/png;base64,${icon}" alt="">GGTranslate</div>
      <p>今日の配信、最高！<em>(Best stream today!)</em></p><small>Read Twitch chat in your own language</small>`);
    await card.screenshot({ path: path.join(root, 'docs', 'images', 'social.png') });
    console.log(fs.readdirSync(folder).map((name) => `${name} ${Math.round(fs.statSync(path.join(folder, name)).size / 1024)} KB`).join(', '));
  } finally {
    await context.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
