// How the chat page behaves when Twitch, another extension or the viewer gets in the way.
// Usage: node tests/browser-chat.cjs helium|chrome
const { launch, output, root, SLOW } = require('./browser-fixture.cjs');
const { createServer } = require('node:http');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const path = require('node:path');

const live = (text, { name = 'viewer', login = '', id = '' } = {}) => `<div class="chat-line__message" id="${id}" data-user="${login}">
  <strong class="chat-author__display-name">${name}</strong>
  <span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;
const seven = (text) => `<div class="seventv-message"><span class="seventv-chat-message-body"><span class="text-token">${text}</span></span></div>`;
// An answer that shares its words with the message would count as already readable.
const result = (text) => `Result ${text.replace(/\s+/g, '')}`;
const PICTURE = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

// Twitch's box keeps its own copy of the text and draws the page from it. `editor.mode` makes it misbehave.
function addChatBox() {
  document.body.insertAdjacentHTML('beforeend', `<div class="chat-input"><div data-a-target="chat-input" contenteditable="true" role="textbox"></div></div>`);
  const box = document.querySelector('[data-a-target="chat-input"]');
  const editor = window.editor = { text: '', mode: '', emotes: ['Kappa', 'PogChamp'], completed: 0 };
  const draw = editor.draw = () => {
    box.replaceChildren(...editor.text.split(/(\s+)/).filter(Boolean).map((word) => {
      if (editor.emotes.includes(word)) return Object.assign(new Image(), { alt: word, src: document.querySelector('#picture').src });
      const string = document.createElement('span');
      string.dataset.slateString = 'true';
      string.textContent = word;
      return string;
    }));
    getSelection().selectAllChildren(box);
    getSelection().collapseToEnd();
  };
  const all = () => !getSelection().isCollapsed;
  box.addEventListener('beforeinput', (event) => {
    if (event.isComposing) return;
    event.preventDefault();
    if (event.inputType === 'insertText') editor.text = (all() ? '' : editor.text) + event.data;
    if (event.inputType.startsWith('delete')) editor.text = all() ? '' : editor.text.slice(0, -1);
    draw();
  });
  box.addEventListener('paste', (event) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    if (editor.mode === 'ignore') return;
    editor.text = (all() ? '' : editor.text) + (editor.mode === 'partial' ? text.slice(0, 7) : text);
    draw();
  });
  // Like 7TV: its own listener on the box, which doesn't look at what others did with the key.
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || !/\bPogCh$/.test(editor.text)) return;
    event.preventDefault();
    editor.text = editor.text.replace(/PogCh$/, 'PogChamp ');
    editor.completed++;
    draw();
  }, true);
}

async function check(name) {
  const sent = [];
  const server = createServer(async (request, response) => {
    let input = '';
    for await (const chunk of request) input += chunk;
    if (request.method !== 'POST') return response.writeHead(405).end();
    const text = JSON.parse(input).messages.at(-1).content;
    sent.push(text);
    const answer = text === '안녕 여러분' ? 'هذا اختبار 123!' : text === 'this one stays the same' ? text : result(text);
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: answer } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const fixture = await launch(name, process.env.GGT_EXTENSION || root);
  // A new Helium tab can reload itself, so stay in the first one.
  const { context, worker, errors, page: chat } = fixture;
  try {
    const sync = (values) => worker.evaluate((items) => chrome.storage.sync.set(items), values);
    await worker.evaluate(() => chrome.storage.local.set({ onlineAllowed: false }));
    await sync({ priority1: 'local', priority2: 'none', localUrl: `http://127.0.0.1:${server.address().port}/v1/chat/completions`, localModel: 'fixture' });
    await context.route('https://www.twitch.tv/**', (route) => route.fulfill({ contentType: 'text/html', body: `<!DOCTYPE html><meta charset="utf-8">
      <style>body{font:16px/1.6 system-ui;background:#18181b;color:#eee;width:340px}</style><img id="picture" src="${PICTURE}" alt="">
      <main class="chat-scrollable-area__message-container"></main>` }));
    const pause = (ms) => chat.waitForTimeout(ms * SLOW);
    const add = (html) => chat.evaluate((rows) => document.querySelector('main').insertAdjacentHTML('beforeend', rows), html);
    const translated = (text) => chat.locator('.pink-translation', { hasText: text });

    // Of two chats, the one people can see is translated.
    // Helium's content blocker reloads the tabs that opened before it was ready.
    const loaded = () => chat.evaluate(() => document.querySelector('main') && performance.timeOrigin).catch(() => null);
    const visit = async (address, settle = 400) => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const since = await loaded();
        if (since) await pause(settle);
        if (since && since === await loaded()) return;
        if (!since) await chat.goto(address).catch((error) => { if (!/ERR_ABORTED|interrupted/.test(error.message)) throw error; });
      }
    };
    await visit('https://www.twitch.tv/second', name === 'helium' ? 2000 : 400);
    await chat.evaluate((html) => document.body.insertAdjacentHTML('beforeend', `<div style="display:none"><div class="seventv-chat-list">${html}</div></div>`), seven('hola oculto'));
    await pause(1200);
    await add(live('hola a la vista'));
    await translated('Result holaalavista').waitFor();
    assert.deepEqual(sent, ['hola a la vista']);
    sent.length = 0;

    await chat.goto('about:blank');
    await visit('https://www.twitch.tv/fixture');

    // Words, links and pictures that another extension put inside one piece of text.
    await add(live(`mira esto <a class="clip" href="#">clips.example/abc</a> <span class="emote"><img alt="catJAM" src="${PICTURE}"><i>catJAM tooltip</i></span>`));
    await translated('Result miraesto').waitFor();
    assert.deepEqual(sent, ['mira esto']);
    await sync({ showOriginal: false });
    await chat.waitForSelector('.gg-only');
    assert.ok(await chat.locator('.clip').isVisible(), 'the link disappeared');
    assert.ok(await chat.locator('.emote img').isVisible(), 'the emote disappeared');
    await sync({ showOriginal: true });

    // The login decides who is ignored, not only the name that is shown.
    await sync({ ignoredUsers: 'ignoredlogin' });
    await pause(300);
    await add(live('hola ignorado', { name: 'Someone', login: 'ignoredlogin' }) + live('hola visible'));
    await translated('Result holavisible').waitFor();
    assert.ok(!sent.includes('hola ignorado'));

    // Right-to-left text keeps its punctuation on its own side.
    await sync({ targetLanguage: 'ar' });
    await pause(300);
    await add(live('안녕 여러분'));
    await translated('هذا اختبار').waitFor();
    for (const layout of ['below', 'beside']) {
      await sync({ layout });
      await pause(300);
      const [first, mark] = await translated('هذا اختبار').evaluate((span) => {
        const node = span.firstChild, at = (index) => {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          return range.getBoundingClientRect().left;
        };
        return [at(node.data.indexOf('ه')), at(node.data.indexOf('!'))];
      });
      assert.ok(mark < first, `${layout}: the exclamation mark is at the start of the sentence`);
    }
    await sync({ targetLanguage: 'en' });
    await pause(300);

    // A row is reused or deleted while this channel is off. What it said before must not stay.
    await add(live('uno dos tres', { id: 'reused' }) + live('cuatro cinco', { id: 'deleted' }));
    await translated('Result cuatrocinco').waitFor();
    await sync({ enabled: false });
    await pause(300);
    const before = sent.length;
    await chat.evaluate(() => {
      document.querySelector('#reused .text-fragment').textContent = 'otra cosa distinta';
      document.querySelector('#deleted .text-fragment').outerHTML = '<span data-a-target="chat-deleted-message-placeholder">message deleted</span>';
    });
    await chat.waitForFunction(() => !document.querySelector('#reused .pink-translation, #deleted .pink-translation'));
    assert.equal(sent.length, before, 'a message was sent while translation was off');
    await sync({ enabled: true });
    await translated('Result otracosadistinta').waitFor();
    assert.equal(await chat.locator('#deleted .pink-translation').count(), 0);

    // A message that was skipped can be translated with the button at its end.
    const ask = chat.locator('.ggtranslate-ask');
    await add(live('what a great play', { id: 'english' }) + live('this one stays the same', { id: 'same' }));
    await pause(400);
    assert.ok(!sent.includes('what a great play'));
    await chat.locator('#reused .text-fragment').hover();
    await pause(500);
    assert.equal(await ask.count(), 0, 'a translated message was offered again');
    await chat.locator('#english .text-fragment').hover();
    await ask.waitFor();
    const [end, offer] = [await chat.locator('#english .text-fragment').boundingBox(), await ask.boundingBox()];
    assert.ok(offer.x >= end.x + end.width && Math.abs(offer.y + offer.height / 2 - end.y - end.height / 2) < 4, 'the button is not at the end of the message');
    await chat.screenshot({ path: path.join(output, `${name}-chat-ask.png`) });
    // A new line below leaves this one where it is. When lines move, the offer goes away before it can cover the wrong one.
    await add(live('gg'));
    await pause(100);
    assert.equal(await ask.count(), 1, 'the button went away although nothing moved');
    await chat.evaluate((row) => document.querySelector('main').insertAdjacentHTML('afterbegin', row), live('gg'));
    await ask.waitFor({ state: 'detached' });
    await chat.locator('#same .text-fragment').hover();
    await chat.locator('#english .text-fragment').hover();
    await ask.locator('button').click();
    await translated('Result whatagreatplay').waitFor();
    assert.equal(await ask.count(), 0);
    assert.equal(sent.at(-1), 'what a great play');
    await chat.locator('#same .text-fragment').hover();
    await ask.locator('button').click();
    await ask.getByText('The translation is the same.').waitFor();
    assert.equal(sent.at(-1), 'this one stays the same');
    await chat.locator('main').click({ position: { x: 5, y: 5 } });
    await sync({ askButton: false });
    await ask.waitFor({ state: 'detached' });
    await chat.locator('#same .text-fragment').hover({ position: { x: 9, y: 9 } });
    await pause(500);
    assert.equal(await ask.count(), 0, 'the button appeared while it was turned off');
    await sync({ askButton: true });

    // The same with the keyboard. Twitch's rows and the names in them can have the focus.
    await chat.mouse.move(2, 2);
    const row = (id, text) => live(text, { id }).replace('<div ', '<div tabindex="0" role="group" ').replace('<strong ', '<strong tabindex="0" role="button" ')
      .replace(/<\/div>$/, '<button>Reply</button></div>');
    await add(row('key-one', 'nothing wrong with this one') + row('key-two', 'and this is the next one'));
    const focus = () => chat.evaluate(() => { const node = document.activeElement; return (node.closest('[id^=key]')?.id || node.closest('.ggtranslate-ask')?.className || '') + ' ' + node.tagName; });
    await chat.evaluate(() => { const before = document.createElement('button'); document.querySelector('#key-one').before(before); before.focus(); });
    const hit = async (keys, expected) => { await chat.keyboard.press(keys); assert.equal(await focus(), expected, keys); };
    await hit('Tab', 'key-one DIV');
    await ask.waitFor();
    await hit('Tab', 'key-one STRONG');
    await hit('Tab', 'key-one BUTTON');
    await hit('Tab', 'ggtranslate-ask BUTTON');
    // It stays with its row when chat moves, and keeps the focus.
    const placed = (await ask.boundingBox()).y;
    await chat.evaluate((row) => document.querySelector('main').insertAdjacentHTML('afterbegin', row), live('gg'));
    await pause(100);
    assert.ok((await ask.boundingBox()).y > placed);
    assert.equal(await focus(), 'ggtranslate-ask BUTTON');
    await chat.screenshot({ path: path.join(output, `${name}-chat-ask-keys.png`) });
    await hit('Shift+Tab', 'key-one BUTTON');
    await hit('Tab', 'ggtranslate-ask BUTTON');
    await hit('Tab', 'key-two DIV');
    await hit('Shift+Tab', 'key-one BUTTON');
    await hit('Tab', 'ggtranslate-ask BUTTON');
    await hit('Enter', 'key-one DIV');
    await translated('Result nothingwrongwiththisone').waitFor();
    assert.equal(await ask.count(), 0);
    assert.equal(await focus(), 'key-one DIV');
    await chat.evaluate(() => document.activeElement.blur());

    // The correction box closes on a click elsewhere, unless something was typed into it.
    const box = chat.locator('.ggtranslate-correction');
    await translated('Result otracosadistinta').click();
    await box.waitFor();
    await chat.locator('main').click({ position: { x: 5, y: 5 } });
    assert.equal(await box.count(), 0);
    await translated('Result otracosadistinta').click();
    await chat.locator('main').click({ position: { x: 5, y: 5 }, noWaitAfter: true });
    await translated('Result otracosadistinta').click();
    await chat.keyboard.type('My own words');
    await chat.locator('main').click({ position: { x: 5, y: 5 } });
    assert.equal(await box.locator('textarea').inputValue(), 'My own words');
    await box.getByText('Cancel').click();
    assert.equal(await box.count(), 0);
    await translated('Result otracosadistinta').click();
    await sync({ targetLanguage: 'fr' });
    await chat.waitForFunction(() => !document.querySelector('.ggtranslate-correction'));
    await sync({ targetLanguage: 'en' });

    // With nothing left to translate, the notice waits, and leads to the setting that needs a look.
    await sync({ priority1: 'browser' });
    await add(live('hola sin motor'));
    const notice = chat.locator('.ggtranslate-notice');
    await notice.waitFor();
    await chat.screenshot({ path: path.join(output, `${name}-chat-notice.png`) });
    assert.equal(await notice.evaluate((node) => { node.querySelector('.gg-open').click(); return document.contains(node); }), true, 'the page itself could open settings');
    // A new installation opens settings by itself. This looks at the tab that the notice opens.
    for (const page of context.pages()) if (page !== chat) await page.close();
    const [settings] = await Promise.all([context.waitForEvent('page'), notice.getByText('Check settings').click()]);
    await settings.waitForFunction(() => document.querySelector('#config-browser')?.open && !document.querySelector('#engines').hidden);
    await settings.close();
    assert.equal(await notice.count(), 0);
    // The chat is out of sight while someone changes the setting, and catches up when they come back.
    await sync({ priority1: 'local' });
    await pause(400);
    await chat.bringToFront();
    await translated('Result holasinmotor').waitFor();

    // The shortcut turns the same switch as the toolbar menu, and says which way.
    const press = () => worker.evaluate(async () => {
      for (const { id } of await chrome.tabs.query({ active: true })) await chrome.tabs.sendMessage(id, { type: 'toggle' }).catch(() => {});
    });
    await press();
    await notice.getByText('GGTranslate · Translation is off on every channel.').waitFor();
    assert.equal(await worker.evaluate(() => chrome.storage.sync.get('enabled').then((s) => s.enabled)), false);
    await add(live('hola en pausa'));
    await pause(500);
    assert.ok(!sent.includes('hola en pausa'));
    await press();
    await notice.getByText('GGTranslate · Translation is on.').waitFor();
    await translated('Result holaenpausa').waitFor();
    await notice.waitFor({ state: 'detached' });

    // Say what the channel speaks, and lines already on screen follow.
    await add(live('salam'));
    await pause(500);
    assert.ok(!sent.includes('salam'));
    await sync({ sourceHints: { fixture: 'az' } });
    await translated('Result salam').waitFor();
    await sync({ sourceHints: {} });

    await typing(chat, { sent, sync, pause, add, name });
    assert.deepEqual(errors, []);
    console.log(name, 'chat page and typing passed');
  } finally {
    await context.close();
    server.close();
  }
}

