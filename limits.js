// Only the main dispatcher may modify usage. The side lane is limited to
// on-device engines, which have no budget. Status checks take a snapshot.
function limitProblem(engine, chars, draft = false) {
  const counts = currentUsage(usage);
  const off = { reason: t('turned off'), notSetUp: true };
  const dailyCap = () => ({ reason: t('daily limit reached'), retryAt: new Date().setHours(24, 0, 0, 0) });
  if (engine === 'gtx') {
    if (settings.gtxDailyLimit <= 0 || settings.gtxHourlyLimit <= 0) return off;
    if (counts.gtxDaily >= settings.gtxDailyLimit) return dailyCap();
    if (counts.gtxTimestamps.length >= settings.gtxHourlyLimit) {
      return { reason: t('hourly limit reached'), retryAt: counts.gtxTimestamps.at(-settings.gtxHourlyLimit) + ONE_HOUR_MS };
    }
    // Typing may use what chat leaves over, but never most of a busy hour.
    const share = Math.ceil(settings.gtxHourlyLimit * DRAFT_SHARE);
    if (draft && counts.gtxDrafts.length >= share && counts.gtxTimestamps.length >= settings.gtxHourlyLimit * (1 - DRAFT_SHARE)) {
      return { reason: t('hourly limit for typing reached'), retryAt: counts.gtxDrafts.at(-share) + ONE_HOUR_MS };
    }
  }
  if (engine === 'official' || engine === 'azure') {
    const daily = settings[`${engine}DailyLimit`];
    const monthly = settings[`${engine}MonthlyLimit`];
    if (!Number.isSafeInteger(daily) || !Number.isSafeInteger(monthly) || daily <= 0 || monthly <= 0) return off;
    if (counts[`${engine}MonthlyChars`] + chars > monthly) return { reason: t('monthly limit reached') };
    if (counts[`${engine}DailyChars`] + chars > daily) return dailyCap();
  }
  if (engine === 'deepl') {
    if (!Number.isSafeInteger(settings.deeplTotalLimit) || settings.deeplTotalLimit <= 0) return off;
    if (counts.deeplTotalChars + chars > settings.deeplTotalLimit) return { reason: t('total limit reached') };
  }
  return null;
}

// The one worth showing: a real failure, then an open question, then missing setup.
const mainProblem = (problems) => problems.find((problem) => !problem.notSetUp) || problems.find((problem) => problem.agree) || problems[0];

function findProblem(engine, chars, source, target = settings.targetLanguage, draft = false) {
  const missing = (reason) => ({ reason, notSetUp: true });
  if (!Object.hasOwn(PROVIDERS, engine)) return missing(t('unknown engine'));
  if (settings.offlineOnly && !staysOnDevice(engine, settings.localUrl)) return missing(t('blocked by Local only'));
  // Chat never goes online before someone agrees to it on this device. A missing
  // answer counts as no.
  if (isOnline(engine) && device.onlineAllowed !== true) {
    return device.onlineAllowed === false ? missing(t('online translation is off')) : { ...missing(t('needs your agreement')), agree: true };
  }
  if (SECRET_KEYS[engine] && !device[SECRET_KEYS[engine]]) return missing(t('no API key'));
  if (engine === 'azure' && !grantedOrigins.has(AZURE_PERMISSION.origins[0])) return missing(t('allow Azure access in settings'));
  if (engine === 'deepl' && device.relayEnabled !== true) return missing(t('enable the DeepL helper on this device'));
  if (engine === 'browser') {
    if (!chrome.offscreen || !chrome.runtime.getContexts) return missing(t('not available in this browser'));
    if (source === '') return missing(t('source language unknown'));
    // Unknown until settings are opened once after an upgrade from before 0.9.0.
    if (Array.isArray(device.browserPairs)) {
      const pairs = device.browserPairs.filter((pair) => pair.endsWith(':' + target));
      if (!pairs.length) return { ...missing(t('prepare a language in settings')), prepare: true };
      if (source !== undefined && !pairs.includes(`${source}:${target}`)) return missing(t('language not prepared'));
    }
  }
  if (engine === 'offline') {
    const packs = Array.isArray(device.offlinePacks) ? device.offlinePacks : [];
    if (!chrome.offscreen || !chrome.runtime.getContexts) return missing(t('not available in this browser'));
    if (target !== 'en') return missing(t('only translates into English'));
    if (!packs.length) return missing(t('download a language in settings'));
    if (source === '') return missing(t('source language unknown'));
    if (source !== undefined && !packs.includes(offlinePackFor(source))) return missing(t('language not downloaded'));
  }
  if (engine === 'local') {
    if (!settings.localUrl) return missing(t('no server address'));
    if (!isAllowedLocalUrl(settings.localUrl)) return { reason: t('server must be on localhost or your own network') };
    if (isNetworkServer(settings.localUrl) && !grantedOrigins.has(serverOrigin(settings.localUrl))) {
      return missing(t('allow access to your server in settings'));
    }
    if (!settings.localModel) return missing(t('no model name'));
    if (settings.localPreset === 'translategemma' && source !== undefined && !Object.hasOwn(LANGUAGES, source)) {
      return missing(t('source language unknown'));
    }
  }
  const problem = limitProblem(engine, chars, draft);
  if (problem) return problem;
  if (pausedUntil[engine] > Date.now()) {
    const maxPause = PROVIDERS[engine].maxPause;
    if (maxPause && pausedUntil[engine] - Date.now() > maxPause) pause(engine);
    const minutes = Math.ceil((pausedUntil[engine] - Date.now()) / 60000);
    return { reason: t('paused after an error, retrying in $1 min', minutes), resting: true, retryAt: pausedUntil[engine] };
  }
  return null;
}

