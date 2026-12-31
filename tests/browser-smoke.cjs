// Usage with Playwright Core installed outside the extension:
// node tests/browser-smoke.cjs helium chrome
const { launch, output, root, SLOW } = require('./browser-fixture.cjs');
const { createHelper } = require('../tools/deepl-helper.cjs');
const { once } = require('node:events');
const { createServer } = require('node:http');
const assert = require('node:assert/strict');
const path = require('node:path');

const live = (text, name = 'viewer') => `<div class="chat-line__message" data-a-user="${name}">
  <strong class="chat-author__display-name">${name}</strong>
  <span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span><a href="#">link</a></span>
</div>`;
const replay = (text) => `<li class="vod-message"><div class="video-chat__message">
  <span data-a-target="chat-message-text">${text}</span></div></li>`;
const seven = (text) => `<div class="seventv-message"><span class="seventv-user-message">
  <span class="seventv-chat-user-username">配信者 (broadcaster)</span>
  <span class="seventv-chat-message-body"><span class="text-token">${text}</span><span class="emote-token">LOL</span></span>
</span></div>`;
// Copied from Mod View and Stream Manager in December 2026, without Twitch's
// generated class names. Messages AutoMod is holding are in a panel of their own.
const staff = (text) => `<div class="chat-line__message" data-room="fixture" data-user="viewer">
  <div class="chat-line__message-highlight"></div><div class="chat-line__message-container">
  <span class="chat-line__message--badges"></span><span class="chat-line__username" role="button"><span class="chat-author__display-name">viewer</span></span>
  <span>: </span><span><span class="text-fragment" data-a-target="chat-message-text">${text}</span></span></div></div>`;
const style = `<style>body{font:16px/2.2 system-ui;background:#18181b;color:#eee;padding:24px}
  .chat-line__message strong,.seventv-chat-user-username{color:#a889ff;margin-right:8px}
  a,.emote-token{display:none}</style>`;

// Twitch's box keeps its own copy of the text and draws the page from it. Text
// that is only changed on the page is lost, so a paste has to reach the editor.
function addChatBox() {
  document.body.insertAdjacentHTML('beforeend', `<div id="live-channel-stream-information"><a class="tw-tag" data-a-target="한국어" href="/directory/all/tags/x">x</a></div>
    <div class="chat-input"><div data-a-target="chat-input" data-slate-editor="true" contenteditable="true" role="textbox"></div></div>`);
  const box = document.querySelector('[data-a-target="chat-input"]');
  const editor = window.editor = { text: '', sent: [] };
  const draw = () => {
    const string = document.createElement('span');
    string.dataset.slateString = 'true';
    string.textContent = editor.text;
    box.replaceChildren(string);
    getSelection().selectAllChildren(string);
    getSelection().collapseToEnd();
  };
  const all = () => String(getSelection()).trim() === editor.text.trim();
  box.addEventListener('beforeinput', (event) => {
    event.preventDefault();
    if (event.inputType === 'insertText') editor.text = (editor.text && all() ? '' : editor.text) + event.data;
    if (event.inputType.startsWith('delete')) editor.text = all() ? '' : editor.text.slice(0, -1);
    draw();
  });
  box.addEventListener('paste', (event) => {
    event.preventDefault();
    editor.text = (all() ? '' : editor.text) + event.clipboardData.getData('text/plain');
    draw();
  });
  box.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); editor.sent.push(editor.text); } });
  draw();
}

