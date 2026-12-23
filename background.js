// background.js - The Networker
importScripts('shared.js');

const GTX_API = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=';
const OFFICIAL_API = 'https://translation.googleapis.com/language/translate/v2';

const MAX_QUEUE = 10; // Chat moves on, so only the newest messages are worth translating
const MAX_WAIT_MS = 60 * 1000; // Drop a message that has waited longer than this
const MAX_CACHE = 500;
const MAX_TRANSLATION_CHARS = 1000;

const GOOGLE_TIMEOUT_MS = 10 * 1000;
const LOCAL_TIMEOUT_MS = 60 * 1000; // Local models can be slow to load
const LOCAL_MAX_TOKENS = 1024;

const BLOCKED_PAUSE_MS = 15 * 60 * 1000; // Google said "too many requests"
const REJECTED_PAUSE_MS = 5 * 60 * 1000; // Bad API key, API not enabled and similar
const LOCAL_TIMEOUT_PAUSE_MS = 60 * 1000;

const ENGINE_NAMES = { gtx: 'Free Google', official: 'Google Cloud', local: 'Local LLM' };

let settings = { ...DEFAULTS };
let googleApiKey = '';
let usage = currentUsage(null);
let usageLoaded = false; // Google Cloud is never used unless its usage count is known
let pausedUntil = {}; // engine -> time

const requestQueue = [];
const translationCache = new Map();
let currentJob = null;
let isProcessing = false;

// An error whose message is safe to show in chat. Details go to the console only.
class EngineError extends Error {
  constructor(message, { detail, pauseMs } = {}) {
    super(message);
    this.detail = detail;
    this.pauseMs = pauseMs;
  }
}

// --- Startup ---

const ready = loadState().catch((error) => console.error('Could not load settings:', error));

async function loadState() {
  // Keep the API key and usage counts away from the content script on Twitch.
  try {
    await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  } catch (error) {
    console.warn('Could not restrict local storage:', error);
  }
  await migrateFromV010();

  settings = await chrome.storage.sync.get(DEFAULTS);
  const local = await chrome.storage.local.get(['googleApiKey', 'usage', 'pausedUntil']);
  googleApiKey = local.googleApiKey || '';
  usage = currentUsage(local.usage);
  pausedUntil = local.pausedUntil || {};
  usageLoaded = true;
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

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.googleApiKey) {
    googleApiKey = changes.googleApiKey.newValue || '';
    resume('official');
  }
  if (area !== 'sync') return;

  for (const key of Object.keys(DEFAULTS)) {
    if (changes[key]) settings[key] = changes[key].newValue ?? DEFAULTS[key];
  }
  if (changes.enabled && !settings.enabled) cancelJobs(() => true);

  const localChanged = changes.localUrl || changes.localModel || changes.localPrompt;
  if (localChanged) resume('local');
  if (localChanged || changes.priority1 || changes.priority2 || changes.priority3) translationCache.clear();
});

// --- Messages from the content script ---

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'translate' && typeof request.text === 'string') {
    enqueue({ text: request.text, tabId: sender.tab?.id, queuedAt: Date.now(), sendResponse });
    return true; // The response is sent later
  }
  if (request.type === 'cancel') {
    cancelJobs((job) => job.tabId === sender.tab?.id);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => cancelJobs((job) => job.tabId === tabId));

chrome.action.onClicked.addListener(async (tab) => {
  await ready; // Settings must not open before an old API key has been moved
  chrome.tabs.sendMessage(tab.id, { type: 'toggle_settings' }, () => {
    // There is no content script outside Twitch, or before the page is refreshed after an update
    if (chrome.runtime.lastError) {
      console.log('Could not open settings on this tab:', chrome.runtime.lastError.message);
    }
  });
});

// --- Queue ---

function enqueue(job) {
  requestQueue.push(job);
  while (requestQueue.length > MAX_QUEUE) {
    requestQueue.shift().sendResponse({ success: false, skipped: 'overflow' });
  }
  processQueue();
}

function cancelJobs(matches) {
  if (currentJob && matches(currentJob)) currentJob.cancelled = true;
  for (let i = requestQueue.length - 1; i >= 0; i--) {
    if (matches(requestQueue[i])) {
      requestQueue.splice(i, 1)[0].sendResponse({ success: false, skipped: 'cancelled' });
    }
  }
}