// Allow a burst of 20 requests, then refill slowly enough for the hourly cap to
// last the whole hour. Waiting lines share the next request. Manual tests and typing
// skip the refill, but not the minimum spacing or the cap itself. What typing uses
// comes off the refill, so chat slows down a little instead of running out.
const GTX_BURST = 20;
const DRAFT_SHARE = 0.3;
// Chat is still worth translating after this long, so slots are never further apart.
const LONGEST_GAP_MS = 100000;
function gtxGap() {
  const { gtxDrafts } = currentUsage(usage);
  // Expect the typing of the last quarter of an hour to go on, so chat slows down in time.
  const lately = gtxDrafts.filter((t) => t > Date.now() - ONE_HOUR_MS / 4).length * 4;
  const drafts = Math.max(gtxDrafts.length, Math.min(lately, settings.gtxHourlyLimit * DRAFT_SHARE));
  return Math.min(LONGEST_GAP_MS, ONE_HOUR_MS / Math.max(1, settings.gtxHourlyLimit - GTX_BURST - drafts));
}
function gtxDelay(paced = true) {
  const now = Date.now();
  // Keep counting attempts from a clock that has since moved back.
  const { gtxTimestamps: sent, gtxDrafts } = currentUsage(usage);
  if (!sent.length) return 0;
  const spacing = sent.at(-1) + 60000 / Math.max(1, Math.min(settings.gtxRpm, 120)) - now;
  if (!paced) return Math.max(0, spacing);
  const refill = 1 / gtxGap();
  const drafts = new Set(gtxDrafts);
  let ready = GTX_BURST;
  let last = sent[0];
  for (const at of sent) {
    if (drafts.has(at)) continue;
    ready = Math.max(0, Math.min(GTX_BURST, ready + (at - last) * refill) - 1);
    last = at;
  }
  ready = Math.min(GTX_BURST, ready + (now - last) * refill);
  return Math.max(0, spacing, ready >= 1 ? 0 : Math.ceil((1 - ready) / refill));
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

// A brief fault gets a second try before the engine rests. An engine that keeps failing,
// or a server that never answers, rests for longer each time.
const BRIEF_RESTS = [0, 30000, 60000, 2 * 60000, 5 * 60000];
const SLOW_RESTS = [60000, 2 * 60000, 5 * 60000, 15 * 60000];
function restAfter(engine, error, failures) {
  const steps = error.brief ? BRIEF_RESTS : error.slow && SLOW_RESTS;
  if (steps) return steps[Math.min(failures, steps.length) - 1];
  return error.pause ? PROVIDERS[engine].rest || PROVIDERS[engine].maxPause : 0;
}

function pause(engine, ms = PROVIDERS[engine].maxPause) {
  pausedUntil[engine] = Date.now() + ms;
  return chrome.storage.local.set({ pausedUntil }).catch(() => console.warn('Could not save pause'));
}

function resume(engine) {
  if (stats[engine]?.failures) {
    stats[engine].failures = 0;
    chrome.storage.session?.set({ engineStats: stats }).catch(() => {});
  }
  if (!pausedUntil[engine]) return;
  delete pausedUntil[engine];
  return chrome.storage.local.set({ pausedUntil }).catch(() => console.warn('Could not save pause'));
}

function charge(engine, jobs, before, now) {
  const counts = currentUsage(before, now);
  const chars = jobs.reduce((total, job) => total + job.text.length, 0);
  if (engine === 'gtx') {
    counts.gtxTimestamps.push(now.getTime());
    if (jobs[0].draft) counts.gtxDrafts.push(now.getTime());
    counts.gtxDaily++;
  } else if (engine === 'official' || engine === 'azure') {
    counts[`${engine}DailyChars`] += chars;
    counts[`${engine}MonthlyChars`] += chars;
  } else if (engine === 'deepl') {
    counts.deeplTotalChars += chars;
  } else {
    throw new EngineError(t('unknown engine'));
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
      throw new EngineError(t('could not save usage count'));
    }
    if (signal.aborted || !jobs.every(isLive)) continue;
    if (dayKey(now) === dayKey() && billingMonthKey(now) === billingMonthKey() && utcMonth(now) === utcMonth()) break;
  }
  // A draft is replaced as someone types, so its old answer is never wanted.
  for (const job of jobs) job.sent = isOnline(engine) && !job.draft;
  try {
    const answers = await PROVIDERS[engine].send(jobs, signal);
    if (!Array.isArray(answers) || answers.length !== jobs.length) throw new EngineError(t('unexpected answer'));
    return { jobs, answers };
  } catch (error) {
    // After dispatch, cancellation or a timeout may still have incurred a charge.
    if (reserved && error.refund && !signal.aborted) await restoreUsage(before);
    throw error;
  }
}
