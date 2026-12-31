const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { createWorld, startBackground, read, root } = require('./helpers');

const route = (...engines) => Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`priority${i + 1}`, engines[i] || 'none']));

function setup({ engines = ['offline', 'gtx'], packs = ['ja', 'ko'], sync = {}, local = {}, model, locale } = {}) {
  const world = createWorld({ sync: { ...route(...engines), ...sync }, local: { ...(packs && { offlinePacks: packs }), ...local } });
  if (locale) Object.assign(world, { language: locale, texts: JSON.parse(read(`_locales/${locale}/messages.json`)) });
  world.asked = [];
  world.model = async (message) => {
    if (message.type !== 'offline_translate') return;
    world.asked.push(message.lines.map(({ source, text }) => source + ':' + text));
    return model ? model(message) : { answers: message.lines.map(({ text }) => ({ text: 'OFF ' + text })) };
  };
  return { world, worker: startBackground(world, () => ({})) };
}

async function send(world, worker, lines) {
  const answers = lines.map(([source, text]) => worker.translate(text, 1, { source }));
  await world.run();
  return Promise.all(answers);
}

test('offline packs take their own languages together and leave the rest to the next engine', async () => {
  const { world, worker } = setup();
  const out = await send(world, worker, [['ja', 'a'], ['es', 'b'], ['ko', 'c'], ['', 'd'], ['ja', 'e']]);
  assert.deepEqual(out.map((r) => r.engine), ['offline', 'gtx', 'offline', 'gtx', 'offline']);
  assert.deepEqual(out.map((r) => r.translation), ['OFF a', 'EN b', 'OFF c', 'EN d', 'OFF e']);
  assert.deepEqual(world.asked.flat().sort(), ['ja:a', 'ja:e', 'ko:c']);
  assert.deepEqual(worker.requests.flatMap((r) => r.text).sort(), ['b', 'd']);
});

test('Local only allows offline packs and never falls back online', async () => {
  const { world, worker } = setup({ local: { offlineOnly: true } });
  const out = await send(world, worker, [['ja', 'a'], ['es', 'b']]);
  assert.equal(out[0].engine, 'offline');
  assert.equal(out[1].success, false);
  assert.equal(worker.requests.length, 0);
});

test('the complete catalogue handles mixed chat locally, including Bokmål under the existing Norwegian code', async () => {
  const codes = Object.keys(vm.runInNewContext(read('text.js') + read('languages.js') + '; LANGUAGES')).filter((code) => code !== 'en');
  const installed = Object.keys(vm.runInNewContext(read('offline-packs.js') + '; OFFLINE_PACKS'));
  const { world, worker } = setup({ packs: installed, local: { offlineOnly: true } });
  // Exercise every language without tripping the 40-line live burst cap.
  const out = [];
  for (let i = 0; i < codes.length; i += 22) {
    out.push(...await send(world, worker, codes.slice(i, i + 22).map((code) => [code, 'example ' + code])));
  }
  assert.deepEqual(out.map((r) => r.translation), codes.map((code) => 'OFF example ' + code));
  assert.ok(out.every((r) => r.engine === 'offline'));
  assert.equal(worker.requests.length, 0);
});

test('one shared pack keeps individual language filters and coalesces only the model lookup', async () => {
  const { world, worker } = setup({ packs: ['hbs'], local: { offlineOnly: true }, sync: { skippedLanguages: 'hr' } });
  const out = await send(world, worker, [['bs', 'one'], ['hr', 'two'], ['sr', 'three'], ['hbs', 'ambiguous']]);
  assert.deepEqual(out.map((r) => r.translation || r.skipped), ['OFF one', 'filtered', 'OFF three', 'filtered']);
  assert.deepEqual(world.asked.flat().sort(), ['hbs:one', 'hbs:three']);
  await worker.setLocal({ offlinePacks: [] });
  const missing = await send(world, worker, [['bs', 'another'], ['sr', 'more']]);
  assert.ok(missing.every((r) => !r.success));
  assert.equal(worker.requests.length, 0);
});

test('without a pack or an English target the engine is skipped before any model is opened', async () => {
  for (const options of [{ packs: null }, { packs: [] }, { packs: 'ja' }, { packs: ['ko'] }, { sync: { targetLanguage: 'fr' } }]) {
    const { world, worker } = setup(options);
    assert.equal((await send(world, worker, [['ja', 'a']]))[0].engine, 'gtx');
    assert.equal(world.documents, undefined);
  }
});

