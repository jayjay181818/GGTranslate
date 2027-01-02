// MV3 worker. Keep network access and all credentials out of content scripts.
importScripts('text.js');
importScripts('languages.js');
importScripts('shared.js');
importScripts('games.js');
importScripts('browser-engine.js');
importScripts('providers.js');
importScripts('limits.js');
importScripts('queue.js');

let settings;
let savedSettings;
let device;
let grantedOrigins = new Set();
let usage;
let pausedUntil = {};
let startup;
let settingsRevision = 0;
let stats = {};
let today = {};

// --- Startup ---

// Before 0.2.1, not saving any settings meant Local LLM was the third engine.
// Use a device-only flag so this upgrade doesn't opt in another installation.
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  // Latin detection became the default in 0.5.0. It can send more chat to an
  // online engine, so an existing installation has to choose it.
  if (reason === 'update' && /^0\.[1-4]\./.test(previousVersion)) {
    chrome.storage.sync.get('detectLatin').then(({ detectLatin }) => {
      if (detectLatin === undefined) return chrome.storage.sync.set({ detectLatin: false });
    }).catch((error) => console.warn('Could not keep the language filter:', error));
  }
  if (reason === 'update' && ['0.1.0', '0.2.0'].includes(previousVersion)) {
    chrome.storage.sync.get('priority3').then(({ priority3 }) => {
      if (priority3 === undefined) return chrome.storage.local.set({ legacyLocalFallback: true });
    }).catch((error) => console.warn('Could not keep the old fallback:', error));
  }
  // Anyone who used a version before 0.9.0 already chose their engines.
  if (reason === 'update' && /^0\.[1-8]\./.test(previousVersion)) {
    chrome.storage.local.get('onlineAllowed').then(({ onlineAllowed }) => {
      if (onlineAllowed === undefined) return chrome.storage.local.set({ onlineAllowed: true });
    }).catch((error) => console.warn('Could not keep online translation on:', error));
  }
  // Before 0.15.0 a busy chat backup only helped Free Google, and only from first place. Behind
  // another engine it did nothing, so it mustn't start sending chat online without being chosen again.
  if (reason === 'update' && /^0\.(?:\d|1[0-4])\./.test(previousVersion)) {
    ensureReady().then((loaded) => {
      if (loaded && device.busyEngine && engineOrder(settings)[0] !== 'gtx') return chrome.storage.local.set({ busyEngine: '' });
    }).catch((error) => console.warn('Could not turn the unused backup off:', error));
  }
  // Wait for an extension event before using storage. During an unpacked
  // reload the worker script can run before Chrome registers its APIs.
  const ready = ensureReady();
  if (reason === 'install') ready.then(welcome).catch((error) => console.warn('Could not finish setting up:', error));
});

// Put the browser's own translator first on a new installation, if there is one.
// An engine order synced from another computer always wins. Then open settings, to
// ask before any chat goes online and to offer the language packs.
async function welcome(ready) {
  if (!ready) return;
  const synced = await chrome.storage.sync.get(null);
  // Start with the browser's language, unless there are settings from another computer.
  const own = ownTarget(chrome.i18n?.getUILanguage());
  const target = Object.keys(synced).length || !own ? settings.targetLanguage : own;
  // The example dictionary is in English, so someone reading another language starts an empty one.
  if (target !== settings.targetLanguage) await chrome.storage.sync.set(toSync({ targetLanguage: target, slangTarget: target, slangDictionary: '' }));
  const { supported } = synced.priority1 !== undefined ? {} :
    await askModels({ type: 'model_support', target }, new AbortController().signal).catch(() => ({}));
  await chrome.storage.local.set({ browserPairs: [], ...(supported && { onDeviceFirst: true }) });
  if (engineOrder(settings).some(isOnline)) await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
}

// Share one startup attempt. On failure, reject this batch without making
// requests or writing empty counts. The next message can try storage again.
function ensureReady() {
  if (!startup) {
    startup = loadState().then(() => true).catch((error) => {
      console.error('Could not load settings:', error);
      startup = null;
      return false;
    });
  }
  return startup;
}

