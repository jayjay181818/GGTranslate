// background.js - The Networker
importScripts('shared.js');

const GTX_API = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=';
const OFFICIAL_API = 'https://translation.googleapis.com/language/translate/v2';

const MAX_QUEUE = 10; // Distinct messages, shared by all tabs
const MAX_WAITERS = 500; // Bound the number of callbacks held for one repeated message
const MAX_WAIT_MS = 60 * 1000; // Drop a message that has waited longer than this
const MAX_CACHE = 500;
const MAX_TRANSLATION_CHARS = 1000;

const GOOGLE_TIMEOUT_MS = 10 * 1000;
const LOCAL_TIMEOUT_MS = 60 * 1000; // Local models can be slow to load
const LOCAL_MAX_TOKENS = 1024;

const BLOCKED_PAUSE_MS = 15 * 60 * 1000; // Google said "too many requests"
const REJECTED_PAUSE_MS = 5 * 60 * 1000; // Bad API key, API not enabled and similar
const LOCAL_PAUSE_MS = 60 * 1000;

const ENGINE_NAMES = { gtx: 'Free Google', official: 'Google Cloud', local: 'Local LLM' };

let settings;
let savedSettings;
let legacyLocalFallback;
let googleApiKey = '';
let usage;
let pausedUntil = {}; // engine -> time
let startup;
let settingsRevision = 0;

const requestQueue = [];
const translationCache = new Map();
let currentJob = null;
let isProcessing = false;

// An error whose message is safe to show in chat. Details go to the console only.
class EngineError extends Error {
  constructor(message, { detail, pauseMs, refund } = {}) {
    super(message);
    this.detail = detail;
    this.pauseMs = pauseMs;
    this.refund = refund;
  }
}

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

  // Don't let a slow initial read overwrite a settings change mid-startup.
  let revision, saved, local;
  do {
    revision = settingsRevision;
    [saved, local] = await Promise.all([
      chrome.storage.sync.get(Object.keys(DEFAULTS)),
      chrome.storage.local.get(['googleApiKey', 'usage', 'pausedUntil', 'legacyLocalFallback'])
    ]);
  } while (revision !== settingsRevision);

  usage = local.usage;
  googleApiKey = local.googleApiKey || '';
  pausedUntil = local.pausedUntil || {};
  savedSettings = saved;
  legacyLocalFallback = local.legacyLocalFallback;
  settings = resolveSettings(savedSettings, legacyLocalFallback);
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
  if (area !== 'sync' && !(area === 'local' && (changes.googleApiKey || changes.legacyLocalFallback))) return;
  settingsRevision++;
  if (!settings) return; // loadState will read the new values

  const previous = settings;
  const oldKey = googleApiKey;
  if (area === 'sync') {
    for (const key of Object.keys(DEFAULTS)) {
      if (!changes[key]) continue;
      if (changes[key].newValue === undefined) delete savedSettings[key];
      else savedSettings[key] = changes[key].newValue;
    }
  } else {
    if (changes.googleApiKey) googleApiKey = changes.googleApiKey.newValue || '';
    if (changes.legacyLocalFallback) legacyLocalFallback = changes.legacyLocalFallback.newValue;
  }
  settings = resolveSettings(savedSettings, legacyLocalFallback);

  const changed = (key) => settings[key] !== previous[key];
  if (oldKey !== googleApiKey) resume('official');
  if (['localUrl', 'localModel', 'localPrompt'].some(changed)) resume('local');
  if (oldKey !== googleApiKey || Object.keys(DEFAULTS).some((key) => key !== 'color' && changed(key))) {
    translationCache.clear();
    cancelJobs(() => true);
  }
});

// --- Messages from the content script ---

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'settings_ready') {
    ensureReady().then(sendResponse);
    return true;
  }
  if (request.type === 'translate' && typeof request.text === 'string') {
    enqueue(request.text.trim(), { tabId: sender.tab?.id, sendResponse });
    return true; // The response is sent later
  }
  if (request.type === 'cancel') {
    cancelJobs((waiter) => waiter.tabId === sender.tab?.id);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => cancelJobs((waiter) => waiter.tabId === tabId));

chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.sendMessage(tab.id, { type: 'toggle_settings' }, () => {
    // There is no content script outside Twitch, or before the page is refreshed after an update
    if (chrome.runtime.lastError) {
      console.log('Could not open settings on this tab:', chrome.runtime.lastError.message);
    }
  });
});

// --- Queue ---

const CANCELLED = { success: false, skipped: 'cancelled' };
const OVERFLOW = { success: false, skipped: 'overflow' };

function enqueue(text, waiter) {
  if (settings && !settings.enabled) return waiter.sendResponse(CANCELLED);
  if (translationCache.has(text)) {
    const translation = remember(text, translationCache.get(text));
    return waiter.sendResponse({ success: true, translation });
  }

  // One request can satisfy many copies of the same line, even across tabs.
  const match = currentJob?.text === text && !currentJob.controller.signal.aborted
    ? currentJob : requestQueue.find((job) => job.text === text);
  if (match) {
    if (match.waiters.length >= MAX_WAITERS) match.waiters.shift().sendResponse(OVERFLOW);
    match.waiters.push(waiter);
    return;
  }

  requestQueue.push({ text, queuedAt: Date.now(), waiters: [waiter], controller: new AbortController() });
  if (requestQueue.length > MAX_QUEUE) finish(requestQueue.shift(), OVERFLOW);
  processQueue();
}

