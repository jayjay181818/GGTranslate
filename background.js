// MV3 worker. Keep network access and all credentials out of content scripts.
importScripts('languages.js');
importScripts('shared.js');
importScripts('browser-engine.js');
importScripts('providers.js');
importScripts('limits.js');
importScripts('queue.js');

let settings;
let savedSettings;
let device;
let azureAllowed = false;
let usage;
let pausedUntil = {};
let startup;
let settingsRevision = 0;
let stats = {};

// --- Startup ---

// Before 0.2.1, not saving any settings meant Local LLM was the third engine.
// Use a device-only flag so this upgrade doesn't opt in another installation.
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason === 'update' && ['0.1.0', '0.2.0'].includes(previousVersion)) {
    chrome.storage.sync.get('priority3').then(({ priority3 }) => {
      if (priority3 === undefined) return chrome.storage.local.set({ legacyLocalFallback: true });
    }).catch((error) => console.warn('Could not keep the old fallback:', error));
  }
  // Wait for an extension event before using storage. During an unpacked
  // reload the worker script can run before Chrome registers its APIs.
  ensureReady();
});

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
  let revision, saved, local, allowed;
  do {
    revision = settingsRevision;
    [saved, local, allowed] = await Promise.all([
      chrome.storage.sync.get(Object.keys(DEFAULTS)),
      chrome.storage.local.get([...LOCAL_FIELDS, 'usage', 'providerUsage', 'pausedUntil']),
      chrome.permissions?.contains(AZURE_PERMISSION)
    ]);
  } while (revision !== settingsRevision);
  azureAllowed = Boolean(allowed);
  usage = { ...local.usage, ...local.providerUsage };
  pausedUntil = local.pausedUntil || {};
  savedSettings = saved;
  device = Object.fromEntries(LOCAL_FIELDS.map((key) => [key, local[key]]));
  settings = effectiveSettings();
  if (chrome.storage.session) {
    // Only aggregate diagnostics survive worker sleep. Never persist chat text.
    stats = (await chrome.storage.session.get('engineStats').catch(() => ({}))).engineStats || {};
  }
}

function effectiveSettings() {
  const offline = device.offlineOnly !== undefined && device.offlineOnly !== false;
  return resolveSettings(savedSettings, device.legacyLocalFallback, offline);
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

function invalidate() {
  translationCache.clear();
  cancelJobs(() => true);
  scheduleRecovery();
}

chrome.storage.onChanged.addListener((changes, area) => {
  const fields = area === 'sync' ? Object.keys(DEFAULTS) : area === 'local' ? LOCAL_FIELDS : [];
  const changed = fields.filter((key) => changes[key]);
  if (!changed.length) return;
  settingsRevision++;
  if (!settings) return;
  const target = area === 'sync' ? savedSettings : device;
  const previous = settings;
  // A first save writes empty key fields and unchecked switches explicitly.
  // Treat those as unchanged. A malformed privacy guard still fails closed.
  const deviceValue = (key, value) => {
    if (value !== undefined) return value;
    return Object.values(SECRET_KEYS).includes(key) ? '' : false;
  };
  const different = area === 'sync' ? [] : changed.filter((key) =>
    deviceValue(key, target[key]) !== deviceValue(key, changes[key].newValue));
  for (const key of changed) {
    if (changes[key].newValue === undefined) delete target[key];
    else target[key] = changes[key].newValue;
  }
  settings = effectiveSettings();
  for (const key of Object.keys(DEFAULTS)) {
    if (settings[key] !== previous[key]) different.push(key);
  }
  if (different.includes('googleApiKey')) resume('official');
  if (different.some((key) => ['azureApiKey', 'azureRegion'].includes(key))) resume('azure');
  if (different.some((key) => ['localUrl', 'localModel', 'localPrompt', 'localPreset'].includes(key))) resume('local');
  if (different.includes('relayEnabled')) resume('deepl');
  if (different.some((key) => !['showEngine', 'color', 'legacyLocalFallback'].includes(key))) invalidate();
});

function permissionChanged({ origins }, allowed) {
  if (!origins?.includes(AZURE_PERMISSION.origins[0])) return;
  settingsRevision++;
  azureAllowed = allowed;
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
    last: stats[engine]
  }]));
}

function record(engine, count, ms, error) {
  stats[engine] = {
    requests: (stats[engine]?.requests || 0) + 1, count, ms, error,
    at: Date.now()
  };
  chrome.storage.session?.set({ engineStats: stats }).catch(() => {});
}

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
    enqueue({ text, source }, { tabId: sender.tab.id, documentId: sender.documentId,
      rowId: request.id, channel: request.channel, sendResponse });
    return true;
  }
  if (sender.tab && (request.type === 'cancel' || (request.type === 'cancel_row' && Number.isSafeInteger(request.id)))) {
    cancelJobs((waiter) => waiter.tabId === sender.tab.id && waiter.documentId === sender.documentId &&
      (request.type === 'cancel' || request.id === waiter.rowId));
    return;
  }
  if (request.type === 'pack_ready' && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('popup.html')) {
    scheduleRecovery();
    sendResponse(true);
    return;
  }
  // Only our standalone settings page can ask for diagnostics or send a test.
  if (!['engine_status', 'engine_test'].includes(request.type) || sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL('popup.html')) return;
  ensureReady().then(async (ready) => {
    if (!ready) return sendResponse({ error: 'Could not load settings' });
    if (request.type === 'engine_status') return sendResponse(engineStatus());
    const engine = request.engine;
    if (!engineOrder(settings).includes(engine)) return sendResponse({ error: 'Choose this engine and save first' });
    if (settings.offlineOnly && !DEVICE_ENGINES.has(engine)) return sendResponse({ error: 'Blocked by Local only' });
    if (request.retry && engine !== 'gtx') await resume(engine);
    const source = Object.hasOwn(SAMPLES, request.source) ? request.source : 'ja';
    if (source === settings.targetLanguage) return sendResponse({ error: 'Choose a different source language' });
    enqueue({ text: SAMPLES[source], source, test: engine }, { tabId: sender.tab?.id, sendResponse });
  }).catch(() => sendResponse({ error: 'Could not run diagnostics' }));
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => cancelJobs((waiter) => waiter.tabId === tabId));
chrome.action.onClicked.addListener(async (tab) => {
  // A content script can identify a VOD's owner without broad tabs access.
  const reply = await chrome.tabs.sendMessage(tab.id, { type: 'get_channel' }).catch(() => null);
  await chrome.storage.session.set({ currentChannel: reply?.channel || '' }).catch(() => {});
  await chrome.runtime.openOptionsPage();
});