async function loadState() {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await migrateFromV010();
  let revision, saved, local, granted;
  do {
    revision = settingsRevision;
    [saved, local, granted] = await Promise.all([
      chrome.storage.sync.get(Object.keys(DEFAULTS)),
      chrome.storage.local.get([...LOCAL_FIELDS, 'usage', 'providerUsage', 'pausedUntil', 'today']),
      chrome.permissions?.getAll()
    ]);
  } while (revision !== settingsRevision);
  grantedOrigins = new Set(granted?.origins);
  usage = { ...local.usage, ...local.providerUsage };
  pausedUntil = local.pausedUntil || {};
  // Messages can arrive, and be counted, while this is still loading.
  today = addCounts(local.today, today);
  savedSettings = saved;
  device = Object.fromEntries(LOCAL_FIELDS.map((key) => [key, local[key]]));
  settings = effectiveSettings();
  if (chrome.storage.session) {
    // Only aggregate diagnostics survive worker sleep. Never persist chat text.
    stats = (await chrome.storage.session.get('engineStats').catch(() => ({}))).engineStats || {};
  }
  updateBadge();
  updateGoodbye();
  if (grantedOrigins.has(PACK_PERMISSION.origins[0])) releasePackAccess();
}

function effectiveSettings(saved = savedSettings, local = device) {
  const offline = local.offlineOnly !== undefined && local.offlineOnly !== false;
  return resolveSettings(saved, local, offline);
}

// v0.1.0 kept the API key and usage counts in synced storage. Move them to this computer.
async function migrateFromV010() {
  const oldKeys = ['googleApiKey', 'stats', 'gtxStats'];
  const old = await chrome.storage.sync.get([...oldKeys, 'officialMonthlyLimit']);
  const local = await chrome.storage.local.get(['googleApiKey', 'usage']);
  const move = {};

  if (local.googleApiKey === undefined && old.googleApiKey) move.googleApiKey = old.googleApiKey;
  if (!local.usage && (old.stats || old.gtxStats)) {
    move.usage = {
      gtxDay: old.gtxStats?.lastResetDay,
      gtxDaily: old.gtxStats?.dailyUsage,
      officialDay: old.stats?.lastDailyResetDate,
      officialDailyChars: old.stats?.dailyUsageChars,
      officialMonth: old.stats?.lastResetPeriod,
      officialMonthlyChars: old.stats?.monthlyUsageChars
    };
  }
  if (Object.keys(move).length > 0) await chrome.storage.local.set(move);

  if (oldKeys.some((key) => key in old)) {
    // 500,000 was the old default. It left no safety margin.
    if (old.officialMonthlyLimit === FREE_TIER_CHARS) {
      await chrome.storage.sync.set({ officialMonthlyLimit: DEFAULTS.officialMonthlyLimit });
    }
    await chrome.storage.sync.remove(oldKeys);
  }
}

let recoveryTimer;
let routeToken = crypto.randomUUID();
function scheduleRecovery() {
  // A save can change both sync and device storage. Send a single signal after
  // they settle. No URLs, keys, preferences or chat data cross this boundary.
  routeToken = crypto.randomUUID();
  if (!chrome.tabs.query) return;
  clearTimeout(recoveryTimer);
  recoveryTimer = setTimeout(async () => {
    const tabs = await chrome.tabs.query({}).catch(() => []);
    for (const { id } of tabs) {
      if (id >= 0) chrome.tabs.sendMessage(id, { type: 'routes_changed', routeToken }).catch(() => {});
    }
  }, 150);
}

// Keep a lasting sign that nothing can translate, since the chat notice fades.
let badge;
function updateBadge() {
  const status = routeStatus();
  const text = status.state === 'blocked' ? '!' : '';
  if (badge === text || !chrome.action?.setBadgeText) return;
  badge = text;
  Promise.all([
    chrome.action.setBadgeText({ text }),
    chrome.action.setBadgeBackgroundColor({ color: '#b45309' }),
    chrome.action.setTitle({ title: text ? `GGTranslate · ${status.message}` : 'GGTranslate' })
  ]).catch(() => { badge = undefined; });
}