function finish(job, response) {
  for (const waiter of job.waiters) waiter.sendResponse(response);
  job.waiters.length = 0;
}

function cancelJobs(matches) {
  for (const job of [currentJob, ...requestQueue]) {
    if (!job) continue;
    job.waiters = job.waiters.filter((waiter) => {
      if (!matches(waiter)) return true;
      waiter.sendResponse(CANCELLED);
      return false;
    });
    if (!job.waiters.length) {
      job.controller.abort();
      if (job !== currentJob) requestQueue.splice(requestQueue.indexOf(job), 1);
    }
  }
}

async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;
  try {
    if (!await ensureReady()) {
      while (requestQueue.length) finish(requestQueue.shift(), { success: false, error: 'Could not load settings' });
      return;
    }
    while (requestQueue.length) {
      currentJob = requestQueue.shift();
      let response;
      try {
        response = await translate(currentJob);
      } catch (error) {
        console.error('Unexpected error:', error);
        response = { success: false, error: 'Translation failed' };
      }
      finish(currentJob, response);
      currentJob = null;
    }
  } finally {
    isProcessing = false;
  }
}

async function translate({ text, queuedAt, controller: { signal } }) {
  if (signal.aborted || !settings.enabled) return CANCELLED;
  // Persist a clock correction even if the hourly bucket is full. Otherwise
  // each worker restart would reset its expiry to another hour from now.
  if (usage?.gtxTimestamps?.some((t) => t > Date.now())) {
    usage = { ...usage, gtxTimestamps: currentUsage(usage).gtxTimestamps };
    await saveUsage().catch((error) => console.warn('Could not save clock correction:', error));
  }
  const engines = [...new Set([settings.priority1, settings.priority2, settings.priority3])]
    .filter((engine) => Object.hasOwn(ENGINE_NAMES, engine));
  if (!engines.length) return { success: false, error: 'No translation engine selected' };

  const problems = [];
  for (const engine of engines) {
    if (signal.aborted) return CANCELLED;
    if (Date.now() - queuedAt > MAX_WAIT_MS) return { success: false, skipped: 'stale' };
    let problem = findProblem(engine, text.length);
    if (!problem && engine === 'gtx') {
      await waitForGtxTurn(signal);
      if (signal.aborted) return CANCELLED;
      if (Date.now() - queuedAt > MAX_WAIT_MS) return { success: false, skipped: 'stale' };
      // The wait can cross midnight. Check and charge the day of dispatch.
      problem = findProblem(engine, text.length);
    }
    if (problem) {
      problems.push({ engine, ...problem });
      continue;
    }

    try {
      const result = engine === 'local'
        ? await fetchLocal(text, signal)
        : await fetchGoogle(engine, text, signal);
      if (signal.aborted) return CANCELLED;
      const translated = result.trim().slice(0, MAX_TRANSLATION_CHARS);
      if (!translated) throw new EngineError('empty answer');
      const translation = translated.toLowerCase() === text.toLowerCase() ? '' : translated;
      return { success: true, translation: remember(text, translation) };
    } catch (error) {
      if (signal.aborted) return CANCELLED;
      const known = error instanceof EngineError;
      console.warn(`${ENGINE_NAMES[engine]} failed:`, known ? error.message : error, error.detail || '');
      if (error.pauseMs) await pause(engine, error.pauseMs);
      problems.push({ engine, reason: known ? error.message : 'could not connect' });
    }
  }

  // Show the first real problem, not just the last engine tried.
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
    if (usage.officialMonthlyChars + chars > settings.officialMonthlyLimit) return { reason: 'monthly limit reached' };
    if (usage.officialDailyChars + chars > settings.officialDailyLimit) return { reason: 'daily limit reached' };
  }
  if (engine === 'local') {
    if (!settings.localUrl) return { reason: 'no server address', notSetUp: true };
    if (!isAllowedLocalUrl(settings.localUrl)) return { reason: 'server must be on localhost or 127.0.0.1' };
  }

  if (pausedUntil[engine] > Date.now()) {
    // Bound pauses after the system clock has been set back.
    const maxPause = { gtx: BLOCKED_PAUSE_MS, official: REJECTED_PAUSE_MS, local: LOCAL_PAUSE_MS }[engine];
    if (pausedUntil[engine] - Date.now() > maxPause) pause(engine, maxPause);
    const minutes = Math.ceil((pausedUntil[engine] - Date.now()) / 60000);
    return { reason: `paused after an error, retrying in ${minutes} min` };
  }
  return null;
}