test('problems with an offline pack are explained in the browser’s language', async () => {
  const missing = setup({ engines: ['offline'], locale: 'ko', model: ({ lines }) => ({ answers: lines.map(() => ({ error: 'language pack missing, download it again' })) }) });
  const [line] = await send(missing.world, missing.worker, [['ko', '안녕하세요']]);
  assert.match(line.error, /언어 팩 없음, 다시 다운로드 필요/);
  const broken = setup({ engines: ['offline'], locale: 'ko', model: () => ({ error: 'offline engine failed' }) });
  assert.match((await send(broken.world, broken.worker, [['ko', '안녕하세요']]))[0].error, /오프라인 엔진 오류/);
});

test('one missing pack fails only its own lines, and downloading a pack puts it to use', async () => {
  const { world, worker } = setup({ model: ({ lines }) => ({ answers: lines.map(({ source, text }) =>
    source === 'ko' ? { error: 'language pack missing, download it again' } : { text: 'OFF ' + text }) }) });
  assert.deepEqual((await send(world, worker, [['ja', 'a'], ['ko', 'b']])).map((r) => r.engine), ['offline', 'gtx']);

  const later = setup({ engines: ['offline'], packs: [] });
  later.world.signals = [];
  const restarted = startBackground(later.world, () => ({}));
  assert.match((await send(later.world, restarted, [['ja', 'a']]))[0].error, /download a language/);
  await restarted.setLocal({ offlinePacks: ['ja'] });
  await later.world.run();
  assert.ok(later.world.signals.includes('routes_changed'));
  assert.equal((await send(later.world, restarted, [['ja', 'a']]))[0].engine, 'offline');
});

// --- Downloads ---

function packs({ corrupt, status = 200 } = {}) {
  const stored = new Map();
  const fetched = [];
  const context = vm.createContext({
    Uint8Array, TransformStream, DecompressionStream, crypto: crypto.webcrypto,
    Response: class { constructor(bytes) { this.bytes = bytes; } },
    caches: { open: async () => ({
      keys: async () => [...stored.keys()].map((url) => ({ url })),
      match: async (url) => stored.get(url), put: async (url, response) => { stored.set(url, response); },
      delete: async (url) => stored.delete(url)
    }) },
    async fetch(url, options) {
      fetched.push({ url, options });
      const name = url.split('/').at(-1);
      const body = zlib.gzipSync(name === corrupt ? 'changed content' : 'content of ' + name);
      return { ok: status === 200, status, body: new Blob([body]).stream() };
    }
  });
  vm.runInContext(read('offline-packs.js'), context);
  const run = (code) => vm.runInContext(code, context);
  // Keep the real addresses, with small files in place of the models.
  const files = run('OFFLINE_PACKS');
  for (const file of Object.values(files).flat()) {
    const content = 'content of ' + file.path.split('/').at(-1);
    Object.assign(file, { size: content.length, download: zlib.gzipSync(content).length,
      sha256: crypto.createHash('sha256').update(content).digest('hex') });
  }
  return { context, stored, fetched, run };
}

test('each non-English source has a complete pinned pack with unique files in worker order', () => {
  const { catalogue, beta } = vm.runInNewContext(read('offline-packs.js') + '; ({ catalogue: OFFLINE_PACKS, beta: BETA_PACKS })');
  const { languages, samples, packFor } = vm.runInNewContext(read('text.js') + read('languages.js') + '\n' + read('shared.js') +
    '; ({ languages: LANGUAGES, samples: SAMPLES, packFor: offlinePackFor })');
  const sources = Object.keys(languages).filter((code) => code !== 'en');
  assert.equal(sources.length, 44);
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(languages).sort());
  assert.deepEqual(Object.keys(catalogue).sort(), [...new Set(sources.map(packFor))].sort());
  assert.deepEqual(sources.filter((code) => packFor(code) === 'hbs'), ['bs', 'hr', 'sr']);
  assert.deepEqual([...beta].sort(), ['az', 'nn']);
  assert.equal(packFor('nn'), 'nn');
  assert.equal(packFor('no'), 'no');
  const paths = new Set();
  for (const [code, files] of Object.entries(catalogue)) {
    const source = code === 'no' ? 'nb' : code;
    const pair = source + 'en';
    const folder = files[0].path.split('/').slice(0, 3).join('/');
    assert.match(folder, new RegExp('^' + source + '-en/[\\w-]+/exported$'));
    assert.deepEqual(Array.from(files, (file) => file.path), [
      `${folder}/model.${pair}.intgemm.alphas.bin.gz`, `${folder}/lex.50.50.${pair}.s2t.bin.gz`, `${folder}/vocab.${pair}.spm.gz`
    ]);
    for (const file of files) {
      assert.ok(!paths.has(file.path));
      paths.add(file.path);
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
      assert.ok(Number.isSafeInteger(file.download) && file.download > 0);
      assert.ok(Number.isSafeInteger(file.size) && file.size > file.download);
    }
  }
});