// When someone removes GGTranslate, the browser can open a page that asks why. Its address
// is the same for everyone. Removing it must not go online for anyone who said no to that
// or turned on Local only, so for them no page is set.
const GOODBYE_PAGE = 'https://jayjay181818.github.io/GGTranslate/goodbye.html';
let goodbye;
function updateGoodbye() {
  const page = device.onlineAllowed === true && !settings.offlineOnly ? GOODBYE_PAGE : '';
  if (goodbye === page || !chrome.runtime.setUninstallURL) return;
  goodbye = page;
  chrome.runtime.setUninstallURL(page).catch((error) => {
    goodbye = undefined;
    console.warn('Could not set the page for after removal:', error);
  });
}

function routeStatus() {
  if (!settings.enabled) return { state: 'off' };
  const checks = engineOrder(settings).map((engine) => ({ engine, problem: findProblem(engine, 1) }));
  const prepare = checks.some(({ problem }) => problem?.prepare);
  const ready = checks.find(({ problem }) => !problem);
  if (ready) {
    const left = ready.engine === 'gtx' && Math.max(0, settings.gtxHourlyLimit - currentUsage(usage).gtxTimestamps.length);
    // Packs only cover the languages someone chose. With nothing after them, the rest stays as it is.
    const some = checks.every(({ engine, problem }) => problem || ['browser', 'offline'].includes(engine));
    return { state: 'ready', message: ENGINE_NAMES[ready.engine], ...(fallingBehind() && { behind: true }), ...(some && { some }), ...(prepare && { prepare }), ...(ready.engine === 'gtx' && { left, limit: settings.gtxHourlyLimit }) };
  }
  const shown = mainProblem(checks.map(({ engine, problem }) => ({ engine, ...problem })));
  if (!shown) return { state: 'blocked', message: t('No translation engine selected') };
  const times = checks.map(({ problem }) => problem.retryAt).filter(Boolean);
  return {
    state: 'blocked', message: `${ENGINE_NAMES[shown.engine]}: ${shown.reason}`,
    ...(times.length && { retryAt: Math.min(...times) })
  };
}

function invalidate() {
  translationCache.clear();
  cancelEverything();
  scheduleRecovery();
}

chrome.storage.onChanged.addListener((changes, area) => {
  const fields = area === 'sync' ? Object.keys(DEFAULTS) : area === 'local' ? LOCAL_FIELDS : [];
  const changed = fields.filter((key) => changes[key]);
  if (!changed.length) return;
  settingsRevision++;
  if (!settings) {
    // Saving often wakes a sleeping worker. The new values are loaded with the
    // rest of its state, but a pause saved earlier must still be lifted. Lines
    // that arrived meanwhile already use the new settings, so keep them.
    ensureReady().then((ready) => ready && settingsChanged(changes, changed, area, scheduleRecovery));
    return;
  }
  leftOut = [];
  const target = area === 'sync' ? savedSettings : device;
  for (const key of changed) {
    if (changes[key].newValue === undefined) delete target[key];
    else target[key] = changes[key].newValue;
  }
  settings = effectiveSettings();
  updateGoodbye();
  settingsChanged(changes, changed, area);
});

// The previous values come from the event, so this also works after a restart.
function settingsChanged(changes, changed, area, refresh = invalidate) {
  const before = { ...(area === 'sync' ? savedSettings : device) };
  for (const key of changed) {
    if (changes[key].oldValue === undefined) delete before[key];
    else before[key] = changes[key].oldValue;
  }
  const previous = area === 'sync' ? effectiveSettings(before) : effectiveSettings(savedSettings, before);
  // A first save writes empty key fields and unchecked switches explicitly.
  // Treat those as unchanged. A malformed privacy guard still fails closed.
  const deviceValue = (key, value) => {
    if (value !== undefined) return value;
    if (key === 'busyEngine') return '';
    return Object.values(SECRET_KEYS).includes(key) ? '' : false;
  };
  const different = area === 'sync' ? [] : changed.filter((key) =>
    deviceValue(key, before[key]) !== deviceValue(key, changes[key].newValue));
  for (const key of Object.keys(DEFAULTS)) {
    if (settings[key] !== previous[key]) different.push(key);
  }
  if (different.includes('googleApiKey')) resume('official');
  if (different.some((key) => ['azureApiKey', 'azureRegion'].includes(key))) resume('azure');
  if (different.some((key) => ['localUrl', 'localModel', 'localPrompt', 'localPreset'].includes(key))) resume('local');
  if (different.includes('relayEnabled')) resume('deepl');
  // The dictionary is read for every line, so a correction needs no fresh start.
  if (different.some((key) => !key.startsWith('slang') &&
    ![...DISPLAY_FIELDS, ...COMPOSE_FIELDS, 'askButton', 'legacyLocalFallback', 'channels', 'channelMode'].includes(key))) {
    refresh();
  } else if (different.some((key) => ['channels', 'channelMode'].includes(key))) {
    cancelJobs((waiter) => waiter.channel !== undefined && !allowedChannel(settings, waiter.channel));
  }
  updateBadge();
}

