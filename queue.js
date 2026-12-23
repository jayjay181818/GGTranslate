// One writer for all engines, including manual tests. Jobs keep their own
// waiters, engine cursor and fallback history even inside a shared request.
const MAX_QUEUE = 10;
const MAX_WAITERS = 500;
const MAX_WAIT_MS = 60000;
const MAX_BATCH_CHARS = 5000;
const MAX_CACHE = 500;
const CANCELLED = { success: false, skipped: 'cancelled' };
const OVERFLOW = { success: false, skipped: 'overflow' };
const requestQueue = [];
const translationCache = new Map();
let activeJobs = [];
let activeRequest;
let processing = false;

function accept(job, waiter) {
  if (!settings) return true;
  if (!settings.enabled && !job.test) {
    waiter.sendResponse(CANCELLED);
    return false;
  }
  if (!job.test && (!allowedChannel(settings, waiter.channel) || skipLanguage(settings, job.source))) {
    waiter.sendResponse({ skipped: 'filtered' });
    return false;
  }
  return true;
}

function enqueue(input, waiter) {
  const key = `${input.source}:${input.text}`;
  if (!accept(input, waiter)) return;
  if (!input.test) {
    if (settings && dictionaryResponse(input, waiter.sendResponse)) return;
    const cached = translationCache.get(key);
    if (cached) {
      remember(key, cached);
      return waiter.sendResponse({ ...cached, cached: true });
    }
    const match = [...activeJobs, ...requestQueue].find((job) => !job.test && job.key === key && job.waiters.length);
    if (match) {
      if (match.waiters.length >= MAX_WAITERS) match.waiters.shift().sendResponse(OVERFLOW);
      match.waiters.push(waiter);
      return;
    }
  }
  const job = { ...input, key, queuedAt: Date.now(), waiters: [waiter], problems: [] };
  if (job.test) requestQueue.unshift(job);
  else requestQueue.push(job);
  trimQueue();
  processQueue();
}

function trimQueue() {
  // A partially processed batch owns its place until its own fallbacks
  // finish. Limit the separate backlog of untouched lines to ten.
  const waiting = requestQueue.filter((job) => !job.retry);
  while (waiting.length > MAX_QUEUE) {
    const index = waiting.findIndex((job) => !job.test);
    const oldest = waiting.splice(index < 0 ? waiting.length - 1 : index, 1)[0];
    requestQueue.splice(requestQueue.indexOf(oldest), 1);
    finish(oldest, OVERFLOW);
  }
}

function finish(job, response) {
  for (const waiter of job.waiters) waiter.sendResponse(response);
  job.waiters.length = 0;
}

function cancelJobs(matches) {
  for (const job of [...activeJobs, ...requestQueue]) {
    job.waiters = job.waiters.filter((waiter) => {
      if (!matches(waiter)) return true;
      waiter.sendResponse(CANCELLED);
      return false;
    });
    if (!job.waiters.length && requestQueue.includes(job)) requestQueue.splice(requestQueue.indexOf(job), 1);
  }
  if (!activeJobs.some((job) => job.waiters.length)) activeRequest?.abort();
}

function remember(key, result) {
  translationCache.delete(key);
  translationCache.set(key, result);
  if (translationCache.size > MAX_CACHE) translationCache.delete(translationCache.keys().next().value);
}

function isLive(job) {
  if (Date.now() - job.queuedAt > MAX_WAIT_MS) finish(job, { success: false, skipped: 'stale' });
  return job.waiters.length > 0;
}

function dictionaryResponse(job, respond) {
  const translation = dictionaryEntries(settings).get(job.text.toLowerCase());
  if (!translation) return false;
  respond({ success: true, translation, engine: 'dictionary', ms: 0 });
  return true;
}

function reportProblem(job) {
  const shown = job.problems.find((problem) => !problem.notSetUp) || job.problems[0];
  const message = shown ? `${ENGINE_NAMES[shown.engine]}: ${shown.reason}` : 'No translation engine selected';
  const engine = shown?.engine;
  const pauseEnd = pausedUntil[engine] > Date.now() ? pausedUntil[engine] : undefined;
  // A countdown changes on every minute tick, but represents the same outage.
  const retryAt = shown?.retryAt || pauseEnd;
  const issue = engine ? engine + ':' + (pauseEnd ? 'paused' : shown.reason) : 'setup';
  finish(job, { success: false, error: message, issue, retryAt, routeToken });
}

// This opt-in only covers the spacing between Free Google requests. Quotas,
// missing keys, Local only and failed requests still follow normal priority.
function busyBackup(job, order) {
  const backup = device.busyEngine;
  return !job.test && order[0] === 'gtx' && order.indexOf(backup) > 0 &&
    gtxDelay() > 0 && !findProblem('gtx', job.text.length) &&
    !findProblem(backup, job.text.length, job.source) ? backup : null;
}