async function check(name) {
  const sent = [];
  const prompts = [];
  let thinking = false;
  let refuse = false;
  const server = createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/v1/models') {
      return response.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ data: [{ id: 'fixture' }, { id: 'translategemma:fixture' }] }));
    }
    if (request.method !== 'POST') return response.writeHead(405).end();
    let input = '';
    for await (const chunk of request) input += chunk;
    if (refuse && request.headers.origin?.startsWith('chrome-extension://')) return response.writeHead(403).end();
    const body = JSON.parse(input);
    if (!body.messages) return response.writeHead(400).end();
    const text = body.messages.at(-1).content;
    sent.push(text);
    prompts.push(body.messages[0].content);
    const wait = text === '遅い' ? 350 : text === '長い' ? 40000 : 0;
    setTimeout(() => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content: (text === 'hello friends again' ? '친구들 다시 안녕' : 'Result ' + text), ...(thinking && { reasoning_content: 'hmm' }) } }] }));
    }, wait);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const local = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions';
  let fixture, relay;
  const screenshot = (page, title) => page.screenshot({ path: path.join(output, name + '-' + title + '.png'), fullPage: true });
  try {
    fixture = await launch(name, process.env.GGT_EXTENSION || root);
    const { context, page, worker, url, errors } = fixture;
    const tab = (key) => page.locator(`nav button[data-page="${key}"]`).click();
    async function save() {
      await page.click('#save');
      await page.waitForFunction(() => document.querySelector('#status').textContent === 'Settings saved' ||
        !document.querySelector('#notice').hidden);
      assert.equal(await page.isVisible('#notice'), false, await page.textContent('#notice'));
    }
    // A new installation opens settings by itself, with the first engine chosen for this browser.
    const isWelcome = (p) => p !== page && p.url() === url;
    const welcome = context.pages().find(isWelcome) || await context.waitForEvent('page', { predicate: async (p) => {
      await p.waitForURL(url, { timeout: 5000 * SLOW }).catch(() => {});
      return isWelcome(p);
    }, timeout: 20000 * SLOW });
    await welcome.waitForSelector('#consent:visible', { timeout: 10000 * SLOW });
    await welcome.waitForFunction(() => !document.getElementById('options').disabled);
    const onDevice = name === 'chrome';
    assert.deepEqual(await welcome.locator('#ranks .name button').allTextContents(),
      [...(onDevice ? ['On-device translator'] : []), 'Free Google', 'Google Cloud']);
    // Nothing may go online until someone agrees, and either answer can be changed.
    const tryGoogle = () => welcome.evaluate(() => chrome.runtime.sendMessage({ type: 'engine_test', engine: 'gtx', source: 'ja' }));
    assert.match(await welcome.textContent('#consent'), /chat messages is sent to Google to be translated.*Nothing is sent online unless you agree/s);
    assert.equal(await welcome.evaluate(() => chrome.storage.local.get('onlineAllowed').then((s) => 'onlineAllowed' in s)), false);
    assert.equal((await tryGoogle()).error, 'Free Google: needs your agreement');
    assert.match(await welcome.locator('#ranks').textContent(), /Free GoogleNeeds your agreement/);
    assert.match(await welcome.textContent('footer'), /not affiliated with.*Twitch or Google.*Privacy policy/s);
    await screenshot(welcome, 'consent');
    for (const link of ['Report a problem', 'Suggest a feature', 'Rate GGTranslate']) assert.ok(await welcome.getByRole('link', { name: link }).isVisible());
    for (const width of [320, 390, 768, 1240]) {
      await welcome.setViewportSize({ width, height: 910 });
      assert.equal(await welcome.evaluate(() => document.documentElement.scrollWidth), width, name + ' overflow on the question');
    }
    await welcome.click('#decline');
    await welcome.waitForSelector('#welcome:visible');
    assert.match(await welcome.textContent('#consent-title'), /is off on this computer/);
    assert.equal(await welcome.isVisible('#decline'), false);
    assert.equal((await tryGoogle()).error, 'Free Google: online translation is off');
    await screenshot(welcome, 'declined');
    await welcome.reload();
    await welcome.waitForFunction(() => !document.getElementById('options').disabled);
    assert.match(await welcome.textContent('#route'), /Free Google \(off\)/);
    assert.match(await welcome.textContent('#offline-warning'), /No engine can translate yet/);
    assert.ok(await welcome.isDisabled('#save'), 'nothing was changed yet');
    await welcome.locator('nav button[data-page="engines"]').click();
    // What would be sent, and to whom, is shown again before anyone can change their mind.
    assert.equal(await welcome.isVisible('#agree'), false);
    await welcome.click('#consent-open');
    assert.match(await welcome.textContent('#consent-to'), /^Google$/);
    // An engine being added counts, and so does a saved one that was only taken out of the list.
    await welcome.selectOption('#add-choice', 'azure');
    await welcome.click('#add-engine');
    for (const engine of ['Free Google', 'Google Cloud']) await welcome.getByRole('button', { name: 'Remove ' + engine }).click();
    assert.match(await welcome.textContent('#consent-to'), /^Google and Microsoft$/);
    // A service saved in another tab meanwhile is named too, and an answer given just before that doesn't count.
    await welcome.evaluate(() => { globalThis.keepRefresh = refreshPage; refreshPage = async () => {}; });
    await welcome.evaluate(() => chrome.storage.sync.set({ priority4: 'deepl' }));
    await welcome.evaluate(() => { refreshPage = keepRefresh; });
    await welcome.click('#agree');
    await welcome.waitForFunction(() => /DeepL/.test(document.querySelector('#consent-to').textContent));
    assert.match(await welcome.textContent('#notice'), /list of services has changed/);
    assert.equal(await welcome.evaluate(() => chrome.storage.local.get('onlineAllowed').then((s) => s.onlineAllowed)), false);
    await welcome.evaluate(() => chrome.storage.sync.remove('priority4'));
    welcome.once('dialog', (dialog) => dialog.accept());
    await welcome.reload();
    await welcome.waitForFunction(() => !document.getElementById('options').disabled);
    await welcome.locator('nav button[data-page="engines"]').click();
    await welcome.click('#consent-open');
    await welcome.click('#agree');
    await welcome.waitForSelector('#consent', { state: 'hidden' });
    assert.match(await welcome.textContent('#welcome-title'), /is on/);
    assert.equal(await welcome.evaluate(() => chrome.storage.local.get('onlineAllowed').then((s) => s.onlineAllowed)), true);
    assert.doesNotMatch((await tryGoogle()).error, /agreement|off/);
    await screenshot(welcome, 'welcome');
    await welcome.click('#welcome-go');
    assert.ok(await welcome.locator(onDevice ? '#prepare' : '#offline-search').evaluate((node) => {
      const { top, bottom } = node.getBoundingClientRect();
      return top > 0 && bottom < innerHeight;
    }));
    await welcome.close();

    await page.goto(url);
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    if (onDevice) {
      assert.match(await page.textContent('#route'), /^On-device translator \(needs a language\) → Free Google/);
      await tab('engines');
      await page.getByRole('button', { name: 'Remove On-device translator' }).click();
      await tab('translation');
    }
    console.log(name, await page.evaluate(() => chrome.runtime.getManifest().version), 'ready');
    // Browsers cut a toolbar menu off at 600 pixels. browser-menu.cjs measures the tallest usual
    // one in every language. This is one without a channel.
    const fresh = await context.newPage();
    await fresh.setViewportSize({ width: 380, height: 600 });
    await fresh.goto(url.replace('popup.html', 'quick.html'));
    await fresh.waitForSelector('#status-group:visible');
    await fresh.waitForFunction(() => !document.querySelector('#everywhere').disabled && document.querySelector('#route').textContent);
    const tall = await fresh.evaluate((engines) => {
      document.querySelector('#feedback').textContent = '';
      for (const id of ['controls', 'compose-row']) document.getElementById(id).hidden = false;
      document.querySelector('#login').textContent = 'Translate #a_channel_with_25_letters';
      document.querySelector('#route').innerHTML = 'Ready · Free Google · 99 of 99 requests left this hour<small>Prepare a language in settings to translate on this device.</small>';
      document.querySelector('#engines').innerHTML = engines.map((name) => `<li>${name}</li>`).join('');
      return document.documentElement.scrollHeight;
    }, ['On-device translator', 'Free Google', 'Google Cloud', 'Local LLM']);
    await screenshot(fresh, 'toolbar-tall');
    assert.ok(tall <= 600, `the toolbar menu is ${tall} pixels tall`);
    await fresh.close();
    await screenshot(page, 'home');
    assert.equal(await page.inputValue('#targetLanguage'), 'en');
    assert.equal(await page.isChecked('#offlineOnly'), false);
    if (name === 'helium') assert.match(await page.textContent('#browser-state'), /Unavailable/);
    if (name === 'chrome') assert.match(await page.textContent('#browser-state'), /device/);
    await page.check('#detectLatin');
    await tab('engines');
    await page.click('#config-offline summary');
    const search = page.getByRole('searchbox', { name: 'Search offline languages' });
    const results = page.locator('#offline-packs .row:visible');
    const beforeSearch = await page.textContent('#status');
    assert.equal(await results.count(), 42);
    assert.equal(await page.textContent('#offline-count'), '44');
    assert.equal(await page.textContent('#offline-state'), '0 of 42 packs installed');
    for (const [query, code, mb] of [['Svenska', 'sv', 15], ['nb', 'no', 16], ['bokmal', 'no', 16],
      ['Danish', 'da', 15], ['romana', 'ro', 15], ['ROMÂNĂ', 'ro', 15], ['nynorsk', 'nn', 11],
      ['azeri', 'az', 15], ['azərbaycan', 'az', 15], ['shqip', 'sq', 15], ['беларуская', 'be', 25],
      ['Català', 'ca', 25], ['euskara', 'eu', 26], ['galego', 'gl', 26], ['islenska', 'is', 26],
      ...['bosanski', 'hrvatski', 'српски', 'srpski', 'bs', 'hr', 'sr'].map((word) => [word, 'hbs', 26])]) {
      await search.fill(query);
      assert.equal(await results.count(), 1, query);
      assert.equal(await results.locator('button').getAttribute('id'), 'offline-' + code);
      assert.equal(await results.locator('small').textContent(), mb + ' MB download');
    }
    await search.fill('Norsk');
    assert.deepEqual(await results.locator('strong').allTextContents(), ['Norwegian Bokmål', 'Norwegian Nynorsk']);
    await search.fill('beta');
    assert.deepEqual(await results.locator('strong').allTextContents(), ['Azerbaijani', 'Norwegian Nynorsk']);
    assert.deepEqual(await results.locator('.pack-beta').allTextContents(), ['Beta', 'Beta']);
    await search.fill('not a language');
    assert.ok(await page.isVisible('#offline-empty'));
    await search.press('Escape');
    assert.equal(await search.inputValue(), '');
    assert.equal(await results.count(), 42);
    await page.check('#offline-installed');
    assert.equal(await results.count(), 0);
    assert.match(await page.textContent('#offline-empty'), /installed packs/);
    await page.uncheck('#offline-installed');
    assert.equal(await page.textContent('#status'), beforeSearch);
    // Simulate a pending permission prompt. Filtering must leave Cancel
    // reachable, and an approval after Cancel must not start a download.
    await page.evaluate(() => {
      const { request, remove } = chrome.permissions;
      window.packPrompt = {
        granted: false,
        restore: () => Object.assign(chrome.permissions, { request, remove })
      };
      chrome.permissions.request = () => new Promise((resolve) => {
        packPrompt.approve = () => { packPrompt.granted = true; resolve(true); };
      });
      chrome.permissions.remove = async () => { packPrompt.granted = false; return true; };
    });
    let packRequests = 0;
    await page.route('https://storage.googleapis.com/**', (route) => {
      packRequests++;
      return route.abort();
    });
    await search.fill('dansk');
    await page.click('#offline-da');
    await search.fill('swedish');
    await page.getByRole('button', { name: 'Cancel Danish download' }).click();
    await page.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('cancelled'));
    await page.evaluate(() => packPrompt.approve());
    await page.waitForFunction(() => !packPrompt.granted);
    await page.evaluate(() => { packPrompt.restore(); delete window.packPrompt; });
    await page.unroute('https://storage.googleapis.com/**');
    assert.equal(packRequests, 0);
    assert.equal(await results.count(), 1);
    await search.fill('');
    await page.click('#config-offline summary');
    await tab('translation');
    await page.check('#offlineOnly');
    await page.click('#skip-details summary');
    await page.check('#language-list input[value="fr"]');
    await page.click('#skip-details summary');
    assert.ok(await page.isVisible('#offline-warning'));
    await page.click('[data-go=engines]');
    await page.click('#config-offline summary');
    assert.equal(await page.isDisabled('#offline-ja'), true);
    assert.equal(await page.locator('#offline-packs button:disabled').count(), 42);
    assert.match(await page.textContent('#offline-note'), /Local only/);
    // Start the real engine under the extension's own security policy.
    assert.deepEqual(await worker.evaluate(() => translateOffline([{ source: 'ja', text: 'test' }], new AbortController().signal)),
      [{ error: 'language pack missing, download it again' }]);
    await page.selectOption('#add-choice', 'local');
    await page.click('#add-engine');
    await page.selectOption('#busyEngine', 'local');
    await page.click('#lm-studio');
    assert.equal(await page.inputValue('#localUrl'), 'http://127.0.0.1:1234/v1/chat/completions');
    await page.click('#ollama');
    assert.equal(await page.inputValue('#localUrl'), 'http://127.0.0.1:11434/v1/chat/completions');
    // The cursor has to stay in the box while someone types.
    await page.click('#localUrl');
    await page.keyboard.press('Control+a');
    await page.keyboard.type(local);
    assert.equal(await page.inputValue('#localUrl'), local);
    // Ollama refuses extensions until it is told to allow this one.
    refuse = true;
    await page.click('#list-models');
    await page.waitForFunction(() => document.querySelector('#model-result').textContent.includes('refuses browser extensions'));
    assert.equal(await page.textContent('#model-result code'), 'OLLAMA_ORIGINS=chrome-extension://' + new URL(url).hostname);
    refuse = false;
    await page.click('#list-models');
    await page.waitForSelector('#local-models:visible');
    await page.selectOption('#local-models', 'translategemma:fixture');
    assert.equal(await page.inputValue('#localPreset'), 'translategemma');
    await page.selectOption('#local-models', 'fixture');
    assert.equal(await page.inputValue('#localModel'), 'fixture');
    assert.equal(await page.inputValue('#localPreset'), 'chat');
    const standard = await page.inputValue('#localPrompt');
    assert.ok(await page.isDisabled('#restore-prompt'));
    await page.fill('#localPrompt', 'Mine');
    await page.click('#restore-prompt');
    assert.equal(await page.inputValue('#localPrompt'), standard);
    assert.ok(await page.isDisabled('#restore-prompt'));
    await save();
    const backup = await page.evaluate(async () => ({
      local: (await chrome.storage.local.get('busyEngine')).busyEngine,
      sync: (await chrome.storage.sync.get('busyEngine')).busyEngine
    }));
    assert.equal(backup.local, 'local');
    assert.equal(backup.sync, undefined);
    await page.reload();
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    await tab('engines');
    assert.equal(await page.inputValue('#busyEngine'), 'local');
    await page.locator('#config-local summary').click();
    await page.getByRole('button', { name: 'Move Local LLM up' }).press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Move Local LLM up');
    await page.keyboard.press('Enter');
    // It can't go higher, so the other arrow is next.
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Move Local LLM down');
    await screenshot(page, 'order');
    assert.equal(await page.inputValue('#busyEngine'), '');
    await tab('chat');
    await page.fill('#channels', 'blocked');
    await page.fill('#ignoredUsers', '@nightbot');
    await page.check('#slangEnabled');
    await save();
    const initial = await page.evaluate(async () => ({
      saved: await chrome.storage.sync.get(['priority1', 'offlineOnly', 'skippedLanguages', 'color']),
      local: await chrome.storage.local.get('offlineOnly')
    }));
    assert.deepEqual(initial, { saved: { priority1: 'local', skippedLanguages: 'fr' }, local: { offlineOnly: true } });
    await page.reload();
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    assert.ok(await page.isChecked('#offlineOnly'));
    await tab('usage');
    await page.locator('#why summary').click();
    for (const [example, label] of [['bonjour', 'Languages I read'], ['!song こんにちは', 'command'], ['8888', 'applause'], ['Hallo Welt', 'German']]) {
      await page.fill('#sample-text', example);
      await page.click('#check-sample');
      await page.waitForFunction((value) => document.querySelector('#sample-feedback').textContent.includes(value), label);
    }
    assert.deepEqual(sent, []);
    await page.click('#test-local button');
    await page.waitForFunction(() => document.querySelector('#test-local .result').textContent.includes('Result'));
    assert.equal(await page.isDisabled('#test-gtx button'), true);
    assert.deepEqual(sent, ['こんにちは']);
    assert.doesNotMatch(await page.textContent('#test-local .result'), /thinks/);
    thinking = true;
    await page.click('#test-local button');
    await page.waitForFunction(() => document.querySelector('#test-local .result').textContent.includes('thinks before it answers'));
    thinking = false;
    await screenshot(page, 'diagnostics');
    sent.length = 0;

    let chat, served = false;
    await context.route('https://www.twitch.tv/**', (route) => {
      served = true;
      return route.fulfill({
      contentType: 'text/html',
      body: `<!DOCTYPE html><meta charset="utf-8">${style}<a data-a-target="stream-game-link" href="/directory/category/apex-legends">Apex Legends</a><main class="chat-scrollable-area__message-container">${
        [live('hola amigos'), live('草'), live('こんにちは'), live('hello friends'), live('bonjour tout le monde'),
          live('안녕', 'Nightbot'), live('8888'), live('nice play today'), live('こんにちは')].join('')
      }</main>`
      });
    });
    // A new Helium tab can navigate itself to about:blank before the fixture
    // has even been requested. Only replace an empty, unserved tab.
    for (let attempt = 0; attempt < 3; attempt++) {
      chat = await context.newPage();
      chat.setDefaultTimeout(5000 * SLOW);
      chat.on('pageerror', (e) => errors.push(e.message));
      try {
        await chat.goto('https://www.twitch.tv/fixture');
        break;
      } catch (error) {
        if (name !== 'helium' || served || chat.url() !== 'about:blank' || !/ERR_ABORTED|interrupted by another navigation/.test(error.message)) throw error;
        await chat.close();
      }
    }
    assert.ok(served, 'The synthetic Twitch chat document was not requested');
    await chat.waitForFunction(() => document.querySelectorAll('.pink-translation').length === 5);
    assert.deepEqual(sent.sort(), ['hola amigos', 'こんにちは'].sort());
    const texts = await chat.locator('.pink-translation').allTextContents();
    assert.deepEqual(texts, [' (Result hola amigos)', ' (lol)', ' (Result こんにちは)', ' (applause)', ' (Result こんにちは)']);
    assert.equal(await chat.locator('iframe').count(), 0);
    await screenshot(chat, 'live');
    const callsBeforeStyle = sent.length;
    await tab('translation');
    await page.check('#showEngine');
    await page.fill('#color', '#96f9bd');
    await save();
    await chat.waitForFunction(() => document.querySelectorAll('.gg-show-engine').length === 5);
    assert.equal(await chat.locator('.gg-show-engine').first().evaluate((span) => getComputedStyle(span).color), 'rgb(150, 249, 189)');
    assert.match(await chat.locator('.gg-show-engine').first().evaluate((span) => getComputedStyle(span, '::after').content), /Local LLM/);
    assert.equal(sent.length, callsBeforeStyle);
    assert.match(prompts.at(-1), /showing Apex Legends, .*漁夫 = third party/);

    // Correct a translation in chat. Only its own rows change, nothing is sent
    // again, and the open settings page picks the entry up.
    await chat.evaluate(() => {
      window.keys = [];
      document.addEventListener('keydown', (event) => window.keys.push(event.key));
    });
    await chat.getByText('(Result こんにちは)', { exact: true }).first().click();
    assert.equal(await chat.inputValue('.ggtranslate-correction textarea'), 'Result こんにちは');
    await screenshot(chat, 'correction');
    const panel = await chat.locator('.ggtranslate-correction').boundingBox();
    assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= chat.viewportSize().width && panel.y + panel.height <= chat.viewportSize().height);
    await chat.keyboard.press('Escape');
    assert.equal(await chat.locator('.ggtranslate-correction').count(), 0);
    await chat.getByText('(Result こんにちは)', { exact: true }).last().click();
    await chat.keyboard.type('Hi there!');
    await chat.keyboard.press('Enter');
    await chat.waitForFunction(() => document.querySelectorAll('.pink-translation').length === 5 &&
      [...document.querySelectorAll('.pink-translation')].filter((node) => node.textContent === ' (Hi there!)').length === 2);
    assert.equal(await chat.locator('.ggtranslate-correction').count(), 0);
    assert.deepEqual(await chat.evaluate(() => window.keys), []);
    assert.equal(sent.length, callsBeforeStyle);
    await page.waitForFunction(() => document.querySelector('#slangDictionary').value.endsWith('\nこんにちは = Hi there!'));
    await tab('chat');
    await page.fill('#ignoredUsers', '@nightbot, @other');
    await save();
    assert.match(await page.evaluate(() => chrome.storage.sync.get('slangDictionary').then((s) => s.slangDictionary)), /こんにちは = Hi there!$/);
    // An entry added while the same list is being edited is never overwritten.
    await page.locator('#slangDictionary').press('End');
    await page.fill('#slangDictionary', 'mine = yes');
    await worker.evaluate(() => chrome.storage.sync.get('slangDictionary').then((s) =>
      chrome.storage.sync.set({ slangDictionary: s.slangDictionary + '\nboa = nice' })));
    await page.click('#save');
    await page.waitForSelector('#notice:visible');
    assert.match(await page.textContent('#notice'), /dictionary entries changed elsewhere/);
    page.once('dialog', (dialog) => dialog.accept());
    await page.reload();
    await page.waitForFunction(() => !document.getElementById('options').disabled);
    assert.match(await page.inputValue('#slangDictionary'), /Hi there!\nboa = nice$/);
    const burst = live('hello 친구') + live('gg').repeat(12);
    await chat.evaluate((rows) => document.querySelector('main').insertAdjacentHTML('beforeend', rows), burst);
    await chat.getByText('(Result hello 친구)', { exact: true }).waitFor();
    const channel = await page.evaluate(async () => {
      const [twitch] = (await chrome.tabs.query({})).filter((tab) => tab.id !== undefined && !tab.url?.startsWith('chrome-extension:'));
      return chrome.tabs.sendMessage(twitch.id, { type: 'get_channel' });
    });
    assert.equal(channel.channel, 'fixture');
    await chat.bringToFront();
    await worker.evaluate(() => chrome.action.openPopup());
    assert.ok(await worker.evaluate(async () => (await chrome.runtime.getContexts({contextTypes: ['POPUP']}))
      .some((c) => c.documentUrl === chrome.runtime.getURL('quick.html'))));
    // The headless toolbar surface is not a Playwright page. Load the same
    // document in an inactive tab while the synthetic Twitch tab stays active.
    const quick = await context.newPage();
    quick.setDefaultTimeout(5000 * SLOW);
    await quick.setViewportSize({ width: 380, height: 600 });
    await chat.bringToFront();
    await quick.goto(url.replace('popup.html', 'quick.html'));
    await quick.waitForSelector('#controls:visible', { timeout: 5000 * SLOW });
    assert.equal(await quick.textContent('#login'), 'Translate #fixture');
    await quick.uncheck('#channel');
    await page.waitForFunction(() => document.querySelector('#channels').value.includes('fixture'));
    await quick.check('#channel');
    await page.waitForFunction(() => !document.querySelector('#channels').value.includes('fixture'));
    // Languages can be found by either name, and picked without a mouse.
    // The menu locks for a moment while a change is saved.
    const saved = () => quick.waitForFunction(() => !document.querySelector('#everywhere').disabled);
    const pick = async (id, query, name) => {
      await saved();
      await quick.click(`#${id}-button`);
      await quick.getByRole('combobox', { name: 'Search languages' }).fill(query);
      await quick.keyboard.press('Enter');
      await quick.waitForFunction(([id, name]) => document.getElementById(id + '-button').textContent.includes(name), [id, name]);
    };
    await pick('source', '日本', 'Japanese');
    await quick.waitForFunction(async () => (await chrome.storage.sync.get('sourceHints')).sourceHints?.fixture === 'ja');
    await pick('source', 'auto', 'Auto-detect');
    await quick.waitForFunction(async () => !(await chrome.storage.sync.get('sourceHints')).sourceHints?.fixture);
    await saved();
    await quick.click('#targetLanguage-button');
    assert.equal(await quick.locator('.gg-languages [role=option]').count(), 46);
    await screenshot(quick, 'languages');
    // Every search result can be reached with the arrow keys, in both columns.
    await quick.getByRole('combobox', { name: 'Search languages' }).fill('g');
    const reached = new Set();
    const found = await quick.locator('.gg-languages [role=option]:visible').count();
    for (let i = 0; i < found; i++) {
      reached.add(await quick.locator('.gg-active').textContent());
      await quick.keyboard.press('ArrowDown');
    }
    assert.ok(found > 5 && reached.size === found, `${reached.size} of ${found} languages reached`);
    await quick.keyboard.press('Escape');
    assert.equal(await quick.locator('.gg-languages').count(), 0);
    assert.equal(await quick.evaluate(() => document.activeElement.id), 'targetLanguage-button');

    // The look of finished translations changes in place. Nothing is sent again.
    const callsBeforeLook = sent.length;
    const line = chat.locator('.chat-line__message', { hasText: 'hola amigos' });
    assert.equal(await line.locator('.pink-translation').textContent(), ' (Result hola amigos)');
    await quick.locator('[name=layout][value=below]').check();
    await chat.waitForFunction(() => document.querySelectorAll('.pink-translation.gg-below').length === 6);
    assert.equal(await line.locator('.pink-translation').textContent(), 'Result hola amigos');
    await quick.check('#languageBadge');
    // "8888" is only a number, so it has no language to show.
    await chat.waitForFunction(() => document.querySelectorAll('.gg-language svg').length === 5);
    assert.equal(await line.locator('.gg-language').textContent(), 'ES');
    assert.ok(await line.getByText('hola amigos', { exact: true }).isVisible());
    await quick.uncheck('#showOriginal');
    await chat.waitForFunction(() => document.querySelectorAll('.pink-translation.gg-only').length === 6);
    assert.equal(await line.getByText('hola amigos', { exact: true }).isVisible(), false);
    assert.ok(await line.locator('strong').isVisible());
    assert.ok(await chat.getByText('nice play today').isVisible(), 'a line without a translation keeps its words');
    await screenshot(chat, 'below');
    await quick.check('#showOriginal');
    await chat.waitForFunction(() => !document.querySelector('.gg-only'));
    assert.equal(sent.length, callsBeforeLook);

    // Typing. The box stays the viewer's own: Tab only fills it, and only Enter sends.
    await chat.evaluate(addChatBox);
    const box = chat.locator('[data-a-target="chat-input"]');
    await box.click();
    await chat.keyboard.type('hello');
    await chat.waitForTimeout(1200);
    assert.equal(await chat.locator('.ggtranslate-compose').count(), 0);
    assert.equal(sent.length, callsBeforeLook, 'a draft was sent while the option is off');
    await quick.check('#composeEnabled');
    await quick.waitForSelector('#compose-row:visible');
    assert.ok(await quick.evaluate(() => document.documentElement.scrollHeight) <= 600, 'the toolbar menu does not fit');
    assert.equal(await quick.getByRole('link', { name: 'Feedback' }).getAttribute('href'), 'https://jayjay181818.github.io/GGTranslate/feedback.html');
    assert.equal(await quick.getByRole('link', { name: 'Rate' }).getAttribute('href'), 'https://chromewebstore.google.com/detail/kiohbbhbcbhlidgggckkekihlpccakgg/reviews');
    await screenshot(quick, 'toolbar');
    const shown = chat.locator('.gg-draft');
    await chat.waitForFunction(() => document.querySelector('.gg-draft')?.textContent === 'Result hello');
    assert.match(prompts.at(-1), /about to post into Korean/);
    await chat.keyboard.type(' friends');
    await chat.waitForFunction(() => document.querySelector('.gg-draft').textContent === 'Result hello friends' && document.querySelector('.gg-draft').getAttribute('role') === 'button');
    assert.equal(sent.at(-1), 'hello friends');
    await screenshot(chat, 'typing');
    await chat.evaluate(() => { window.keys = []; });
    // Enter straight after Tab must not send the text that is being replaced.
    await chat.keyboard.press('Tab');
    await chat.keyboard.press('Enter');
    await chat.waitForFunction(() => editor.text === 'Result hello friends');
    // The page may see Tab, so 7TV can complete an emote first. It must not see Enter.
    assert.deepEqual(await chat.evaluate(() => [window.keys.filter((key) => key !== 'Tab'), editor.sent]), [[], []]);
    await chat.getByRole('button', { name: 'Undo' }).click();
    await chat.waitForFunction(() => editor.text === 'hello friends');
    const callsAfterUndo = sent.length;
    // Words typed straight after Undo are kept.
    await chat.keyboard.type(' again');
    await chat.waitForFunction(() => document.querySelector('.gg-draft').textContent === '친구들 다시 안녕');
    assert.equal(sent.length, callsAfterUndo + 1);
    // Escape hides the translation, and a command is never translated.
    await chat.keyboard.press('Escape');
    assert.equal(await shown.isVisible(), false);
    await chat.keyboard.press('Control+a');
    await chat.keyboard.type('/ban someone');
    await chat.waitForTimeout(1200);
    assert.equal(sent.length, callsAfterUndo + 1);
    await chat.evaluate(() => { window.keys = []; });
    await chat.keyboard.press('Enter');
    assert.deepEqual(await chat.evaluate(() => [window.keys, editor.sent]), [['Enter'], ['/ban someone']]);
    await quick.uncheck('#composeEnabled');
    await chat.waitForFunction(() => !document.querySelector('.ggtranslate-compose'));
    await quick.locator('[name=layout][value=beside]').check();
    await quick.uncheck('#languageBadge');
    await chat.waitForFunction(() => !document.querySelector('.gg-below, .gg-language'));
    assert.equal(await line.locator('.pink-translation').textContent(), ' (Result hola amigos)');
    await quick.waitForFunction(() => Number(document.querySelector('#translated').textContent) > 0);
    await quick.click('#clear');
    await quick.waitForFunction(() => document.querySelector('#translated').textContent === '0');
    await quick.close();
    await page.evaluate((hint) => chrome.storage.session.set({ currentChannel: hint.channel }), channel);
    await tab('chat');
    await page.waitForSelector('#current-channel:visible');
    assert.equal(await page.isChecked('#channel-toggle'), true);
    await page.uncheck('#channel-toggle');
    assert.match(await page.inputValue('#channels'), /fixture/);
    await save();
    await chat.evaluate((row) => document.querySelector('main').insertAdjacentHTML('beforeend', row), live('보류'));
    assert.equal(await page.evaluate(() => chrome.storage.sync.get('channels').then((s) => s.channels.includes('fixture'))), true);
    await page.check('#channel-toggle');
    await save();
    await chat.bringToFront();
    await chat.getByText('(Result 보류)', { exact: true }).waitFor();
    assert.equal(sent.filter((s) => s === '보류').length, 1);

    // An offline outage should create one temporary notice. Repairing the
    // route should recover the most recent failures without a Twitch reload.
    await worker.evaluate(() => chrome.storage.sync.set({ priority1: 'none' }));
    await chat.evaluate((rows) => {
      window.notices = 0;
      new MutationObserver((records) => {
        for (const r of records) for (const child of r.addedNodes) {
          if (child.classList?.contains('ggtranslate-notice')) window.notices++;
        }
      }).observe(document.body, { childList: true });
      document.querySelector('main').insertAdjacentHTML('beforeend', rows);
    }, live('対象一') + live('対象二') + live('対象三'));
    await chat.locator('.ggtranslate-notice').waitFor();
    await chat.evaluate((row) => document.querySelector('main').insertAdjacentHTML('beforeend', row), live('対象四'));
    await chat.waitForFunction(() => document.querySelector('.ggtranslate-notice')?.textContent.includes('Local only'));
    await screenshot(chat, 'notice');
    await worker.evaluate(() => chrome.storage.sync.set({ priority1: 'local' }));
    await chat.getByText('(Result 対象四)', { exact: true }).waitFor();
    assert.equal(await chat.locator('.translation-failure, .ggtranslate-notice').count(), 0);
    assert.equal(sent.filter((s) => s.startsWith('対象')).length, 4);
    assert.equal(await chat.evaluate(() => window.notices), 1);

    const replace = (html, pathname) => chat.evaluate(({ html, pathname }) => {
      if (pathname) history.pushState({}, '', pathname);
      document.body.innerHTML = html;
    }, { html, pathname });
    await replace(`<main class="seventv-chat-list">${seven('こんばんは')}${seven('')}</main>`, '/popout/fixture/chat');
    await chat.locator('.seventv-chat-message-body .pink-translation').waitFor();
    await chat.evaluate(() => { document.querySelectorAll('.text-token')[1].textContent = 'おはよう'; });
    await chat.getByText('(Result おはよう)', { exact: true }).waitFor();
    await chat.evaluate(() => document.querySelector('.seventv-chat-message-body .pink-translation').remove());
    await chat.getByText('(Result こんばんは)', { exact: true }).waitFor();
    assert.equal(sent.filter((s) => s === 'こんばんは').length, 1);
    assert.ok(sent.includes('こんばんは') && sent.includes('おはよう'));
    assert.ok(!sent.some((s) => s.includes('broadcaster') || s.includes('LOL')));
    await screenshot(chat, '7tv');
    const vod = `<div class="channel-info-content"><a href="/directory/category/test">Category</a>
      <div class="metadata-layout__support"><a href="/fixture"><h1>Channel</h1></a></div></div>
      <div class="video-chat__message-list-wrapper"><ul>${
      Array.from({ length: 20 }, (_, i) => replay('第' + i)).join('')
    }</ul></div>`;
    await replace(vod, '/videos/1111');
    await chat.waitForFunction(() => document.querySelectorAll('.vod-message .pink-translation').length === 10);
    assert.deepEqual(sent.filter((s) => s.startsWith('第')), Array.from({ length: 10 }, (_, i) => '第' + (i + 10)));
    const slow = once(server, 'request', { signal: AbortSignal.timeout(5000 * SLOW) });
    await chat.evaluate(() => { document.querySelector('li:last-child [data-a-target]').textContent = '遅い'; });
    await slow;
    await chat.evaluate(() => { document.querySelector('li:last-child [data-a-target]').textContent = '新しい'; });
    await chat.getByText('(Result 新しい)', { exact: true }).waitFor();
    assert.equal(await chat.locator('li:last-child .pink-translation').count(), 1);
    assert.ok(!await chat.getByText('(Result 遅い)', { exact: true }).count());
    await screenshot(chat, 'replay');

    // The pages a channel is run from, loaded as pages of their own.
    await worker.evaluate(() => chrome.storage.sync.set({ composeEnabled: true }));
    const run = (first) => `<!DOCTYPE html><meta charset="utf-8">${style}<section id="held"><span class="text-fragment">保留中</span></section>
      <div data-test-selector="chat-scrollable-area__message-container" class="chat-scrollable-area__message-container">${staff(first)}</div>`;
    const pagesToRun = [['https://www.twitch.tv/moderator/fixture', '司会'], ['https://dashboard.twitch.tv/u/fixture/stream-manager', '管理'],
      ['https://dashboard.twitch.tv/popout/u/fixture/stream-manager/chat', '別窓']];
    for (const [address, first] of pagesToRun) {
      await context.route(address, (route) => route.fulfill({ contentType: 'text/html', body: run(first) }));
      await chat.goto(address);
      await chat.getByText(`(Result ${first})`, { exact: true }).waitFor();
      await chat.evaluate((row) => document.querySelector('.chat-scrollable-area__message-container').insertAdjacentHTML('beforeend', row), staff(first + '二'));
      await chat.getByText(`(Result ${first}二)`, { exact: true }).waitFor();
      await chat.evaluate(addChatBox);
      await chat.locator('.chat-input > .ggtranslate-compose').waitFor();
      assert.equal(await chat.locator('#held .pink-translation').count(), 0);
      // The extension can't see tab addresses, so ask whichever tab answers.
      assert.deepEqual(await worker.evaluate(async () => (await Promise.all((await chrome.tabs.query({}))
        .map((tab) => chrome.tabs.sendMessage(tab.id, { type: 'get_channel' }).catch(() => null)))).filter((reply) => reply?.channel)), [{ channel: 'fixture' }]);
    }
    assert.ok(!sent.includes('保留中'));
    await worker.evaluate(() => chrome.storage.sync.set({ composeEnabled: false }));

    if (process.env.GGT_LONG_TEST === '1') {
      await chat.evaluate((row) => document.querySelector('ul').insertAdjacentHTML('beforeend', row), replay('長い'));
      await chat.getByText('(Result 長い)', { exact: true }).waitFor({ timeout: 50000 * SLOW });
      console.log(name, '40s local model check passed');
    }
    await page.bringToFront();

    if (process.env.GGT_RELAY_TEST === '1') {
      relay = createHelper({ extensionId: new URL(url).hostname, apiKey: 'fixture-only',
        request: async (_, options) => ({ ok: true, json: async () => ({
          translations: JSON.parse(options.body).text.map(() => ({ text: 'Message via stub' }))
        }) })
      });
      relay.listen(17863, '127.0.0.1');
      await once(relay, 'listening');
      await tab('translation');
      await page.uncheck('#offlineOnly');
      await tab('engines');
      await page.selectOption('#add-choice', 'deepl');
      await page.click('#add-engine');
      await page.check('#relayEnabled');
      await save();
      await tab('usage');
      await page.click('#test-deepl button');
      await page.waitForFunction(() => !document.querySelector('#test-deepl .result').textContent.includes('Testing'));
      assert.match(await page.textContent('#test-deepl .result'), /Message via stub/);
    }

    await tab('engines');
    await page.locator('#config-gtx summary').click();
    await page.fill('#gtxRpm', '121');
    await page.click('#save');
    assert.match(await page.textContent('#notice'), /120/);
    // Back to the saved number, so there is nothing to save. Then a real change.
    await page.fill('#gtxRpm', '12');
    assert.ok(await page.isDisabled('#save') && !await page.isVisible('#notice'));
    await page.fill('#gtxRpm', '11');
    await save();
    for (const width of [320, 390, 600, 768, 990, 1240]) {
      await page.setViewportSize({ width, height: 840 });
      for (const panel of ['translation', 'engines', 'chat', 'usage']) {
        await tab(panel);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name + ' overflow on ' + panel);
        if (width === 390) await screenshot(page, panel + '-narrow');
      }
    }
    assert.deepEqual(errors, []);
    const closed = page.waitForEvent('close', { timeout: 3000 * SLOW });
    // Escape only leaves a field. The button closes the tab.
    await tab('engines');
    await page.focus('#gtxRpm');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(page.isClosed(), false);
    await page.click('#closeBtn').catch((error) => { if (!page.isClosed()) throw error; });
    await closed;
    const launcher = await context.newPage();
    await chat.bringToFront();
    await launcher.goto(url.replace('popup.html', 'quick.html'));
    await launcher.waitForSelector('#controls:visible', { timeout: 5000 * SLOW });
    const opened = context.waitForEvent('page', { timeout: 5000 * SLOW });
    await launcher.click('#open').catch((error) => { if (!launcher.isClosed()) throw error; });
    const options = await opened;
    await options.waitForURL(url, { timeout: 5000 * SLOW });
    await options.waitForFunction(() => document.querySelector('#current-login')?.textContent === 'Translate #fixture',
      null, { timeout: 5000 * SLOW });
    assert.deepEqual(errors, []);
    console.log(name, 'toolbar, settings, local server, filters, priority, 7TV, VOD, reused rows, layout and Escape passed');
  } catch (error) {
    if (fixture) {
      console.error(name, fixture.errors.slice(-3), 'stub calls', sent.slice(-10));
      for (const [i, p] of fixture.context.pages().entries()) {
        await screenshot(p, 'failure-' + i).catch(() => {});
      }
    }
    throw error;
  } finally {
    await fixture?.context.close();
    relay?.close();
    server.close();
  }
}