function permissionChanged({ origins }, allowed) {
  if (!origins?.length) return;
  settingsRevision++;
  for (const origin of origins) grantedOrigins[allowed ? 'add' : 'delete'](origin);
  // A pack download borrows access briefly. Take it back when the tab is done or closed.
  if (allowed && origins.includes(PACK_PERMISSION.origins[0])) releasePackAccess({});
  // It must not cancel waiting chat.
  if (!origins.some((origin) => origin === AZURE_PERMISSION.origins[0] || origin === serverOrigin(settings.localUrl))) return;
  invalidate();
}
chrome.permissions?.onAdded.addListener((permissions) => permissionChanged(permissions, true));
chrome.permissions?.onRemoved.addListener((permissions) => permissionChanged(permissions, false));

function engineStatus() {
  const selected = engineOrder(settings);
  return Object.fromEntries(Object.keys(PROVIDERS).map((engine) => [engine, {
    selected: selected.includes(engine),
    problem: findProblem(engine, 1)?.reason,
    paused: pausedUntil[engine] > Date.now(),
    resting: findProblem(engine, 1)?.resting,
    last: stats[engine]
  }]));
}

function record(engine, count, ms, error, failed = false) {
  stats[engine] = {
    requests: (stats[engine]?.requests || 0) + 1, count, ms, error,
    // In a row. An answer or a new setting starts again from zero.
    failures: failed ? (stats[engine]?.failures || 0) + 1 : 0, at: Date.now()
  };
  chrome.storage.session?.set({ engineStats: stats }).catch(() => {});
}

// Totals for the toolbar. They hold no text, and start again each day.
const COUNTS = ['translated', 'cached', 'failed'];
function addCounts(saved, extra) {
  const day = dayKey();
  const from = (counts, key) => counts?.day === day && Number.isSafeInteger(counts[key]) ? counts[key] : 0;
  return { day, ...Object.fromEntries(COUNTS.map((key) => [key, from(saved, key) + from(extra, key)])) };
}

let savingCounts;
function count(key, amount = 1) {
  if (amount <= 0) return;
  today = addCounts(today);
  today[key] += amount;
  saveCounts();
}

// In busy chat, one write at a time carries everything counted since the last.
function saveCounts() {
  if (!settings || savingCounts) return;
  const saved = today;
  savingCounts = Promise.resolve(chrome.storage.local.set({ today })).catch(() => console.warn('Could not save today’s totals'))
    .then(() => {
      savingCounts = undefined;
      if (JSON.stringify(today) !== JSON.stringify(saved)) saveCounts();
    });
}

function toolbarStatus() {
  return {
    engines: engineOrder(settings).map((engine) => ({ engine, name: ENGINE_NAMES[engine], problem: findProblem(engine, 1)?.reason })),
    today: addCounts(today)
  };
}