async function typing(chat, { sent, sync, pause, name }) {
  await chat.bringToFront();
  await chat.evaluate(addChatBox);
  await sync({ composeEnabled: true, composeLanguage: 'ko' });
  await chat.waitForSelector('.ggtranslate-compose');
  const input = chat.locator('[data-a-target="chat-input"]');
  const ready = (text) => chat.waitForFunction((expected) => {
    const node = document.querySelector('.gg-draft');
    return node?.textContent === expected && node.getAttribute('role') === 'button';
  }, text);
  const text = () => chat.evaluate(() => editor.text);
  const note = () => chat.locator('.gg-note').textContent();
  const clear = async () => {
    await chat.evaluate(() => { editor.text = ''; editor.mode = ''; editor.draw(); });
    await pause(100);
  };
  await input.click();

  // Tab completes an emote first. The translation is only used when nothing else wanted the key.
  await chat.keyboard.type('that was great PogCh');
  await ready('Result thatwasgreatPogCh');
  assert.match(await note(), /^Tabor click to use it/);
  await chat.keyboard.press('Tab');
  await pause(300);
  assert.equal(await text(), 'that was great PogChamp ');
  assert.equal(await chat.evaluate(() => editor.completed), 1);
  // Emotes at either end stay out of what is sent, and come back around the translation.
  await ready('Result thatwasgreat PogChamp');
  assert.equal(sent.at(-1), 'that was great');
  await chat.screenshot({ path: path.join(output, `${name}-chat-typing.png`) });
  await chat.keyboard.press('Tab');
  await chat.waitForFunction(() => editor.text === 'Result thatwasgreat PogChamp');
  assert.match(await note(), /Press Enter to send/);
  // Once the text is changed, there is nothing to go back to.
  await pause(300);
  await chat.keyboard.type('!');
  await chat.waitForFunction(() => document.querySelectorAll('.gg-undo')[1].hidden);
  await clear();
  const emotesOnly = sent.length;
  await chat.keyboard.type('Kappa PogChamp ');
  await pause(1100);
  assert.equal(sent.length, emotesOnly);
  await clear();

  // The editor takes only part of the text, or none of it.
  await chat.keyboard.type('good evening all');
  await ready('Result goodeveningall');
  await chat.evaluate(() => { editor.mode = 'partial'; });
  await chat.keyboard.press('Tab');
  await chat.waitForFunction(() => document.querySelector('.gg-preview').dataset.state === 'problem');
  assert.match(await note(), /Check the chat box before you send/);
  const count = sent.length;
  await pause(1200);
  assert.equal(sent.length, count, 'the cut-off text was translated again');
  assert.equal(await chat.locator('.gg-draft').textContent(), 'Result goodeveningall');
  await chat.evaluate(() => { editor.mode = ''; });
  await chat.getByText('Undo', { exact: true }).click();
  await chat.waitForFunction(() => editor.text === 'good evening all');
  await clear();
  await chat.keyboard.type('good night all');
  await ready('Result goodnightall');
  await chat.evaluate(() => {
    editor.mode = 'ignore';
    document.querySelector('[data-a-target="chat-input"]').addEventListener('beforeinput', (event) => event.data?.startsWith('Result') && event.stopImmediatePropagation(), { capture: true });
  });
  await chat.keyboard.press('Tab');
  await chat.waitForFunction(() => document.querySelector('.gg-preview').dataset.state === 'problem');
  assert.match(await note(), /Copy this text instead/);
  await chat.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await chat.getByText('Copy', { exact: true }).click();
  await chat.getByText('Copied', { exact: true }).waitFor();
  assert.equal(await chat.evaluate(() => navigator.clipboard.readText()), 'Result goodnightall');
  // The text can also be selected with the mouse.
  const area = await chat.locator('.gg-draft').boundingBox();
  await chat.mouse.move(area.x + 2, area.y + area.height / 2);
  await chat.mouse.down();
  await chat.mouse.move(area.x + 120, area.y + area.height / 2, { steps: 5 });
  await chat.mouse.up();
  assert.match(await chat.evaluate(() => String(getSelection())), /^Result/);
  await clear();

  // A change of colour neither sends the draft again nor reopens a closed translation.
  await input.click();
  await chat.keyboard.type('see you soon');
  await ready('Result seeyousoon');
  await chat.keyboard.press('Escape');
  const closed = sent.length;
  await sync({ color: '#00ff00', languageBadge: true });
  await pause(1100);
  assert.equal(await chat.locator('.gg-preview').isVisible(), false);
  assert.equal(sent.length, closed);
  await clear();

  // Text that an input method is still composing isn't finished, and what came before it isn't either.
  await chat.keyboard.type('almost do');
  await pause(200);
  await input.evaluate((node) => node.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
  await pause(1100);
  assert.equal(sent.length, closed, 'a draft was sent while composing');
  await clear();
  await input.evaluate((node) => {
    node.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    editor.text = 'kono haishin';
    editor.draw();
  });
  await pause(1100);
  assert.equal(sent.length, closed, 'an unfinished draft was sent');
  await input.evaluate((node) => node.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
  await ready('Result konohaishin');
  await clear();

  // Twitch changes the address first. The next channel's rules already count.
  await sync({ channelMode: 'exclude', channels: 'private_channel' });
  await pause(1200);
  const allowed = sent.length;
  await chat.evaluate(() => {
    history.pushState({}, '', '/private_channel');
    editor.text = 'secret plan for tonight';
    editor.draw();
  });
  await pause(1500);
  assert.equal(sent.length, allowed, 'a draft was sent from an excluded channel');
}

(async () => {
  const names = process.argv.slice(2);
  for (const name of names.length ? names : ['helium', 'chrome']) await check(name);
})().catch((error) => { console.error(error); process.exitCode = 1; });
