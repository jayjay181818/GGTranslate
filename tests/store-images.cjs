// Draws the pictures for the README and the Chrome Web Store from the real extension.
// The people, messages and answers are invented, and nothing is sent online.
// node tests/store-images.cjs
const { launch, root } = require('./browser-fixture.cjs');
const { createServer } = require('node:http');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(root, 'docs', 'images');
const LINES = [
  ['mochi_cat', '#ff9d5c', '初見です！配信楽しいですね', 'First time here! This stream is fun'],
  ['RioPlays', '#5cd6a9', 'gg that was so close'],
  ['haneul_02', '#7fb2ff', '와 방금 플레이 진짜 미쳤다', 'Wow, that last play was insane'],
  ['lucia_vlc', '#f58ad1', '¿A qué hora empieza el torneo mañana?', 'What time does the tournament start tomorrow?'],
  ['north_wolf', '#d7c85c', 'Удачи в финальном бою, ты справишься', 'Good luck in the final fight, you’ve got this'],
  ['MoonlitFox', '#a99bff', 'save the potion for phase two'],
  ['tanuki_p', '#ff8585', '今のボス、動き速すぎない？', 'Isn’t that boss moving way too fast?'],
  ['clara_bzh', '#6fd3e8', 'Je regarde depuis le début, quel niveau !', 'I’ve been watching from the start, what skill!']
];
const answers = new Map(LINES.filter((line) => line[3]).map(([, , text, answer]) => [text, answer]));

const chatPage = (title, text) => `<!DOCTYPE html><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;width:1280px;height:800px;overflow:hidden;display:grid;grid-template-columns:480px 1fr;gap:56px;
    align-items:center;padding:56px 64px;background:#101014;color:#f6f4fb;font:400 21px/1.5 "Segoe UI",system-ui,sans-serif}
  h1{font-size:50px;line-height:1.12;letter-spacing:-1.6px;margin:0 0 22px;font-weight:700} p{margin:0;color:#c3c0ce}
  main{background:#18181b;border:1px solid #303039;border-radius:18px;padding:22px 10px;font-size:18px;line-height:1.5}
  header{color:#b1afbe;font-size:15px;font-weight:600;padding:0 18px 14px;border-bottom:1px solid #303039;margin-bottom:10px}
  .chat-line__message{padding:8px 18px} .chat-line__message b{font-weight:700}
</style><div><h1>${title}</h1><p>${text}</p></div>
<main><header>Stream chat</header><div class="chat-scrollable-area__message-container">${LINES.map(([name, colour, line]) =>
    `<div class="chat-line__message" data-a-user="${name}"><b class="chat-author__display-name" style="color:${colour}">${name}</b>: ` +
    `<span data-a-target="chat-line-message-body"><span class="text-fragment">${line}</span></span></div>`).join('')}</div></main>`;

const icon = fs.readFileSync(path.join(root, 'icons', 'icon128.png')).toString('base64');
const promo = `<!DOCTYPE html><meta charset="utf-8"><style>*{box-sizing:border-box}
  body{margin:0;width:440px;height:280px;overflow:hidden;background:#1b1420;color:#fff;font-family:"Segoe UI",system-ui,sans-serif;padding:34px 36px}
  div{display:flex;align-items:center;gap:14px;font-size:37px;font-weight:700;letter-spacing:-1.2px} img{width:66px;height:66px}
  p{margin:22px 0 0;font-size:25px;line-height:1.35} p+p{margin-top:2px;color:#ff75b8;font-weight:700}
  small{display:block;margin-top:22px;font-size:17px;color:#cbc4d2}</style>
  <div><img src="data:image/png;base64,${icon}" alt="">GGTranslate</div><p>今日の配信、最高！</p><p>(Best stream today!)</p><small>Live chat translation</small>`;

(async () => {
  fs.mkdirSync(folder, { recursive: true });
  const server = createServer(async (request, response) => {
    let input = '';
    for await (const chunk of request) input += chunk;
    const text = JSON.parse(input).messages.at(-1).content;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content: answers.get(text) || text } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { context, page, worker, url } = await launch('chrome');
  const size = { width: 1280, height: 800 };
  const shot = (target, name) => target.screenshot({ path: path.join(folder, name + '.png'), animations: 'disabled' });
  try {
    // Wait for the new installation to finish choosing its engines.
    let welcome;
    while (!(welcome = context.pages().find((tab) => tab !== page && tab.url() === url))) await new Promise((done) => setTimeout(done, 100));
    await welcome.setViewportSize(size);
    await welcome.click('#agree');
    await welcome.waitForSelector('#welcome:visible');
    await welcome.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
    await shot(welcome, '4-on-device');
    await welcome.close();

    await page.setViewportSize(size);
    await page.goto(url);
    await page.waitForFunction(() => !document.getElementById('save').disabled);
    await page.click('nav [data-page=engines]');
    for (const engine of ['offline', 'local']) {
      await page.selectOption('#add-choice', engine);
      await page.click('#add-engine');
    }
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Move Local LLM up' }).click();
    await page.fill('#localUrl', `http://127.0.0.1:${server.address().port}/v1/chat/completions`);
    await page.click('#save');
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Settings saved');
    await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
    await shot(page, '2-engines');
    await page.click('nav [data-page=chat]');
    await page.fill('#channels', 'example_channel');
    await page.fill('#ignoredUsers', 'Nightbot\nStreamElements');
    await page.check('#slangEnabled');
    await page.click('#save');
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Settings saved');
    await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
    await shot(page, '5-chat-rules');

    let body;
    await context.route('https://www.twitch.tv/**', (route) => route.fulfill({ contentType: 'text/html', body }));
    const chat = await context.newPage();
    await chat.setViewportSize(size);
    const open = async (title, text) => {
      body = chatPage(title, text);
      await chat.goto('https://www.twitch.tv/fixture');
      await chat.waitForFunction((count) => document.querySelectorAll('.pink-translation').length === count, answers.size, { timeout: 15000 });
    };
    await open('Read chat in your own language', 'Translations appear beside each message, in live chat and replays on Twitch.');
    await shot(chat, '1-chat');
    await open('Click to correct', 'Fix a translation once. The same message uses your version from then on.');
    await chat.locator('.pink-translation').nth(1).click();
    await chat.fill('.ggtranslate-correction textarea', 'Wow, that last play was unreal');
    await shot(chat, '3-correct');

    await chat.unroute('**').catch(() => {});
    const tile = await context.newPage();
    await tile.setViewportSize({ width: 440, height: 280 });
    await tile.setContent(promo);
    await shot(tile, 'promo-440x280');
    console.log(fs.readdirSync(folder).join(', '));
  } finally {
    await context.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
