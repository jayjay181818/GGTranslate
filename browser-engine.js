// An extension document owns Translator sessions and the offline engine's worker.
// Service workers have neither.
// Settings and the offscreen document share the extension origin and localStorage.
let openingModels;
async function openModelDocument() {
  if (!chrome.offscreen || !chrome.runtime.getContexts) throw new EngineError(t('not available in this browser'));
  const url = 'models.html';
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL(url)]
  });
  if (contexts.length) return;
  if (!openingModels) {
    openingModels = chrome.offscreen.createDocument({
      url, reasons: ['LOCAL_STORAGE', 'WORKERS'],
      justification: 'Check prepared language pairs in extension localStorage, and run the on-device Translator and the offline engine.'
    }).finally(() => { openingModels = null; });
  }
  await openingModels;
}

async function askModels(message, signal) {
  const id = crypto.randomUUID();
  let stopped = false;
  let stop;
  const timeout = new Promise((_, reject) => {
    stop = () => {
      stopped = true;
      chrome.runtime.sendMessage({ type: 'model_cancel', id }).catch(() => {});
      reject(new EngineError(t('on-device translation stopped'), { pause: !signal.aborted }));
    };
  });
  const timer = setTimeout(stop, 15000);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const result = await Promise.race([timeout, openModelDocument().then(() => {
      if (stopped || signal.aborted) throw new EngineError('cancelled');
      return chrome.runtime.sendMessage({ ...message, id });
    })]);
    if (result?.error) throw new EngineError(t(result.error, ...(result.values || [])));
    return result;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

// Whoever prepared Chinese for what they type before 0.15.0 only has Simplified. If nobody chose
// Traditional, and it's only a guess from the channel, that beats sending the draft online.
function pairTarget(job) {
  const has = (target) => device.browserPairs?.includes(`${job.source}:${target}`);
  return job.guessed && job.target === 'zh-Hant' && !has('zh-Hant') && has('zh') ? 'zh' : job.target;
}

async function translateOnDevice([job], signal) {
  const { source, text } = job;
  if (!source) throw new EngineError(t('source language unknown'));
  const result = await askModels({ type: 'model_translate', source, target: pairTarget(job) || targetOf(job), text }, signal);
  return [{ text: result?.translation }];
}

async function translateOffline(jobs, signal) {
  const lines = jobs.map(({ source, text }) => ({ source: offlinePackFor(source), text }));
  const result = await askModels({ type: 'offline_translate', lines }, signal);
  return result?.answers?.map((answer) => answer?.error ? { ...answer, error: t(answer.error) } : answer);
}
