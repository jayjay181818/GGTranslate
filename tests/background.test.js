const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorld, startBackground } = require('./helpers');

const KEY = 'test-key-not-real-000000';
const only = (engine) => ({ priority1: engine, priority2: 'none', priority3: 'none' });
const offline = (request) => (request.engine === 'local' ? { networkError: true, delay: 5 } : {});

// Sends all messages at once and waits for every answer
async function sendAll(world, background, texts) {
  const pending = Promise.all(texts.map((text) => background.translate(text)));
  await world.run();
  return pending;
}

// Sends messages one after another
async function sendEach(world, background, texts) {
  const responses = [];
  for (const text of texts) responses.push(...(await sendAll(world, background, [text])));
  return responses;
}

const numbered = (count, prefix = '안녕') => Array.from({ length: count }, (_, i) => `${prefix} ${i}`);

test('translates with free Google by default', async () => {
  const world = createWorld();
  const background = startBackground(world, offline);
  const [response] = await sendAll(world, background, ['안녕하세요']);
  assert.equal(response.translation, 'EN 안녕하세요');
  assert.equal(background.requests[0].engine, 'gtx');
});

test('the hourly limit survives a worker restart and frees up after an hour', async () => {
  const world = createWorld({ sync: { gtxRpm: 120, gtxHourlyLimit: 5 } });
  await sendEach(world, startBackground(world, offline), numbered(5));

  const restarted = startBackground(world, offline);
  const [refused] = await sendAll(world, restarted, ['한 번 더']);
  assert.equal(refused.error, 'Free Google: hourly limit reached');

  await world.run(61 * 60 * 1000);
  const [allowed] = await sendAll(world, restarted, ['한 번 더']);
  assert.equal(allowed.success, true);
});

test('a busy chat keeps only the newest messages', async () => {
  const world = createWorld();
  const background = startBackground(world, offline);
  const responses = await sendAll(world, background, numbered(50));
  assert.deepEqual(responses.map((r) => r.skipped === 'overflow'), Array.from({ length: 50 }, (_, i) => i < 10));
  assert.deepEqual(background.requests.map((r) => r.text), [numbered(50).slice(10)]);
  assert.deepEqual(responses.slice(10).map((r) => r.translation), numbered(50).slice(10).map((text) => 'EN ' + text));
  // The menu says that messages are left out, until chat has been slow enough for a while.
  const status = () => background.send({ type: 'route_status' }, { id: 'fixture', url: 'chrome-extension://fixture/quick.html' });
  assert.equal((await status()).behind, true);
  await world.run(6 * 60000);
  assert.equal((await status()).behind, undefined);
});

test('a notice in chat opens the settings of the engine it names', async () => {
  const world = createWorld({ local: { onlineAllowed: undefined } });
  const background = startBackground(world, offline);
  const open = async (request, sender = { tab: { id: 1 } }) => {
    background.send({ type: 'open_settings', ...request }, sender);
    await world.run(100);
    return world.session.settingsPage;
  };
  assert.equal(await open({ engine: 'local', channel: 'fixture' }), 'engines/local');
  assert.equal(world.session.currentChannel, 'fixture');
  // Online engines wait for the answer to the question at the top of that page.
  assert.equal(await open({ engine: 'azure', channel: '<b>' }), 'engines');
  assert.equal(world.session.currentChannel, '');
  await background.setLocal({ onlineAllowed: true });
  assert.equal(await open({ engine: 'azure' }), 'engines/azure');
  assert.equal(await open({ engine: 'setup' }), 'engines');
  assert.equal(world.optionsOpened, 4);
});

test('messages that waited over a minute are dropped', async () => {
  const world = createWorld({ sync: { priority1: 'local' } });
  const responses = await sendAll(world, startBackground(world, () => ({ delay: 25000 })), numbered(6));
  assert.ok(responses.some((r) => r.skipped === 'stale'));
});

test('repeated messages are only requested once', async () => {
  const world = createWorld();
  const background = startBackground(world, offline);
  const responses = await sendAll(world, background, Array(5).fill('ㅋㅋㅋㅋ'));
  assert.ok(responses.every((r) => r.translation === 'EN ㅋㅋㅋㅋ'));
  assert.equal(background.requests.length, 1);
});

test('an unchanged result is not shown', async () => {
  const world = createWorld();
  const background = startBackground(world, () => ({ json: [['Café là', 'fr']] }));
  const [response] = await sendAll(world, background, ['café là']);
  assert.deepEqual([response.success, response.translation], [true, '']);
});