test('only full packs count as installed, and removing one leaves all the others intact', async () => {
  const { context, stored, run } = packs();
  const codes = Object.keys(run('OFFLINE_PACKS'));
  for (const code of codes) await context.downloadPack(code, new AbortController().signal, () => {});
  assert.equal(stored.size, 3 * codes.length);
  assert.deepEqual([...(await context.storedPacks())], codes);
  await context.deletePack('ro');
  stored.delete(run('PACK_HOST + OFFLINE_PACKS.sv[1].path'));
  assert.deepEqual([...(await context.storedPacks())], codes.filter((code) => !['sv', 'ro'].includes(code)));
  assert.equal(await context.readPack('sv'), null);
  assert.equal((await context.readPack('no')).length, 3);
});

test('a pack is unpacked, checked and stored, without credentials or a referrer', async () => {
  const { context, stored, fetched } = packs();
  const progress = [];
  await context.downloadPack('ja', new AbortController().signal, (part) => progress.push(part));
  assert.equal(stored.size, 3);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((part, i) => part <= 1 && (!i || part >= progress[i - 1])));
  for (const { url, options } of fetched) {
    assert.ok(url.startsWith('https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/ja-en/'));
    assert.deepEqual([options.credentials, options.referrerPolicy, options.redirect], ['omit', 'no-referrer', 'error']);
  }
  assert.equal((await context.readPack('ja')).length, 3);
  assert.equal(await context.readPack('ko'), null);
  await context.deletePack('ja');
  assert.equal(stored.size, 0);
});

test('a changed file is never stored, and a second attempt fetches only what is missing', async () => {
  const bad = packs({ corrupt: 'lex.50.50.jaen.s2t.bin.gz' });
  await assert.rejects(bad.context.downloadPack('ja', new AbortController().signal, () => {}), /Unexpected file/);
  assert.equal(bad.stored.size, 1);
  assert.equal(await bad.context.readPack('ja'), null);
  await assert.rejects(packs({ status: 404 }).context.downloadPack('ko', new AbortController().signal, () => {}), /refused/);

  const { context, stored, fetched } = packs();
  await context.downloadPack('ko', new AbortController().signal, () => {});
  stored.delete([...stored.keys()][1]);
  fetched.length = 0;
  await context.downloadPack('ko', new AbortController().signal, () => {});
  assert.equal(fetched.length, 1);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(context.downloadPack('ja', stop.signal, () => {}));
});

test('download access is optional, and the bundled engine matches its published checksums', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.ok(manifest.optional_host_permissions.includes('https://storage.googleapis.com/*'));
  assert.ok(!manifest.host_permissions.some((host) => host.includes('storage.googleapis.com')));
  assert.match(manifest.content_security_policy.extension_pages, /^script-src 'self' 'wasm-unsafe-eval'; object-src 'self'$/);
  const listed = [...read('offline/NOTICE.md').matchAll(/`([\w.-]+)` \| `([0-9a-f]{64})`/g)];
  assert.equal(listed.length, 2);
  for (const [, file, sha256] of listed) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'offline', file))).digest('hex'), sha256, file);
  }
});

// --- Chat language ---

test('whole chat phrases avoid invented replies without replacing text in a longer message', () => {
  const translate = vm.runInNewContext(read('offline-slang.js') + '; translateChat');
  for (const [code, text, expected] of [
    ['nn', 'Korleis går det?', 'How’s it going?'], ['nn', 'EG VEIT IKKJE', 'I don’t know'],
    ['nn', 'Kva heiter spelet?', 'What’s the game called?'], ['be', 'Добры вечар!', 'Good evening!'],
    ['eu', 'Zer moduz?', 'How are you?'], ['ca', 'Quina passada!', 'That’s amazing!'],
    ['hbs', 'Šta se dešava?', 'What’s going on?'], ['hbs', 'Шта се дешава?', 'What’s going on?'],
    ['hbs', 'Hvala na prijenosu!', 'Thanks for the stream!']
  ]) assert.equal(translate(text, code, () => assert.fail(text)), expected);
  for (const line of ['Eg veit ikkje kva han heiter', 'Korleis går det med deg?', 'constructor']) {
    assert.equal(translate(line, 'nn', (part) => '[' + part + ']'), '[' + line + ']');
  }
});

