// No chat text is stored here. Only explicit pair preparation in settings may
// start a download. Sessions and the hidden document retire when idle.
const sessions = new Map();
const pending = new Map();
let idleTimer;

function release(key) {
  sessions.get(key)?.destroy();
  sessions.delete(key);
}

async function translate({ source, target, text }, signal) {
  if (!globalThis.Translator) return { error: 'not available in this browser' };
  const pair = { sourceLanguage: source, targetLanguage: target };
  const key = `pair:${source}:${target}`;
  if (localStorage.getItem(key) !== 'ready') return { error: `prepare ${source} → ${target} in settings` };
  try {
    let model = sessions.get(key);
    if (!model) {
      if (await Translator.availability(pair) !== 'available') return { error: `prepare ${source} → ${target} in settings` };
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

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (request.type === 'model_cancel') {
    pending.get(request.id)?.abort();
    return;
  }
  if (request.type !== 'model_translate') return;
  clearTimeout(idleTimer);
  const controller = new AbortController();
  pending.set(request.id, controller);
  translate(request, controller.signal).then(respond, () => respond({ error: 'model unavailable' })).finally(() => {
    pending.delete(request.id);
    if (!pending.size) idleTimer = setTimeout(() => {
      for (const key of sessions.keys()) release(key);
      window.close();
    }, 120000);
  });
  return true;
});