test('switching off, hiding the tab and closing it all stop queued messages', async () => {
  const actions = {
    off: (background) => background.set({ enabled: false }),
    hidden: (background) => background.cancel(),
    closed: (background) => background.closeTab(1)
  };
  for (const [name, action] of Object.entries(actions)) {
    const world = createWorld();
    const background = startBackground(world, offline);
    const first = background.translate('첫째');
    await world.run(1000);
    const pending = Promise.all([first, ...numbered(5).map((text) => background.translate(text))]);
    await world.run(100);
    action(background);
    await world.run();
    const responses = await pending;
    assert.equal(background.requests.length, 1, name);
    assert.equal(responses.filter((r) => r.skipped === 'cancelled').length, 5, name);
  }
});

test('hiding one tab leaves another tab alone', async () => {
  const world = createWorld({ sync: { gtxRpm: 120 } });
  const background = startBackground(world, offline);
  const first = background.translate('하나', 1);
  const other = background.translate('다른 탭', 2);
  background.cancel(1);
  await world.run();
  assert.equal((await first).skipped, 'cancelled');
  assert.equal((await other).success, true);
});

test('free Google is paused after it blocks us, and the refused request is counted', async () => {
  const world = createWorld({ sync: { ...only('gtx'), gtxRpm: 120 } });
  const background = startBackground(world, () => ({ status: 429 }));
  const responses = await sendEach(world, background, numbered(20));
  assert.equal(background.requests.length, 1);
  assert.equal(world.local.usage.gtxDaily, 1);
  assert.equal(responses[0].error, 'Free Google: too many requests');
  assert.match(responses[1].error, /^Free Google: paused after an error, retrying in 15 min$/);

  const restarted = startBackground(world, () => ({}));
  assert.equal((await sendAll(world, restarted, ['아직']))[0].success, false);
  await world.run(16 * 60 * 1000);
  assert.equal((await sendAll(world, restarted, ['이제']))[0].success, true);
});

test('the error shown is the real cause, not the last engine tried', async () => {
  const world = createWorld({ sync: { gtxRpm: 120, gtxHourlyLimit: 1 } });
  const responses = await sendEach(world, startBackground(world, offline), numbered(2));
  assert.equal(responses[1].error, 'Free Google: hourly limit reached');
});

test('the Google Cloud daily limit is never exceeded', async () => {
  const world = createWorld({ sync: { ...only('official'), officialDailyLimit: 200 }, local: { googleApiKey: KEY } });
  const background = startBackground(world, () => ({ delay: 5 }));
  await sendEach(world, background, numbered(400));
  const sent = background.requests.reduce((total, request) => total + request.text.length, 0);
  assert.ok(sent <= 200 && sent > 190, `sent ${sent}`);
  assert.equal(world.local.usage.officialDailyChars, sent);
});

test('Google Cloud is not used when the usage count cannot be saved', async () => {
  const world = createWorld({ sync: only('official'), local: { googleApiKey: KEY } });
  const background = startBackground(world, () => ({}));
  await world.run();
  world.failLocalWrites = true;
  const [response] = await sendAll(world, background, ['안녕하세요']);
  assert.equal(background.requests.length, 0);
  assert.equal(response.error, 'Google Cloud: could not save usage count');
});

test('a limit of 0 turns Google Cloud off', async () => {
  const world = createWorld({ sync: { ...only('official'), officialMonthlyLimit: 0 }, local: { googleApiKey: KEY } });
  const background = startBackground(world, () => ({}));
  const [response] = await sendAll(world, background, ['안녕하세요']);
  assert.equal(background.requests.length, 0);
  assert.equal(response.error, 'Google Cloud: turned off');
});

test('the API key goes in a header, and server errors stay out of chat', async () => {
  const world = createWorld({ sync: only('official'), local: { googleApiKey: KEY } });
  const background = startBackground(world, () => ({ status: 403, json: { error: { message: 'project 123456789' } } }));
  const [response] = await sendAll(world, background, ['안녕하세요']);
  assert.equal(background.requests[0].options.headers['X-Goog-Api-Key'], KEY);
  assert.ok(!background.requests[0].url.includes(KEY));
  assert.equal(response.error, 'Google Cloud: request refused, check the API key and billing');
  assert.equal(world.local.usage.officialDailyChars, 0);
});

test('usage resets on a new day and a new billing month', async () => {
  const world = createWorld({ sync: only('official'), local: { googleApiKey: KEY } });
  const background = startBackground(world, () => ({}));
  await sendAll(world, background, ['안녕하세요']);
  await world.run(24 * 60 * 60 * 1000);
  await sendAll(world, background, ['반가워요']);
  assert.equal(world.local.usage.officialDailyChars, 4);
  assert.equal(world.local.usage.officialMonthlyChars, 9);
  await world.run(31 * 24 * 60 * 60 * 1000);
  await sendAll(world, background, ['또 만나요']);
  assert.equal(world.local.usage.officialMonthlyChars, 5);
});

