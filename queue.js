// One dispatcher handles every engine that has a budget. Slow on-device work can
// run beside it when it is a busy chat backup or a manual test. Jobs keep their
// own waiters, engine cursor and fallback history even inside a shared request.
const MAX_QUEUE = 40;
// An engine that answers one line at a time could never catch up with more.
const MAX_SINGLE_QUEUE = 10;
const MAX_WAITERS = 500;
const MAX_WAIT_MS = 60000;
const MAX_BATCH_CHARS = 5000;
const MAX_CACHE = 500;
// A chat that opens or gets busy adds many lines at once, one message each. Without
// this short wait the first would take a Free Google slot alone, and the rest would
// wait for the next.
const GATHER_MS = 50;
const CANCELLED = { success: false, skipped: 'cancelled' };
const OVERFLOW = { success: false, skipped: 'overflow' };
const requestQueue = [];
const translationCache = new Map();
// The worker replaces settings on every storage change. Reuse the parsed
// dictionary across arrivals and queue retries only for that settings object.
const dictionaries = new WeakMap();
const runs = new Set();
let wake;
let processing = false;

const runningJobs = () => [...runs].flatMap((run) => run.jobs);

function accept(job, waiter) {
  if (!settings) return true;
  if ((!settings.enabled && !job.test) || (job.draft && !settings.composeEnabled)) {
    waiter.sendResponse(CANCELLED);
    return false;
  }
  // The languages someone reads say nothing about the one they write in.
  const readable = job.draft ? job.source === job.target : skipLanguage(settings, job.source);
  if (!job.test && (!allowedChannel(settings, waiter.channel) || readable)) {
    waiter.sendResponse({ skipped: 'filtered' });
    return false;
  }
  return true;
}

function enqueue(input, waiter) {
  // Only a local model hears about the game, so other engines can share answers.
  const game = !settings || engineOrder(settings).includes('local') ? input.game?.id || '' : '';
  const key = `${input.source}:${input.target || ''}:${game}:${input.text}`;
  if (!accept(input, waiter)) return;
  if (!input.test) {
    if (settings && dictionaryResponse(input, waiter.sendResponse)) return;
    const cached = translationCache.get(key);
    if (cached) {
      remember(key, cached);
      count('cached');
      return waiter.sendResponse({ ...cached, cached: true });
    }
    const match = [...runningJobs(), ...requestQueue].find((job) => !job.test && job.key === key && (job.waiters.length || job.sent));
    if (match) {
      if (match.waiters.length >= MAX_WAITERS) match.waiters.shift().sendResponse(OVERFLOW);
      match.waiters.push(waiter);
      return;
    }
  }
  const job = { ...input, key, queuedAt: Date.now(), waiters: [waiter], problems: [] };
  // Someone is waiting to send a draft, so it goes ahead of chat.
  if (urgent(job)) requestQueue.unshift(job);
  else requestQueue.push(job);
  trimQueue();
  wake?.();
  processQueue();
}

const urgent = (job) => Boolean(job.test || job.draft);
const jobProblem = (engine, job, chars = job.text.length) => findProblem(engine, chars, job.source, job.target);

function trimQueue() {
  // A partially processed batch owns its place until its own fallbacks
  // finish. Limit the separate backlog of untouched lines.
  const waiting = requestQueue.filter((job) => !job.retry);
  const order = settings ? engineOrder(settings) : [];
  // One prepared language must not shorten the queue for all the others.
  const single = waiting.filter((job) => {
    const next = order.find((engine) => !jobProblem(engine, job, 1));
    return next && !PROVIDERS[next].batch;
  });
  const drop = (jobs) => {
    const index = jobs.findIndex((job) => !urgent(job));
    const oldest = jobs[index < 0 ? jobs.length - 1 : index];
    for (const list of new Set([jobs, waiting, requestQueue])) list.splice(list.indexOf(oldest), 1);
    finish(oldest, OVERFLOW);
  };
  while (single.length > MAX_SINGLE_QUEUE) drop(single);
  while (waiting.length > MAX_QUEUE) drop(waiting);
}

function finish(job, response) {
  for (const waiter of job.waiters) waiter.sendResponse(response);
  job.waiters.length = 0;
}

// Twitch draws a chat twice as it opens, so a line often leaves and comes back
// while its answer is on the way. An online service already has the text and has
// counted it, so let that request finish and keep the answer for the new row.
// Asking again would cost as much, and wait for the next Free Google slot.
function cancelJobs(matches) {
  for (const job of [...runningJobs(), ...requestQueue]) {
    job.waiters = job.waiters.filter((waiter) => {
      if (!matches(waiter)) return true;
      waiter.sendResponse(CANCELLED);
      return false;
    });
    if (!job.waiters.length && requestQueue.includes(job)) requestQueue.splice(requestQueue.indexOf(job), 1);
  }
  for (const run of runs) if (!run.jobs.some((job) => job.waiters.length || job.sent)) run.controller.abort();
}

