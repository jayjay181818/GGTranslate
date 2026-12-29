// Chrome's translations can't be reached from this document, so its errors are in English and
// browser-engine.js translates them.
// No chat text is stored here. Only an explicit choice in settings may start a
// download. Sessions, the offline engine and this document retire when idle.
const sessions = new Map();
const pending = new Map();
let idleTimer;

function release(key) {
  sessions.get(key)?.destroy();
  sessions.delete(key);
}

// The API can exist on a computer that can't run it, so ask about common languages.
async function checkSupport({ target }) {
  for (const sourceLanguage of globalThis.Translator ? ['ja', 'es', 'en'] : []) {
    if (sourceLanguage === target) continue;
    const state = await Translator.availability({ sourceLanguage, targetLanguage: target }).catch(() => 'unavailable');
    if (state !== 'unavailable') return { supported: true };
  }
  return { supported: false };
}

async function translate({ source, target, text }, signal) {
  if (!globalThis.Translator) return { error: 'not available in this browser' };
  const pair = { sourceLanguage: source, targetLanguage: target };
  const key = `pair:${source}:${target}`;
  if (localStorage.getItem(key) !== 'ready') return { error: 'prepare $1 → $2 in settings', values: [source, target] };
  try {
    let model = sessions.get(key);
    if (!model) {
      if (await Translator.availability(pair) !== 'available') return { error: 'prepare $1 → $2 in settings', values: [source, target] };
      if (signal.aborted) return;
      model = await Translator.create({ ...pair, signal });
      if (sessions.size >= 3) release(sessions.keys().next().value);
      sessions.set(key, model);
    }
    return { translation: await model.translate(text, { signal }) };
  } catch {
    release(key);
    return { error: 'model unavailable, prepare the language pair again' };
  }
}

// The offline engine can't be interrupted, so a stuck or failed one is replaced.
// Its timeout is shorter than the background worker's, which would only stop
// waiting for the answer.
const OFFLINE_TIMEOUT = 14000;
let offlineEngine;
let offlineId = 0;
const offlineCalls = new Map();

function stopOffline(reason) {
  offlineEngine?.terminate();
  offlineEngine = undefined;
  for (const finish of [...offlineCalls.values()]) finish({ error: reason });
}

function translateOffline({ lines }) {
  if (!offlineEngine) {
    offlineEngine = new Worker('offline-worker.js');
    offlineEngine.onmessage = ({ data }) => {
      offlineCalls.get(data.id)?.(data);
      if (data.error) stopOffline(data.error);
    };
    offlineEngine.onerror = () => stopOffline('offline engine failed');
  }
  return new Promise((resolve) => {
    const id = ++offlineId;
    const timer = setTimeout(() => stopOffline('offline engine took too long'), OFFLINE_TIMEOUT);
    offlineCalls.set(id, ({ answers, error }) => {
      clearTimeout(timer);
      offlineCalls.delete(id);
      resolve(error ? { error } : { answers });
    });
    offlineEngine.postMessage({ id, lines });
  });
}

const HANDLERS = { model_support: checkSupport, model_translate: translate, offline_translate: translateOffline };

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (request.type === 'model_cancel') {
    pending.get(request.id)?.abort();
    return;
  }
  if (!Object.hasOwn(HANDLERS, request.type)) return;
  clearTimeout(idleTimer);
  const controller = new AbortController();
  pending.set(request.id, controller);
  HANDLERS[request.type](request, controller.signal).then(respond, () => respond({ error: 'model unavailable' })).finally(() => {
    pending.delete(request.id);
    if (!pending.size) idleTimer = setTimeout(() => {
      for (const key of sessions.keys()) release(key);
      stopOffline('stopped');
      window.close();
    }, 120000);
  });
  return true;
});
