// An extension document owns Translator sessions. Workers have no Window APIs.
// Settings and the offscreen document share the extension origin and localStorage.
let openingModels;
async function openModelDocument() {
  if (!chrome.offscreen || !chrome.runtime.getContexts) throw new EngineError('not available in this browser');
  const url = 'models.html';
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL(url)]
  });
  if (contexts.length) return;
  if (!openingModels) {
    openingModels = chrome.offscreen.createDocument({
      url, reasons: ['LOCAL_STORAGE'],
      justification: 'Check prepared language pairs in extension localStorage and run the on-device Translator in a document.'
    }).finally(() => { openingModels = null; });
  }
  await openingModels;
}

async function translateOnDevice([{ source, text }], signal) {
  if (!source) throw new EngineError('source language unknown');
  const id = crypto.randomUUID();
  let stopped = false;
  let stop;
  const timeout = new Promise((_, reject) => {
    stop = () => {
      stopped = true;
      chrome.runtime.sendMessage({ type: 'model_cancel', id }).catch(() => {});
      reject(new EngineError('on-device translation stopped', { pause: !signal.aborted }));
    };
  });
  const timer = setTimeout(stop, 15000);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const result = await Promise.race([timeout, openModelDocument().then(() => {
      if (stopped || signal.aborted) throw new EngineError('cancelled');
      return chrome.runtime.sendMessage({ type: 'model_translate', id, source, target: settings.targetLanguage, text });
    })]);
    if (result?.error) throw new EngineError(result.error);
    return [{ text: result?.translation }];
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}