// The settings changed, so an answer on its way must not be used or kept.
function cancelEverything() {
  cancelJobs(() => true);
  for (const run of runs) {
    for (const job of run.jobs) job.sent = false;
    run.controller.abort();
  }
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
  if (job.draft) return false;
  let entries = dictionaries.get(settings);
  if (!entries) {
    entries = dictionaryEntries(settings);
    dictionaries.set(settings, entries);
  }
  const translation = entries.get(job.text.toLowerCase());
  if (!translation) return false;
  respond({ success: true, translation, engine: 'dictionary', ms: 0, ...(job.source && { source: job.source }) });
  return true;
}

function reportProblem(job) {
  const shown = mainProblem(job.problems);
  const message = shown ? `${ENGINE_NAMES[shown.engine]}: ${shown.reason}` : t('No translation engine selected');
  const engine = shown?.engine;
  const pauseEnd = pausedUntil[engine] > Date.now() ? pausedUntil[engine] : undefined;
  // A countdown changes on every minute tick, but represents the same outage.
  const retryAt = shown?.retryAt || pauseEnd;
  const issue = engine ? engine + ':' + (pauseEnd ? 'paused' : shown.reason) : 'setup';
  if (!job.test) count('failed', job.waiters.length);
  finish(job, { success: false, error: message, issue, retryAt, routeToken });
  updateBadge();
}

// This opt-in only covers the spacing between Free Google requests. Quotas,
// missing keys, Local only and failed requests still follow normal priority.
// Skip a backup that is busy, or was slower last time than simply waiting.
function busyBackup(job, order) {
  const backup = device.busyEngine;
  const delay = gtxDelay();
  return !urgent(job) && order[0] === 'gtx' && order.indexOf(backup) > 0 && delay > 0 &&
    !findProblem('gtx', job.text.length) && !jobProblem(backup, job) &&
    ![...runs].some((run) => run.engine === backup) && (stats[backup]?.ms || 0) < delay ? backup : null;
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
    if (!Object.hasOwn(LANGUAGES, targetOf(job))) {
      finish(job, { success: false, error: t('Choose a supported target language') });
      return;
    }
    if (!job.test && dictionaryResponse(job, (result) => finish(job, result))) return;
    job.remaining = job.test ? [job.test] : engineOrder(settings);
    job.backup = busyBackup(job, job.remaining);
    if (job.backup) job.remaining = [job.backup, ...job.remaining.filter((e) => e !== job.backup)];
  }
  while (job.remaining.length) {
    const engine = job.remaining[0];
    const problem = jobProblem(engine, job);
    if (!problem) return engine;
    job.problems.push({ engine, ...problem });
    job.remaining.shift();
  }
  reportProblem(job);
}

// An untouched line has not committed to an engine. Reconsider the usual order
// when its turn arrives, before spending a backup's allowance.
function reconsider(job) {
  if (job.retry) return;
  job.remaining = undefined;
  job.problems = [];
}

const takeOut = (job) => requestQueue.splice(requestQueue.indexOf(job), 1);

// Never batch through a user's preferred engine. A candidate must independently
// have reached the same provider, and fit in its remaining aggregate allowance.
function collect(engine, first) {
  const jobs = [first];
  const size = PROVIDERS[engine].batch;
  if (!size || first.test) return jobs;
  let chars = first.text.length;
  for (const other of [...requestQueue]) {
    if (jobs.length >= size) break;
    // One request has one language, and a draft never waits for the rest of chat.
    if (other.test || targetOf(other) !== targetOf(first)) continue;
    const next = nextEngine(other);
    if (next) {
      const total = chars + other.text.length;
      if (engine !== next || total > MAX_BATCH_CHARS || limitProblem(engine, total)) {
        reconsider(other);
        continue;
      }
      chars = total;
      jobs.push(other);
    }
    takeOut(other);
  }
  return jobs;
}

function slotDelay(job) {
  if (urgent(job)) return gtxDelay(false);
  const gather = Math.min(GATHER_MS, job.queuedAt + GATHER_MS - Date.now());
  return Math.max(gtxDelay(), gather);
}

// Pick the first line that can be sent now. Lines waiting for a Free Google slot
// stay in the queue, so they can share it and never hold up other engines.
function nextRun() {
  for (const job of [...requestQueue]) {
    const engine = nextEngine(job);
    if (engine === 'gtx' && slotDelay(job) > 0) {
      reconsider(job);
      continue;
    }
    takeOut(job);
    if (!engine) continue;
    const beside = DEVICE_ENGINES.has(engine) && Boolean(job.test || job.backup === engine);
    return { engine, beside, jobs: collect(engine, job), controller: new AbortController() };
  }
}