// Remove the extension the way someone would, and see which page the browser opens.
async function checkRemoval(name) {
  const GOODBYE = 'https://jayjay181818.github.io/GGTranslate/goodbye.html';
  for (const [choice, expected] of [[{ onlineAllowed: true }, true], [{ onlineAllowed: false }, false], [{ onlineAllowed: true, offlineOnly: true }, false], [{}, false]]) {
    const { context, page, url } = await launch(name, process.env.GGT_EXTENSION || root);
    try {
      await page.goto(url);
      await page.waitForFunction(() => !document.getElementById('options').disabled);
      // Agree first each time, so this also covers changing your mind.
      if (Object.keys(choice).length) await page.evaluate(() => chrome.storage.local.set({ onlineAllowed: true }));
      await page.waitForTimeout(300 * SLOW);
      await page.evaluate((values) => chrome.storage.local.set(values), choice);
      await page.waitForTimeout(500 * SLOW);
      // The test page may close along with the extension.
      const blank = await context.newPage();
      const seen = [];
      context.on('request', (request) => seen.push(request.url()));
      await page.evaluate(() => { setTimeout(() => chrome.management.uninstallSelf(), 50); });
      await blank.waitForTimeout(2500 * SLOW);
      const opened = [...seen, ...context.pages().map((p) => p.url())].filter((address) => address.startsWith('https://jayjay181818.github.io/'));
      assert.equal(opened.includes(GOODBYE), expected, `${name}: removal after ${JSON.stringify(choice)} opened ${opened}`);
      assert.ok(opened.every((address) => address === GOODBYE), 'the address carries something: ' + opened);
      await assert.rejects(blank.goto(url), 'the extension is still installed');
    } finally {
      await context.close();
    }
  }
  console.log(name, 'the page after removal opens only with agreement and without Local only');
}

(async () => {
  const names = process.argv.slice(2);
  for (const name of names.length ? names : ['helium', 'chrome']) {
    // PART=main or PART=removal runs one half, so both can run at the same time.
    if (process.env.PART !== 'removal') await check(name);
    if (process.env.PART !== 'main') await checkRemoval(name);
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