async function waitForGtxTurn(signal) {
  const rpm = Math.max(1, Math.min(settings.gtxRpm, 120));
  const lastRequest = usage.gtxTimestamps.at(-1) || 0;
  const delay = lastRequest + 60000 / rpm - Date.now();
  if (delay > 0) await new Promise((resolve) => {
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    const timer = setTimeout(done, delay);
    signal.addEventListener('abort', done, { once: true });
  });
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

// Keep cancellation separate from timeouts, including while reading the body.
// This also works on Chrome versions where a timeout looks like an AbortError.
async function requestJson(engine, url, options, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = engine === 'local' ? LOCAL_TIMEOUT_MS : GOOGLE_TIMEOUT_MS;
  const timer = setTimeout(abort, timeout);
  signal.addEventListener('abort', abort, { once: true });
  try {
    // Never forward chat or a key to a redirect target. Chrome hides the
    // status and Location of a cross-origin redirect behind "opaqueredirect".
    const response = await fetch(url, { ...options, redirect: 'manual', signal: controller.signal });
    const redirected = response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400);
    if (redirected || !response.ok) throw httpError(engine, response.status, redirected);
    if (engine === 'gtx' && response.headers?.get('content-type')?.includes('text/html')) {
      throw new EngineError('unexpected web page', { pauseMs: BLOCKED_PAUSE_MS });
    }
    return await response.json();
  } catch (error) {
    if (signal.aborted || error instanceof EngineError) throw error;
    const pauseMs = engine === 'local' ? LOCAL_PAUSE_MS : undefined;
    if (controller.signal.aborted || error.name === 'TimeoutError') {
      throw new EngineError('took too long to answer', { pauseMs });
    }
    if (error.name === 'SyntaxError') throw new EngineError('unexpected answer', { pauseMs });
    throw new EngineError('could not connect', { pauseMs });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

function httpError(engine, status, redirected) {
  if (engine === 'gtx') {
    if (redirected) return new EngineError('request redirected', { pauseMs: BLOCKED_PAUSE_MS });
    if ([403, 429, 503].includes(status)) return new EngineError('too many requests', { pauseMs: BLOCKED_PAUSE_MS });
    return new EngineError(`error ${status}`);
  }
  if (engine === 'official') {
    if (redirected) return new EngineError('request redirected', { pauseMs: REJECTED_PAUSE_MS });
    const refused = { pauseMs: REJECTED_PAUSE_MS, refund: true };
    if (status === 429) return new EngineError('too many requests', refused);
    if (status < 500) return new EngineError('request refused, check the API key', refused);
    return new EngineError(`error ${status}`, { refund: true });
  }
  const reason = status === 403 ? 'server refused the extension' : `error ${status}`;
  return new EngineError(redirected ? 'server redirected the request' : reason, { pauseMs: LOCAL_PAUSE_MS });
}

// Reserve usage before dispatch. Only one job at a time can write usage.
// A request cancelled after dispatch might still be billed, so keep its count.
async function fetchGoogle(engine, text, signal) {
  const before = usage;
  let reservedAt;
  do {
    reservedAt = new Date();
    usage = currentUsage(before, reservedAt);
    if (engine === 'gtx') {
      usage.gtxTimestamps.push(reservedAt.getTime());
      usage.gtxDaily++;
    } else {
      usage.officialDailyChars += text.length;
      usage.officialMonthlyChars += text.length;
    }
    try {
      await saveUsage();
    } catch (error) {
      usage = before;
      throw new EngineError('could not save usage count', { detail: error.message });
    }
    if (signal.aborted) {
      await restoreUsage(before);
      return '';
    }
    // If storage was slow across a reset, reserve in the new period instead.
  } while (dayKey(reservedAt) !== dayKey() || billingMonthKey(reservedAt) !== billingMonthKey());

  if (engine === 'gtx') {
    const data = await requestJson(engine, GTX_API + encodeURIComponent(text), {}, signal);
    if (!Array.isArray(data?.[0])) throw new EngineError('unexpected answer');
    return data[0].map((part) => part[0] || '').join('');
  }

  try {
    const data = await requestJson(engine, OFFICIAL_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleApiKey },
      body: JSON.stringify({ q: text, target: 'en', format: 'text' })
    }, signal);
    const translation = data?.data?.translations?.[0]?.translatedText;
    if (typeof translation !== 'string') throw new EngineError('unexpected answer');
    return translation;
  } catch (error) {
    // A failed refund must never replace the original refusal or its pause.
    if (error.refund) await restoreUsage(before);
    throw error;
  }
}

async function restoreUsage(before) {
  usage = before;
  await saveUsage().catch((error) => console.warn('Could not restore usage count:', error));
}

async function fetchLocal(text, signal) {
  const data = await requestJson('local', settings.localUrl, {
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
  }, signal);

  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string') throw new EngineError('unexpected answer');
  const answer = content.replace(/<(think|thinking|reasoning|analysis)>[\s\S]*?<\/\1>/gi, '');
  // A truncated reasoning block must never appear in chat, even if the
  // provider omits finish_reason or returns only the closing tag.
  if (choice.finish_reason === 'length' || /<\/?(?:think|thinking|reasoning|analysis)\b/i.test(answer)) {
    throw new EngineError('incomplete answer');
  }
  return answer;
}