test('laughter, abbreviations and common phrases skip the engine, ordinary words do not', () => {
  const context = vm.createContext({});
  vm.runInContext(read('offline-slang.js'), context);
  const translate = (text, source) => context.translateChat(text, source, (part) => `[${part}]`);
  for (const [text, expected] of [
    ['草', 'lol'], ['草草草', 'lol'], ['wwwww', 'lol'], ['ｗｗｗ', 'lol'], ['うますぎるwww', 'way too good lol'],
    ['面白いw', '[面白い] lol'], ['面白い草', '[面白い] lol'], ['雑草', '[雑草]'], ['草むら', '[草むら]'],
    ['www.example.com を見て', '[www.example.com を見て]'], ['Wで勝った', '[Wで勝った]'], ['new w', '[new w]'],
    ['面白い(笑)', '[面白い] lol'], ['笑った', '[笑った]'], ['88888', '👏'], ['1888年', '[1888年]'],
    ['ナイス！！', 'nice!'], ['配信ありがとう', 'thanks for the stream'], ['ああああああああ', '[あああ]']
  ]) assert.equal(translate(text, 'ja'), expected, text);
  for (const [text, expected] of [
    ['ㅋㅋㅋㅋ', 'lol'], ['네ㅋㅋㅋ', '[네] lol'], ['ㅋㅋ 좋아 ㅠㅠ', 'lol [좋아] 😭'], ['ㅇㅋ ㄱㅅ', 'ok thanks'],
    ['ㄴㄴ 그거 아님', 'no not that'], ['화이팅!', 'you can do it!'], ['안녕하세요', '[안녕하세요]']
  ]) assert.equal(translate(text, 'ko'), expected, text);
});

// --- The document that owns the engine ---

test('a failed or stuck offline engine is replaced, and answers reach the right request', async () => {
  const world = createWorld();
  const engines = [];
  let listener;
  class Worker {
    constructor() { engines.push(this); this.sent = []; }
    postMessage(message) { this.sent.push(message); }
    terminate() { this.stopped = true; }
  }
  const context = vm.createContext({
    Worker, AbortController, setTimeout: world.setTimeout, clearTimeout: world.clearTimeout, localStorage: { getItem() {} },
    window: { close() { world.closed = true; } },
    chrome: { runtime: { id: 'fixture', onMessage: { addListener(fn) { listener = fn; } } } }
  });
  vm.runInContext(read('models.js'), context);
  const ask = (id) => new Promise((resolve) => listener({ type: 'offline_translate', id, lines: [{ source: 'ja', text: id }] }, { id: 'fixture' }, resolve));
  const [first, second] = [ask('a'), ask('b')];
  const [one, two] = engines[0].sent;
  engines[0].onmessage({ data: { id: two.id, answers: [{ text: 'B' }] } });
  engines[0].onmessage({ data: { id: one.id, answers: [{ text: 'A' }] } });
  assert.equal((await first).answers[0].text, 'A');
  assert.equal((await second).answers[0].text, 'B');

  const failed = ask('c');
  engines[0].onmessage({ data: { id: engines[0].sent[2].id, error: 'offline engine failed' } });
  assert.match((await failed).error, /failed/);
  assert.ok(engines[0].stopped);

  const stuck = ask('d');
  assert.equal(engines.length, 2);
  await world.run(14000);
  assert.match((await stuck).error, /too long/);
  assert.ok(engines[1].stopped);
  await world.run(120000);
  assert.ok(world.closed);
  assert.equal(listener({ type: 'offline_translate', id: 'x', lines: [] }, { id: 'fixture', tab: { id: 1 } }, () => {}), undefined);
});

test('a slow computer gets as many lines at once as it can finish in time', async () => {
  const { world, worker } = setup({ engines: ['offline'], packs: ['ja'] });
  // Half a second a line, one request at a time, and the 14 second limit from models.js.
  let busyUntil = 0;
  world.model = (message) => {
    const took = Math.max(world.now, busyUntil) - world.now + message.lines.length * 500;
    if (took <= 14000) busyUntil = world.now + took;
    return new Promise((resolve) => world.setTimeout(() => resolve(took > 14000 ? { error: 'offline engine took too long' } :
      { answers: message.lines.map(({ text }) => ({ text: 'OFF ' + text })) }), Math.min(took, 14000)));
  };
  let translated = 0;
  for (let i = 0; i < 240; i++) {
    world.setTimeout(() => worker.translate('こんにちは' + i, 1, { source: 'ja' }).then((answer) => { if (answer?.success) translated++; }), i * 250);
  }
  await world.run();
  // A minute of chat and the wait after it allow about 150. Requests of 40 lines used to give 40.
  assert.ok(translated > 120, `${translated} lines`);
});
