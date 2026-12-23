// Only the serial dispatcher may modify usage. Status checks take a snapshot.
function limitProblem(engine, chars) {
  const counts = currentUsage(usage);
  const off = { reason: 'turned off', notSetUp: true };
  const dailyCap = () => ({ reason: 'daily limit reached', retryAt: new Date().setHours(24, 0, 0, 0) });
  if (engine === 'gtx') {
    if (settings.gtxDailyLimit <= 0 || settings.gtxHourlyLimit <= 0) return off;
    if (counts.gtxDaily >= settings.gtxDailyLimit) return dailyCap();
    if (counts.gtxTimestamps.length >= settings.gtxHourlyLimit) {
      return { reason: 'hourly limit reached', retryAt: counts.gtxTimestamps.at(-settings.gtxHourlyLimit) + ONE_HOUR_MS };
    }
  }
  if (engine === 'official' || engine === 'azure') {
    const daily = settings[`${engine}DailyLimit`];
    const monthly = settings[`${engine}MonthlyLimit`];
    if (!Number.isSafeInteger(daily) || !Number.isSafeInteger(monthly) || daily <= 0 || monthly <= 0) return off;
    if (counts[`${engine}MonthlyChars`] + chars > monthly) return { reason: 'monthly limit reached' };
    if (counts[`${engine}DailyChars`] + chars > daily) return dailyCap();
  }
  if (engine === 'deepl') {
    if (!Number.isSafeInteger(settings.deeplTotalLimit) || settings.deeplTotalLimit <= 0) return off;
    if (counts.deeplTotalChars + chars > settings.deeplTotalLimit) return { reason: 'total limit reached' };
  }
  return null;
}

function findProblem(engine, chars, source) {
  const missing = (reason) => ({ reason, notSetUp: true });
  if (!Object.hasOwn(PROVIDERS, engine)) return missing('unknown engine');
  if (settings.offlineOnly && !DEVICE_ENGINES.has(engine)) return missing('blocked by Local only');
  if (SECRET_KEYS[engine] && !device[SECRET_KEYS[engine]]) return missing('no API key');
  if (engine === 'azure' && !azureAllowed) return missing('allow Azure access in settings');
  if (engine === 'deepl' && device.relayEnabled !== true) return missing('enable the DeepL helper on this device');
  if (engine === 'browser') {
    if (!chrome.offscreen || !chrome.runtime.getContexts) return missing('not available in this browser');
    if (source === '') return missing('source language unknown');
  }
  if (engine === 'local') {
    if (!settings.localUrl) return missing('no server address');
    if (!isAllowedLocalUrl(settings.localUrl)) return { reason: 'server must be on localhost or 127.0.0.1' };
    if (!settings.localModel) return missing('no model name');
    if (settings.localPreset === 'translategemma' && source !== undefined && !Object.hasOwn(LANGUAGES, source)) {
      return missing('source language unknown');
    }
  }
  const problem = limitProblem(engine, chars);
  if (problem) return problem;
  if (pausedUntil[engine] > Date.now()) {
    const maxPause = PROVIDERS[engine].maxPause;
    if (maxPause && pausedUntil[engine] - Date.now() > maxPause) pause(engine);
    const minutes = Math.ceil((pausedUntil[engine] - Date.now()) / 60000);
    return { reason: `paused after an error, retrying in ${minutes} min` };
  }
  return null;
}

function gtxDelay() {
  const last = currentUsage(usage).gtxTimestamps.at(-1) || 0;
  return last + 60000 / Math.max(1, Math.min(settings.gtxRpm, 120)) - Date.now();
}

function waitForGtxTurn(signal) {
  const delay = gtxDelay();
  if (delay > 0) return new Promise((resolve) => {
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
  // Older versions reconstruct their usage object, so give new engines their
  // own key. Both keys are saved in a single storage call.
  const { azureDay, azureDailyChars, azureMonth, azureMonthlyChars, deeplTotalChars, ...google } = usage;
  const providerUsage = { azureDay, azureDailyChars, azureMonth, azureMonthlyChars, deeplTotalChars };
  return chrome.storage.local.set({ usage: google, providerUsage });
}

async function restoreUsage(before) {
  usage = before;
  await saveUsage().catch(() => console.warn('Could not restore unused budget'));
}

function pause(engine) {
  pausedUntil[engine] = Date.now() + PROVIDERS[engine].maxPause;
  return chrome.storage.local.set({ pausedUntil }).catch(() => console.warn('Could not save pause'));
}

function resume(engine) {
  if (!pausedUntil[engine]) return;
  delete pausedUntil[engine];
  return chrome.storage.local.set({ pausedUntil }).catch(() => console.warn('Could not save pause'));
}

function charge(engine, jobs, before, now) {
  const counts = currentUsage(before, now);
  const chars = jobs.reduce((total, job) => total + job.text.length, 0);
  if (engine === 'gtx') {
    counts.gtxTimestamps.push(now.getTime());
    counts.gtxDaily++;
  } else if (engine === 'official' || engine === 'azure') {
    counts[`${engine}DailyChars`] += chars;
    counts[`${engine}MonthlyChars`] += chars;
  } else if (engine === 'deepl') {
    counts.deeplTotalChars += chars;
  } else {
    throw new EngineError('unknown engine');
  }
  return counts;
}

// Never dispatch a stale or newly cancelled line, even when a storage
// transaction straddles a cancellation or the end of a billing period.
async function sendReserved(engine, jobs, signal) {
  const before = currentUsage(usage);
  let reserved = false;
  for (;;) {
    jobs = jobs.filter(isLive);
    if (!jobs.length || signal.aborted) {
      if (reserved) await restoreUsage(before);
      return;
    }
    if (DEVICE_ENGINES.has(engine)) break;
    const now = new Date();
    usage = charge(engine, jobs, before, now);
    try {
      await saveUsage();
      reserved = true;
    } catch {
      if (reserved) await restoreUsage(before);
      else usage = before;
      throw new EngineError('could not save usage count');
    }
    if (signal.aborted || !jobs.every(isLive)) continue;
    if (dayKey(now) === dayKey() && billingMonthKey(now) === billingMonthKey() && utcMonth(now) === utcMonth()) break;
  }
  try {
    const answers = await PROVIDERS[engine].send(jobs, signal);
    if (!Array.isArray(answers) || answers.length !== jobs.length) throw new EngineError('unexpected answer');
    return { jobs, answers };
  } catch (error) {
    // After dispatch, cancellation or a timeout may still have incurred a charge.
    if (reserved && error.refund && !signal.aborted) await restoreUsage(before);
    throw error;
  }
}