function waitForSlot() {
  const delay = Math.min(...requestQueue.map(slotDelay));
  return new Promise((resolve) => {
    const timer = setTimeout(done, Math.max(1, delay));
    function done() {
      clearTimeout(timer);
      wake = undefined;
      resolve();
    }
    wake = done;
  });
}

// A line that looked foreign here can turn out to be in a language the reader
// knows. Keep any line with letters from another script, as it may be mixed.
function alreadyReadable(job, detected) {
  const source = baseLanguage(detected);
  if (job.draft) return source === job.target;
  if (job.test || !skipLanguage(settings, source)) return false;
  return source !== settings.targetLanguage || !/(?!\p{Script=Latin})\p{L}/u.test(chatSample(job.text));
}

// The provider's answer beats the guess made here. Some report the language
// they translated into, which says nothing about the original.
function sourceOf(job, detected) {
  const found = baseLanguage(detected);
  return Object.hasOwn(LANGUAGES, found) && found !== targetOf(job) ? found : job.source;
}

function deliver(job, answer, engine, ms) {
  if (!job.waiters.length && !job.sent) return;
  const raw = answer?.text;
  const result = typeof raw === 'string' && raw.trim().slice(0, 1000);
  if (!result) {
    job.problems.push({ engine, reason: answer?.error || (typeof raw === 'string' ? t('empty answer') : t('unexpected answer')) });
    return;
  }
  const same = result.toLowerCase() === job.text.toLowerCase();
  const translation = same || alreadyReadable(job, answer.detected) ? '' : result;
  const source = sourceOf(job, answer.detected);
  const response = { success: true, translation, engine, ms, ...(source && { source }) };
  if (!job.test) {
    remember(job.key, response);
    count('translated');
    // Everyone else who asked for this line shares the same answer.
    count('cached', job.waiters.length - 1);
  }
  finish(job, { ...response, ...(job.test && { thinks: answer.thinks }), waitMs: Math.max(0, Date.now() - job.queuedAt - ms) });
}

async function dispatch({ engine, jobs, controller: { signal } }) {
  for (const job of jobs) job.remaining.shift();
  const start = Date.now();
  try {
    const reply = await sendReserved(engine, jobs, signal);
    if (signal.aborted || !reply) return;
    const ms = Math.max(0, Date.now() - start);
    reply.jobs.forEach((job, index) => deliver(job, reply.answers[index], engine, ms));
    const incomplete = reply.answers.some((answer) => typeof answer?.text !== 'string' || !answer.text.trim());
    record(engine, reply.jobs.length, ms, incomplete ? t('Incomplete response') : '');
  } catch (error) {
    if (signal.aborted) return;
    const reason = error instanceof EngineError ? error.message : t('could not connect');
    record(engine, jobs.length, Math.max(0, Date.now() - start), reason);
    if (error.pause) await pause(engine);
    for (const job of jobs) job.problems.push({ engine, reason });
  }
}

async function perform(run) {
  runs.add(run);
  try {
    await dispatch(run);
    // Failed items retain their next engine and their own earlier errors.
    const retry = run.jobs.filter((job) => job.waiters.length);
    for (const job of retry) {
      job.retry = true;
      job.sent = false;
    }
    // After a large batch fails, a one-line engine only takes the newest lines.
    const single = retry.filter((job) => {
      const next = job.remaining.find((engine) => !jobProblem(engine, job, 1));
      return next && !PROVIDERS[next].batch;
    });
    for (const job of single.slice(0, -MAX_SINGLE_QUEUE)) reportProblem(job);
    requestQueue.unshift(...retry.filter((job) => job.waiters.length));
    trimQueue();
  } catch {
    for (const job of run.jobs) finish(job, { success: false, error: t('Translation failed') });
  } finally {
    runs.delete(run);
    updateBadge();
    if (run.beside) {
      wake?.();
      processQueue();
    }
  }
}

async function processQueue() {
  if (processing) return;
  processing = true;
  try {
    if (!await ensureReady()) {
      while (requestQueue.length) finish(requestQueue.shift(), { success: false, error: t('Could not load settings') });
      return;
    }
    trimQueue();
    // A clock correction must age out even if the hourly bucket is full.
    if (usage.gtxTimestamps?.some((t) => t > Date.now())) {
      usage = currentUsage(usage);
      await saveUsage().catch(() => console.warn('Could not save clock correction'));
    }
    while (requestQueue.length) {
      const run = nextRun();
      if (run) {
        const work = perform(run);
        if (!run.beside) await work;
      } else if (requestQueue.length) await waitForSlot();
    }
  } finally {
    processing = false;
  }
}
