const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadContent, read, root } = require('./helpers');

test('only messages with foreign letters are translated', () => {
  const run = loadContent();
  const check = (text) => run('rowLanguage')(text) !== null;
  for (const text of ['안녕하세요', 'привет', 'こんにちは', 'très élégant', 'مرحبا', 'สวัสดี', 'hello 안녕',
    '草', 'я', 'sí', 'cafe\u0301', 'año', '你好！', 'gg ㅋ']) {
    assert.equal(check(text), true, text);
  }
  const noise = ['gg', 'gg 😀', 'nice play \u{E0000}', 'don’t “worry”', 'LUL ❤️', '1️⃣', '🇯🇵', ''];
  for (const text of noise) assert.equal(check(text), false, text);
  assert.equal(check('hola amigos'), true);
  run('settings.detectLatin = false');
  for (const text of ['hola amigos', ...noise]) assert.equal(check(text), false, text);
});

test('the ignore list accepts commas, CRLF, newlines, spaces, capitals and @', () => {
  const run = loadContent();
  assert.equal(run("[...parseIgnoredUsers(' Nightbot, @StreamElements ,,')].join()"), 'nightbot,streamelements');
  const names = ' @NightBot\r\n @스트리머\n,\n BotTwo, botTWO \r AnotherBot ';
  assert.equal(run(`[...parseIgnoredUsers(${JSON.stringify(names)})].join()`), 'nightbot,스트리머,bottwo,anotherbot');
});

test('the manifest version matches the changelog, and its files exist', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)[1], manifest.version);
  const files = [manifest.action.default_popup, manifest.options_page, manifest.background.service_worker,
    ...manifest.content_scripts[0].js, ...manifest.content_scripts[0].css, ...Object.values(manifest.icons)];
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file);
  // Content scripts can't load shared.js, so they repeat the engine names.
  for (const [, engine] of read('providers.js').matchAll(/^  (\w+): \{ send:/gm)) {
    assert.match(read('content.js'), new RegExp(`\\b${engine}: (?:t\\()?'`), engine);
  }
});

function chatFixture({ failedRead = false } = {}) {
  const messages = [];
  const requests = [];
  const events = {};
  const timers = [];
  const container = { querySelectorAll: () => messages };
  const document = {
    hidden: false,
    addEventListener(name, handler) { events[name] = handler; },
    querySelector: () => container,
    querySelectorAll: (selector) => selector.includes('chat-scrollable-area') ? [container] : [],
    createElement: () => ({ style: {} })
  };
  const runtime = {
    id: 'test',
    onMessage: { addListener() {} },
    sendMessage(message, reply) { requests.push({ ...message, reply }); }
  };
  const storage = {
    onChanged: { addListener(handler) { events.changed = handler; } },
    sync: {
      get(defaults, callback) {
        if (failedRead) {
          failedRead = false;
          runtime.lastError = { message: 'not available' };
          callback();
          delete runtime.lastError;
        } else callback({ ...defaults, ignoredUsers: 'bot1\r\n@Bot2' });
      }
    }
  };
  const addLine = (text, name = 'viewer') => {
    const line = {
      dataset: {}, isConnected: true, spans: [],
      getAttribute: () => name,
      querySelector: () => null,
      querySelectorAll: () => [{ textContent: text }],
      appendChild(span) { this.spans.push(span); },
      // The fixture finds its rows whatever is asked for.
      remove() {}
    };
    messages.push(line);
    return line;
  };
  const line = addLine('草');
  addLine('año', 'bot2');
  addLine('hi 👋');
  loadContent({
    document, chrome: { runtime, storage }, setInterval() {},
    setTimeout(fn) { timers.push(fn); },
    MutationObserver: class { observe() {} disconnect() {} }
  });
  return {
    line, requests, timers, addLine,
    show(visible) { document.hidden = !visible; events.visibilitychange(); },
    enable(enabled) { events.changed({ enabled: { newValue: enabled } }, 'sync'); },
    change(items) { events.changed(Object.fromEntries(Object.entries(items).map(([key, newValue]) => [key, { newValue }])), 'sync'); }
  };
}

test('a page follows a change between the two ways to write Chinese', () => {
  const chat = chatFixture();
  const texts = () => chat.requests.splice(0).filter((m) => m.text === '草').length;
  const say = () => { chat.requests.find((m) => m.text === '草').reply({ success: true, translation: 'x' }); return chat.line.spans.at(-1).lang; };
  texts();
  for (const [items, lang] of [[{ targetLanguage: 'zh', targetScript: 'Hant' }, 'zh-Hant'], [{ targetScript: '' }, 'zh'], [{ targetScript: 'Hant' }, 'zh-Hant']]) {
    chat.change(items);
    assert.equal(say(), lang);
    assert.equal(texts(), 1);
  }
  chat.change({ targetScript: 'Hant' });
  assert.equal(texts(), 0);
});

test('quick hide/show and off/on requeue pending lines once and ignore older callbacks', () => {
  for (const toggle of ['show', 'enable']) {
    const chat = chatFixture();
    assert.deepEqual(chat.requests.map((m) => m.text), ['草']);
    chat[toggle](false);
    assert.equal(chat.line.dataset.translated, undefined);
    chat[toggle](true);
    const pending = chat.requests.filter((m) => m.type === 'translate');
    assert.equal(pending.length, 2);
    pending[1].reply({ success: true, translation: 'new' });
    pending[0].reply({ success: true, translation: 'old' });
    chat.show(true);
    assert.equal(chat.requests.filter((m) => m.type === 'translate').length, 2);
    assert.deepEqual(chat.line.spans.map((span) => span.textContent), [' (new)']);
    // The stylesheet supplies the default colour for each Twitch theme.
    assert.equal(chat.line.spans[0].style.color, '');
  }
});

test('catch-up after a storage error waits for the real ignore list and only reads the newest ten lines', () => {
  const chat = chatFixture({ failedRead: true });
  assert.equal(chat.requests.length, 0);
  chat.timers.shift()();
  assert.deepEqual(chat.requests.map((m) => m.text), ['草']);
  chat.show(false);
  for (let i = 0; i < 13; i++) chat.addLine(`次${i}`);
  chat.show(true);
  assert.deepEqual(chat.requests.slice(2).map((m) => m.text), Array.from({ length: 10 }, (_, i) => `次${i + 3}`));
});