async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;
  try {
    await ready;
    while (requestQueue.length > 0) {
      currentJob = requestQueue.shift();
      let response;
      try {
        response = await translate(currentJob);
      } catch (error) {
        console.error('Unexpected error:', error);
        response = { success: false, error: 'Translation failed' };
      }
      currentJob.sendResponse(response);
    }
  } finally {
    currentJob = null;
    isProcessing = false;
  }
}

async function translate(job) {
  if (job.cancelled || !settings.enabled) return { success: false, skipped: 'cancelled' };
  if (Date.now() - job.queuedAt > MAX_WAIT_MS) return { success: false, skipped: 'stale' };

  const text = job.text.trim();
  if (translationCache.has(text)) return { success: true, translation: remember(text, translationCache.get(text)) };

  const engines = [...new Set([settings.priority1, settings.priority2, settings.priority3])]
    .filter((engine) => engine in ENGINE_NAMES);
  if (engines.length === 0) return { success: false, error: 'No translation engine selected' };

  const problems = [];
  for (const engine of engines) {
    const problem = findProblem(engine, text.length);
    if (problem) {
      problems.push({ engine, ...problem });
      continue;
    }

    if (engine === 'gtx') {
      await waitForGtxTurn();
      if (job.cancelled) return { success: false, skipped: 'cancelled' };
    }

    try {
      const result = (await ENGINES[engine](text)).trim().slice(0, MAX_TRANSLATION_CHARS);
      if (!result) throw new EngineError('empty answer');
      // An unchanged result means there was nothing to translate
      const translation = result.toLowerCase() === text.toLowerCase() ? '' : result;
      return { success: true, translation: remember(text, translation) };
    } catch (error) {
      const known = error instanceof EngineError;
      console.warn(`${ENGINE_NAMES[engine]} failed:`, known ? error.message : error, error.detail || '');
      if (error.pauseMs) await pause(engine, error.pauseMs);
      problems.push({ engine, reason: known ? error.message : 'could not connect' });
    }
  }

  // Show the first real problem, not just the last engine tried. An engine that was
  // never set up only matters when nothing else went wrong.
  const shown = problems.find((p) => !p.notSetUp) || problems[0];
  return { success: false, error: `${ENGINE_NAMES[shown.engine]}: ${shown.reason}` };
}

// Keeps the most recently used translations
function remember(text, translation) {
  translationCache.delete(text);
  translationCache.set(text, translation);
  if (translationCache.size > MAX_CACHE) translationCache.delete(translationCache.keys().next().value);
  return translation;
}

// --- Limits ---

// Returns why an engine can't be used right now, or null
function findProblem(engine, chars) {
  usage = currentUsage(usage);

  if (engine === 'gtx') {
    if (settings.gtxDailyLimit <= 0 || settings.gtxHourlyLimit <= 0) return { reason: 'turned off', notSetUp: true };
    if (usage.gtxDaily >= settings.gtxDailyLimit) return { reason: 'daily limit reached' };
    if (usage.gtxTimestamps.length >= settings.gtxHourlyLimit) return { reason: 'hourly limit reached' };
  }
  if (engine === 'official') {
    if (!googleApiKey) return { reason: 'no API key', notSetUp: true };
    if (settings.officialDailyLimit <= 0 || settings.officialMonthlyLimit <= 0) return { reason: 'turned off', notSetUp: true };
    if (!usageLoaded) return { reason: 'usage count unavailable' };
    if (usage.officialMonthlyChars + chars > settings.officialMonthlyLimit) return { reason: 'monthly limit reached' };
    if (usage.officialDailyChars + chars > settings.officialDailyLimit) return { reason: 'daily limit reached' };
  }
  if (engine === 'local' && !settings.localUrl) return { reason: 'no server address', notSetUp: true };

  if (pausedUntil[engine] > Date.now()) {
    const minutes = Math.ceil((pausedUntil[engine] - Date.now()) / 60000);
    return { reason: `paused after an error, retrying in ${minutes} min` };
  }
  return null;
}