// The shortcut only does something on a Twitch page, which saves the change and says so in chat.
chrome.commands?.onCommand.addListener((command, tab) => {
  if (command === 'toggle-translation' && tab?.id >= 0) chrome.tabs.sendMessage(tab.id, { type: 'toggle' }).catch(() => {});
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'settings_ready') {
    ensureReady().then(sendResponse);
    return true;
  }
  if (request.type === 'translate' && typeof request.text === 'string' && sender.tab) {
    const source = /^[a-z]{2,3}$/.test(request.source || '') ? request.source : '';
    const text = request.text.trim().normalize('NFC');
    if (!text || text.length > 2000) {
      sendResponse({ skipped: 'invalid' });
      return;
    }
    enqueue({ text, source, assume: request.assume === true ? source : '', game: readGame(request.game) }, { tabId: sender.tab.id, documentId: sender.documentId,
      rowId: request.id, channel: request.channel || '', asked: request.asked === true, sendResponse });
    return true;
  }
  // The unsent draft in the chat box, only while "Translate what I type" is on.
  if (request.type === 'translate_draft' && typeof request.text === 'string' && sender.tab) {
    const text = request.text.trim().normalize('NFC');
    if (!text || text.length > 500 || !isTarget(request.target) || !Object.hasOwn(LANGUAGES, request.source)) {
      sendResponse({ skipped: 'invalid' });
      return;
    }
    enqueue({ text, source: request.source, target: request.target, guessed: request.guessed === true, draft: true, game: readGame(request.game) }, {
      tabId: sender.tab.id, documentId: sender.documentId, rowId: request.id, channel: request.channel || '', sendResponse });
    return true;
  }
  if (sender.tab && (request.type === 'cancel' || (request.type === 'cancel_row' && Number.isSafeInteger(request.id)))) {
    cancelJobs((waiter) => waiter.tabId === sender.tab.id && waiter.documentId === sender.documentId &&
      (request.type === 'cancel' || request.id === waiter.rowId));
    return;
  }
  // A burst was too long for the page to send all of it. Only the number of lines gets here.
  if (request.type === 'left_out' && sender.tab && Number.isSafeInteger(request.lines) && request.lines > 0) {
    noteLeftOut(request.lines);
    return;
  }
  // Someone clicked the notice in chat.
  if (request.type === 'open_settings' && sender.tab) {
    const channel = /^[a-z0-9_]{1,25}$/.test(request.channel || '') ? request.channel : '';
    ensureReady().then(async (ready) => {
      // The question about online translation comes before any setting of an online engine.
      const direct = ready && Object.hasOwn(ENGINE_NAMES, request.engine || '') && (!isOnline(request.engine) || device.onlineAllowed === true);
      await chrome.storage.session.set({ currentChannel: channel, settingsPage: direct ? 'engines/' + request.engine : 'engines' });
      await chrome.runtime.openOptionsPage();
    }).catch((error) => console.warn('Could not open settings:', error));
    return;
  }
  // A pause or a limit has ended. Nothing else would tell the toolbar.
  if (request.type === 'check_routes' && sender.tab) {
    ensureReady().then((ready) => ready && updateBadge());
    return;
  }
  if (request.type === 'pack_ready' && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('popup.html')) {
    scheduleRecovery();
    sendResponse(true);
    return;
  }
  if (request.type === 'route_status' && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('quick.html')) {
    ensureReady().then((ready) => {
      if (ready) updateBadge();
      sendResponse(ready ? routeStatus() : null);
    });
    return true;
  }
  if (['toolbar_status', 'toolbar_clear'].includes(request.type) && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('quick.html')) {
    ensureReady().then(async (ready) => {
      if (ready && request.type === 'toolbar_clear') {
        translationCache.clear();
        today = addCounts();
        await chrome.storage.local.set({ today }).catch(() => {});
      }
      sendResponse(ready ? toolbarStatus() : null);
    });
    return true;
  }
  // Only our standalone settings page can ask for diagnostics or send a test.
  if (!['engine_status', 'engine_test'].includes(request.type) || sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL('popup.html')) return;
  ensureReady().then(async (ready) => {
    if (!ready) return sendResponse({ error: t('Could not load settings') });
    if (request.type === 'engine_status') return sendResponse(engineStatus());
    const engine = request.engine;
    if (!engineOrder(settings).includes(engine)) return sendResponse({ error: t('Choose this engine and save first') });
    if (settings.offlineOnly && !staysOnDevice(engine, settings.localUrl)) return sendResponse({ error: t('Blocked by Local only') });
    if (request.retry && engine !== 'gtx') await resume(engine);
    const source = Object.hasOwn(SAMPLES, request.source) ? request.source : 'ja';
    if (source === baseLanguage(settings.targetLanguage)) return sendResponse({ error: t('Choose a different source language') });
    enqueue({ text: SAMPLES[source], source, test: engine }, { tabId: sender.tab?.id, sendResponse });
  }).catch(() => sendResponse({ error: t('Could not run diagnostics') }));
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => cancelJobs((waiter) => waiter.tabId === tabId));