function nextEngine(job) {
  // Time spent in a provider can exceed the queue age limit. In that case
  // report the actual failure without starting a stale fallback request.
  if (job.retry && (!job.remaining.length || Date.now() - job.queuedAt > MAX_WAIT_MS)) return reportProblem(job);
  if (!isLive(job)) return;
  if (!job.remaining) {
    // The first messages can arrive while preferences are still loading.
    job.waiters = job.waiters.filter((waiter) => accept(job, waiter));
    if (!job.waiters.length) return;
    if (!Object.hasOwn(LANGUAGES, settings.targetLanguage)) {
      finish(job, { success: false, error: 'Choose a supported target language' });
      return;
    }
    if (!job.test && dictionaryResponse(job, (result) => finish(job, result))) return;
    job.remaining = job.test ? [job.test] : engineOrder(settings);
    const backup = busyBackup(job, job.remaining);
    if (backup) job.remaining = [backup, ...job.remaining.filter((e) => e !== backup)];
  }
  while (job.remaining.length) {
    const engine = job.remaining[0];
    const problem = findProblem(engine, job.text.length, job.source);
    if (!problem) return engine;
    job.problems.push({ engine, ...problem });
    job.remaining.shift();
  }
  reportProblem(job);
}

// Never batch through a user's preferred engine. A candidate must independently
// have reached the same provider, and fit in its remaining aggregate allowance.
function collect(engine, first) {
  const jobs = [first];
  if (!PROVIDERS[engine].batch || first.test) return jobs;
  let chars = first.text.length;
  for (const other of [...requestQueue]) {
    if (jobs.length >= MAX_QUEUE) break;
    if (other.test || other.retry !== first.retry) continue;
    const next = nextEngine(other);
    if (next) {
      const total = chars + other.text.length;
      if (engine !== next || total > MAX_BATCH_CHARS || limitProblem(engine, total)) {
        // A batch may outlast the spacing timer. Reconsider untouched jobs
        // when their turn arrives, before spending a backup's allowance.
        if (!other.retry && device.busyEngine) {
          other.remaining = undefined;
          other.problems = [];
        }
        continue;
      }
      chars = total;
      jobs.push(other);
    }
    requestQueue.splice(requestQueue.indexOf(other), 1);
  }
  return jobs;
}

function deliver(job, raw, engine, ms) {
  if (!job.waiters.length) return;
  const result = typeof raw === 'string' && raw.trim().slice(0, 1000);
  if (!result) {
    job.problems.push({ engine, reason: typeof raw === 'string' ? 'empty answer' : 'unexpected answer' });
    return;
  }
  const translation = result.toLowerCase() === job.text.toLowerCase() ? '' : result;
  const response = { success: true, translation, engine, ms };
  if (!job.test) remember(job.key, response);
  finish(job, { ...response, waitMs: Math.max(0, Date.now() - job.queuedAt - ms) });
}

function takeNext() {
  const first = requestQueue[0];
  const order = engineOrder(settings);
  // In a sustained Free Google backlog, spend the next slot on current chat.
  // Keep short queues, paid batches, manual tests and fallback order intact.
  if (requestQueue.length >= 4 && !first.retry && !first.test &&
      order[0] === 'gtx' && !busyBackup(first, order) &&
      !findProblem('gtx', 1) && usage.gtxTimestamps?.length) {
    return requestQueue.pop();
  }
  return requestQueue.shift();
}

async function dispatch(engine, signal) {
  if (engine === 'gtx') await waitForGtxTurn(signal);
  if (signal.aborted) return;
  for (const job of activeJobs) job.remaining.shift();
  const problem = findProblem(engine, 1);
  if (problem) {
    for (const job of activeJobs) job.problems.push({ engine, ...problem });
    return;
  }
  const start = Date.now();
  try {
    const reply = await sendReserved(engine, activeJobs, signal);
    if (signal.aborted || !reply) return;
    const ms = Math.max(0, Date.now() - start);
    reply.jobs.forEach((job, index) => deliver(job, reply.answers[index], engine, ms));
    const incomplete = reply.answers.some((answer) => typeof answer !== 'string' || !answer.trim());
    record(engine, reply.jobs.length, ms, incomplete ? 'Incomplete response' : '');
  } catch (error) {
    if (signal.aborted) return;
    const reason = error instanceof EngineError ? error.message : 'could not connect';
    record(engine, activeJobs.length, Math.max(0, Date.now() - start), reason);
    if (error.pause) await pause(engine);
    for (const job of activeJobs) job.problems.push({ engine, reason });
  }
}

async function processQueue() {
  if (processing) return;
  processing = true;
  try {
    if (!await ensureReady()) {
      while (requestQueue.length) finish(requestQueue.shift(), { success: false, error: 'Could not load settings' });
      return;
    }
    // A clock correction must age out even if the hourly bucket is full.
    if (usage.gtxTimestamps?.some((t) => t > Date.now())) {
      usage = currentUsage(usage);
      await saveUsage().catch(() => console.warn('Could not save clock correction'));
    }
    while (requestQueue.length) {
      const first = takeNext();
      activeJobs = [first];
      try {
        const engine = nextEngine(first);
        if (!engine) continue;
        activeJobs = collect(engine, first);
        activeRequest = new AbortController();
        await dispatch(engine, activeRequest.signal);
        // Failed items retain their next engine and their own earlier errors.
        const retry = activeJobs.filter((job) => job.waiters.length);
        for (const job of retry) job.retry = true;
        requestQueue.unshift(...retry);
        trimQueue();
      } catch {
        for (const job of activeJobs) finish(job, { success: false, error: 'Translation failed' });
      } finally {
        activeJobs = [];
        activeRequest = undefined;
      }
    }
  } finally {
    processing = false;
  }
}