async function waitForGtxTurn() {
  const rpm = Math.max(1, Math.min(settings.gtxRpm, 120));
  const lastRequest = usage.gtxTimestamps.at(-1) || 0;
  const delay = lastRequest + 60000 / rpm - Date.now();
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
}

function saveUsage() {
  return chrome.storage.local.set({ usage });
}

async function pause(engine, ms) {
  pausedUntil[engine] = Date.now() + ms;
  await chrome.storage.local.set({ pausedUntil }).catch((error) => console.warn('Could not save pause:', error));
}

function resume(engine) {
  if (!pausedUntil[engine]) return;
  delete pausedUntil[engine];
  chrome.storage.local.set({ pausedUntil }).catch((error) => console.warn('Could not save pause:', error));
}

// --- Engines ---

const ENGINES = { gtx: fetchGtx, official: fetchOfficial, local: fetchLocal };

async function fetchWithTimeout(url, options, timeoutMs, pauseMs) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new EngineError('took too long to answer', { pauseMs });
    throw new EngineError('could not connect', { detail: error.message });
  }
}

async function fetchGtx(text) {
  // Count every attempt, so requests that Google refuses use up the limits too
  usage.gtxTimestamps.push(Date.now());
  usage.gtxDaily += 1;
  await saveUsage().catch((error) => console.warn('Could not save usage count:', error));

  const response = await fetchWithTimeout(GTX_API + encodeURIComponent(text), {}, GOOGLE_TIMEOUT_MS);
  if (!response.ok) {
    const blocked = [403, 429, 503].includes(response.status);
    throw new EngineError(blocked ? 'too many requests' : `error ${response.status}`, {
      pauseMs: blocked ? BLOCKED_PAUSE_MS : undefined
    });
  }

  const data = await readJson(response);
  if (!Array.isArray(data?.[0])) throw new EngineError('unexpected answer');
  return data[0].map((part) => part[0] || '').join('');
}

async function fetchOfficial(text) {
  // Count before sending. If the count can't be saved, saveUsage throws and nothing is sent.
  addOfficialUsage(text.length);
  try {
    await saveUsage();
  } catch (error) {
    addOfficialUsage(-text.length);
    throw new EngineError('could not save usage count', { detail: error.message });
  }

  const response = await fetchWithTimeout(OFFICIAL_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleApiKey },
    body: JSON.stringify({ q: text, target: 'en', format: 'text' })
  }, GOOGLE_TIMEOUT_MS);

  if (!response.ok) {
    addOfficialUsage(-text.length); // Google doesn't charge for refused requests
    await saveUsage();
    const detail = (await response.text()).slice(0, 500);
    if (response.status === 429) throw new EngineError('too many requests', { detail, pauseMs: REJECTED_PAUSE_MS });
    if (response.status < 500) throw new EngineError('request refused, check the API key', { detail, pauseMs: REJECTED_PAUSE_MS });
    throw new EngineError(`error ${response.status}`, { detail });
  }

  const data = await readJson(response);
  const translation = data?.data?.translations?.[0]?.translatedText;
  if (typeof translation !== 'string') throw new EngineError('unexpected answer');
  return translation;
}

function addOfficialUsage(chars) {
  usage.officialDailyChars = Math.max(0, usage.officialDailyChars + chars);
  usage.officialMonthlyChars = Math.max(0, usage.officialMonthlyChars + chars);
}

async function fetchLocal(text) {
  const response = await fetchWithTimeout(settings.localUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: settings.localModel,
      messages: [
        { role: 'system', content: settings.localPrompt },
        { role: 'user', content: text }
      ],
      temperature: 0.3,
      max_tokens: LOCAL_MAX_TOKENS
    })
  }, LOCAL_TIMEOUT_MS, LOCAL_TIMEOUT_PAUSE_MS);

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new EngineError(response.status === 403 ? 'server refused the extension' : `error ${response.status}`, { detail });
  }

  const data = await readJson(response);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new EngineError('unexpected answer');
  return content.replace(/<think>[\s\S]*?<\/think>/g, ''); // Some models include their reasoning
}

async function readJson(response) {
  try {
    return await response.json();
  } catch (error) {
    if (error.name === 'TimeoutError') throw new EngineError('took too long to answer');
    throw new EngineError('unexpected answer', { detail: error.message });
  }
}