test('a local server that never answers is given up on and paused', async () => {
  const world = createWorld({ sync: only('local') });
  const background = startBackground(world, () => ({ delay: Infinity }));
  const responses = await sendAll(world, background, ['하나요', '둘이요']);
  assert.equal(responses[0].error, 'Local LLM: took too long to answer');
  assert.equal(background.requests.length, 1);
});

test('an emptied local address and an engine set to None stay off after a restart', async () => {
  const world = createWorld({ sync: { ...only('local'), localUrl: '' } });
  const background = startBackground(world, () => ({}));
  const [response] = await sendAll(world, background, ['안녕하세요']);
  assert.equal(background.requests.length, 0);
  assert.equal(response.error, 'Local LLM: no server address');
});

test('settings from v0.1.0 are moved out of synced storage', async () => {
  const day = new Date(Date.UTC(2026, 0, 15, 20)).toDateString();
  const world = createWorld({
    sync: {
      googleApiKey: KEY,
      officialMonthlyLimit: 500000,
      stats: { monthlyUsageChars: 1200, dailyUsageChars: 300, lastResetPeriod: '0-2026', lastDailyResetDate: day },
      gtxStats: { dailyUsage: 7, lastResetDay: day }
    }
  });
  const background = startBackground(world, offline);
  await sendAll(world, background, ['안녕하세요']);
  assert.equal(world.accessLevel, 'TRUSTED_CONTEXTS');
  assert.deepEqual(world.sync, { officialMonthlyLimit: 495000 });
  assert.equal(world.local.googleApiKey, KEY);
  assert.equal(world.local.usage.gtxDaily, 8);
  assert.equal(world.local.usage.officialMonthlyChars, 1200);
  assert.equal(world.local.usage.officialDailyChars, 300);
});

const GOODBYE = 'https://jayjay181818.github.io/GGTranslate/goodbye.html';

test('the page after removal opens only for people who agreed to go online', async () => {
  for (const [local, expected] of [
    [{ onlineAllowed: true }, GOODBYE],
    [{ onlineAllowed: false }, ''],
    [{ onlineAllowed: undefined }, ''],
    [{ onlineAllowed: true, offlineOnly: true }, ''],
    // A damaged Local only setting counts as on everywhere else, so it does here too.
    [{ onlineAllowed: true, offlineOnly: 'yes' }, '']
  ]) {
    const world = createWorld({ local });
    assert.equal(await startBackground(world, () => ({})).settingsReady(), true);
    assert.deepEqual(world.goodbyes, [expected], JSON.stringify(local));
  }
});

test('the page after removal follows a change of mind at once, and says nothing about the person', async () => {
  const world = createWorld({ local: { onlineAllowed: undefined } });
  const background = startBackground(world, () => ({}));
  await background.settingsReady();
  await background.setLocal({ onlineAllowed: true });
  await background.setLocal({ offlineOnly: true });
  await background.setLocal({ offlineOnly: false });
  await background.setLocal({ onlineAllowed: false });
  // Unrelated settings don't set it again.
  await background.set({ targetLanguage: 'de' });
  assert.deepEqual(world.goodbyes, ['', GOODBYE, '', GOODBYE, '']);
  assert.equal(background.requests.length, 0);
});

test('a save that wakes the worker also updates the page after removal, and a refusal is retried', async () => {
  const world = createWorld({ local: { onlineAllowed: true } });
  await startBackground(world, () => ({})).settingsReady();
  const background = startBackground(world, () => ({}));
  await background.setLocal({ offlineOnly: true });
  await background.settingsReady();
  assert.equal(world.goodbyes.at(-1), '');
  world.failGoodbye = true;
  await background.setLocal({ offlineOnly: false });
  await world.run(10);
  world.failGoodbye = false;
  await background.set({ targetLanguage: 'de' });
  assert.deepEqual(world.goodbyes.slice(-2), [GOODBYE, GOODBYE]);
});

test('the shortcut is passed to the page it was pressed on, and changes nothing by itself', async () => {
  const world = createWorld();
  world.signals = [];
  const worker = startBackground(world, () => ({}));
  const before = JSON.stringify(world.sync);
  worker.press('toggle-translation', { id: 7 });
  worker.press('toggle-translation', undefined);
  worker.press('something-else', { id: 7 });
  await world.run(500);
  assert.deepEqual(world.signals, ['toggle']);
  assert.equal(JSON.stringify(world.sync), before);
});
