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
// Someone still typing replaces their draft. Free Google counts every request, so wait
// a little longer for it than the chat box already does.
const DRAFT_SETTLE_MS = 600;
// How long to wait before a second try after a brief fault, such as a dropped connection.
const RETRY_MS = 4000;
// After this long, only lines with nowhere else to go keep waiting for an engine.
const SLOW_MS = 15000;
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
  // Someone who clicks a message wants it translated, whatever the filters say.
  const readable = job.draft ? job.source === baseLanguage(job.target) : !waiter.asked && skipLanguage(settings, job.source);
  if (!job.test && (!allowedChannel(settings, waiter.channel) || readable)) {
    waiter.sendResponse({ skipped: 'filtered' });
    return false;
  }
  return true;
}

// What makes two lines the same. An answer for a line whose language had to be guessed isn't one
// for a line whose language is known.
function jobKey({ source, assume, target = '', guessed, game, text }) {
  // Only a local model hears about the game, so other engines can share answers.
  const playing = !settings || engineOrder(settings).includes('local') ? game?.id || '' : '';
  return `${source}${assume ? '!' : ''}:${target}${guessed ? '?' : ''}:${playing}:${text}`;
}
// What a clicked message says is kept apart, because the filters may hide it everywhere else.
const askedKey = (key) => '?' + key;
const clicked = (job) => job.waiters.some((waiter) => waiter.asked);

function enqueue(input, waiter) {
  const key = jobKey(input);
  if (!accept(input, waiter)) return;
  if (!input.test) {
    if (settings && dictionaryResponse(input, waiter.sendResponse)) return;
    // An earlier answer only counts for a clicked message if it wasn't hidden.
    const earlier = translationCache.get(key);
    const cached = !waiter.asked ? earlier : translationCache.get(askedKey(key)) || (earlier?.translation && earlier);
    if (cached) {
      remember(waiter.asked ? askedKey(key) : key, cached);
      if (cached.translation) count('cached');
      return waiter.sendResponse({ ...cached, cached: true });
    }
    // An online service may be busy with this very line. Its answer will do, so don't pay for another.
    const match = [...runningJobs(), ...requestQueue].find((job) => !job.test && job.key === key && (job.waiters.length || job.sent));
    if (match) {
      if (match.waiters.length >= MAX_WAITERS) match.waiters.shift().sendResponse(OVERFLOW);
      match.waiters.push(waiter);
      if (waiter.asked && requestQueue.includes(match)) {
        requestQueue.splice(requestQueue.indexOf(match), 1);
        requestQueue.unshift(match);
        wake?.();
      }
      return;
    }
  }
  const job = { ...input, key, queuedAt: Date.now(), waiters: [waiter], problems: [] };
  // Someone is waiting to send a draft, or clicked this message, so it goes ahead of chat.
  if (urgent(job)) requestQueue.unshift(job);
  else requestQueue.push(job);
  trimQueue();
  wake?.();
  processQueue();
}

const urgent = (job) => Boolean(job.test || job.draft || clicked(job));
const jobProblem = (engine, job, chars = job.text.length) => findProblem(engine, chars, job.source, engine === 'browser' ? pairTarget(job) : job.target, job.draft);
// An engine that answers one line at a time can hang, and must not hold up the others.
const stuck = (engine) => [...runs].some((run) => run.stuck && run.engine === engine);
const unsure = (engine) => stuck(engine) || (!PROVIDERS[engine].batch && stats[engine]?.failures > 0);
const hasSpare = (job) => job.remaining.slice(1).some((engine) => !jobProblem(engine, job));

// Would this line end up with an engine that takes one at a time? A backup that takes many at once
// can keep up with more.
function goesAlone(job, order, backup) {
  // What is left of a backup's limit has to be enough for this line.
  const ready = order.filter((engine) => !jobProblem(engine, job, engine === backup ? undefined : 1));
  const next = ready.find((engine) => !unsure(engine)) || ready[0];
  return next && !PROVIDERS[next].batch && !(PROVIDERS[backup]?.batch && ready.includes(backup));
}

function trimQueue() {
  // A partially processed batch owns its place until its own fallbacks
  // finish. Limit the separate backlog of untouched lines.
  const waiting = requestQueue.filter((job) => !job.retry);
  const order = settings ? engineOrder(settings) : [];
  // One prepared language must not shorten the queue for all the others.
  const single = waiting.filter((job) => goesAlone(job, order, device?.busyEngine));
  const drop = (jobs) => {
    const index = jobs.findIndex((job) => !urgent(job));
    const oldest = jobs[index < 0 ? jobs.length - 1 : index];
    for (const list of new Set([jobs, waiting, requestQueue])) list.splice(list.indexOf(oldest), 1);
    leaveOut(oldest, OVERFLOW);
  };
  while (single.length > MAX_SINGLE_QUEUE) drop(single);
  while (waiting.length > MAX_QUEUE) drop(waiting);
}

// Chat that came too fast for the engines. The toolbar says so once it's more than a stray line.
const BEHIND_MS = 5 * 60000;
const BEHIND_LINES = 5;
let leftOut = [];
function noteLeftOut(lines = 1) {
  leftOut = [...leftOut, ...Array(Math.min(lines, BEHIND_LINES)).fill(Date.now())].slice(-BEHIND_LINES);
}
function leaveOut(job, response) {
  if (!urgent(job) && job.waiters.length) noteLeftOut();
  finish(job, response);
}
const fallingBehind = () => leftOut.length === BEHIND_LINES && leftOut[0] > Date.now() - BEHIND_MS;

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

// Chat waits a little longer when typing has slowed Free Google down for it.
const maxWait = () => Math.max(MAX_WAIT_MS, settings && engineOrder(settings).includes('gtx') ? gtxGap() * 1.15 : 0);

function isLive(job) {
  if (Date.now() - job.queuedAt > maxWait()) leaveOut(job, { success: false, skipped: 'stale' });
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
  // The first engine to come back can translate again, whichever problem is shown.
  const times = job.problems.map((problem) => problem.retryAt || (pausedUntil[problem.engine] > Date.now() ? pausedUntil[problem.engine] :
    problem.brief && Date.now() + BRIEF_RESTS[1])).filter(Boolean);
  const retryAt = times.length ? Math.min(...times) : undefined;
  // While no engine can translate anything, that is the reason, and not what is special about this line.
  // A draft has its own target language, so only its own reasons count.
  const blocked = !job.test && !job.draft && !retryAt && routeStatus().state === 'blocked';
  const shown = mainProblem(blocked ? engineOrder(settings).map((engine) => ({ engine, ...findProblem(engine, 1) })) : job.problems);
  const message = shown ? `${ENGINE_NAMES[shown.engine]}: ${shown.reason}` : t('No translation engine selected');
  const engine = shown?.engine;
  const pauseEnd = pausedUntil[engine] > Date.now() ? pausedUntil[engine] : undefined;
  // A countdown changes on every minute tick, but represents the same outage.
  const issue = engine ? engine + ':' + (pauseEnd ? 'paused' : shown.retryAt ? 'limit' : shown.reason) : 'setup';
  if (!job.test) count('failed', job.waiters.length);
  finish(job, { success: false, error: message, issue, retryAt, routeToken, ...(blocked && { blocked }) });
  updateBadge();
}

// Messages wait this long for an engine on this device before a busy chat backup takes them.
const BUSY_WAIT_MS = 4000;
const BUSY_CHECK_MS = 1000;
const runOf = (engine) => [...runs].find((run) => run.engine === engine && !run.jobs[0].test);

// How long until an engine gets to this line, going by its last answer and the lines before this one.
function expectedWait(engine, job) {
  if (engine === 'gtx') return gtxDelay();
  const { ms = 0, count: lines = 1 } = stats[engine] || {};
  const each = ms / Math.max(1, lines);
  const run = runOf(engine);
  // A request that takes longer than the last one can be expected to go on for a while.
  const left = run ? Math.abs(each * run.jobs.length - (Date.now() - run.startedAt)) : 0;
  const ahead = requestQueue.slice(0, requestQueue.indexOf(job)).filter((other) => (other.retry ? other.remaining?.[0] : other.first) === engine);
  return left + each * ahead.length;
}

// This opt-in only covers waiting for an engine that works. Quotas, missing keys, Local only and
// failed requests still follow normal priority. Skip a backup that is busy, or was slower last
// time than simply waiting.
function busyBackup(job, order) {
  const backup = device.busyEngine;
  if (urgent(job) || !backupFits(order, backup)) return null;
  const first = job.first = order.find((engine) => !jobProblem(engine, job) && !stuck(engine));
  if (!canWait(first) || order.indexOf(first) >= order.indexOf(backup) || jobProblem(backup, job) || runOf(backup)) return null;
  const wait = expectedWait(first, job);
  const sooner = (stats[backup]?.ms || 0) + (backup === 'gtx' ? gtxDelay() : 0) < wait;
  const tooLong = first === 'gtx' ? wait > 0 : Date.now() - job.queuedAt + wait > BUSY_WAIT_MS;
  return sooner && tooLong ? backup : null;
}

// An engine on this device that has a backup must not hold up the lines that go there instead.
function sharing() {
  const order = engineOrder(settings);
  return backupFits(order, device.busyEngine) && order.slice(0, order.indexOf(device.busyEngine)).some((engine) => DEVICE_ENGINES.has(engine));
}

// Then each engine on this device gets one request at a time, and so do all online ones together,
// because what they may use is counted in one place.
const occupied = (engine, job) => isOnline(engine) ? [...runs].some((run) => isOnline(run.engine)) : !job.test && runOf(engine);

function nextEngine(job) {
  // Time spent in a provider can exceed the queue age limit. In that case
  // report the actual failure without starting a stale fallback request.
  if (job.retry && Date.now() - job.queuedAt > maxWait()) return reportProblem(job);
  if (!isLive(job)) return;
  if (!job.remaining) {
    // The first messages can arrive while preferences are still loading.
    job.waiters = job.waiters.filter((waiter) => accept(job, waiter));
    if (!job.waiters.length) return;
    if (!isTarget(targetOf(job))) {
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
    const problem = jobProblem(engine, job) || (!job.test && stuck(engine) && hasSpare(job) && { reason: t('took too long to answer') });
    if (!problem) return engine;
    job.problems.push({ engine, ...problem });
    job.remaining.shift();
  }
  return tryAgain(job) || reportProblem(job);
}

// With nothing else left, a line lost to a brief fault gets a second try with that engine.
function tryAgain(job) {
  const fault = job.problems.find((problem) => problem.brief);
  if (!fault || job.again || job.test || jobProblem(fault.engine, job)) return;
  job.again = Date.now() + RETRY_MS;
  job.problems.splice(job.problems.indexOf(fault), 1);
  job.remaining = [fault.engine];
  return fault.engine;
}

// An untouched line has not committed to an engine. Reconsider the usual order
// when its turn arrives, before spending a backup's allowance.
function reconsider(job) {
  if (job.retry) return;
  job.remaining = undefined;
  job.problems = [];
}

const takeOut = (job) => requestQueue.splice(requestQueue.indexOf(job), 1);

// Everything in a request to the offline packs is lost if it takes too long, so a slow computer
// gets as many lines as it can finish in this time. The first request also loads the pack.
const OFFLINE_BATCH_MS = 5000;
const FIRST_OFFLINE_BATCH = 10;
function batchSize(engine) {
  const size = PROVIDERS[engine].batch;
  if (engine !== 'offline') return size;
  const { count, ms } = stats.offline || {};
  return count ? Math.max(1, Math.min(size, Math.floor(OFFLINE_BATCH_MS * count / Math.max(1, ms)))) : FIRST_OFFLINE_BATCH;
}

// Never batch through a user's preferred engine. A candidate must independently
// have reached the same provider, and fit in its remaining aggregate allowance.
function collect(engine, first) {
  const jobs = [first];
  const size = batchSize(engine);
  if (!size || first.test) return jobs;
  let chars = first.text.length;
  for (const other of [...requestQueue]) {
    if (jobs.length >= size) break;
    // One request has one language, and a draft never waits for the rest of chat.
    if (other.test || targetOf(other) !== targetOf(first)) continue;
    // A line that just failed waits a little before its second try.
    if (other.again > Date.now()) continue;
    // A paid engine can be asked again at once for lines from a channel with another language.
    if (isOnline(engine) && engine !== 'gtx' && other.assume !== first.assume) continue;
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
  if (job.test || clicked(job)) return gtxDelay(false);
  const settle = job.draft ? DRAFT_SETTLE_MS : GATHER_MS;
  return Math.max(gtxDelay(!job.draft), Math.min(settle, job.queuedAt + settle - Date.now()));
}

function delayFor(engine, job) {
  // perform() wakes the queue as soon as a stuck engine answers or gives up.
  if (!job.test && stuck(engine)) return MAX_WAIT_MS;
  if (sharing() && occupied(engine, job)) return BUSY_CHECK_MS;
  return Math.max(engine === 'gtx' ? slotDelay(job) : 0, job.again ? Math.min(RETRY_MS, job.again - Date.now()) : 0);
}

// Pick the first line that can be sent now. Lines waiting for a Free Google slot
// stay in the queue, so they can share it and never hold up other engines.
function nextRun() {
  let wait = MAX_WAIT_MS;
  for (const job of [...requestQueue]) {
    const engine = nextEngine(job);
    const delay = engine ? delayFor(engine, job) : 0;
    if (delay > 0) {
      wait = Math.min(wait, delay);
      reconsider(job);
      continue;
    }
    takeOut(job);
    if (!engine) continue;
    // After a failure, one line finds out whether the engine is back. The rest don't wait for it.
    const trial = !job.test && unsure(engine) && hasSpare(job);
    const beside = sharing() || (DEVICE_ENGINES.has(engine) && Boolean(job.test || job.backup === engine || trial));
    return { engine, beside, stuck: trial, jobs: collect(engine, job), controller: new AbortController() };
  }
  return { wait };
}

function waitForSlot(delay) {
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
function alreadyReadable(job, detected, translation, asked) {
  const source = baseLanguage(detected);
  if (job.draft) return source === baseLanguage(job.target);
  if (asked) return source === baseLanguage(settings.targetLanguage) && repeats(job.text, translation);
  if (job.test || !skipLanguage(settings, source)) return false;
  // Someone who reads another alphabet has nothing to gain from their own language "translated".
  if (OTHER_SCRIPTS.has(source)) return true;
  return source !== baseLanguage(settings.targetLanguage) || !/(?!\p{Script=Latin})\p{L}/u.test(chatSample(job.text));
}

// The provider's answer beats the guess made here. Some report the language
// they translated into, which says nothing about the original.
function sourceOf(job, detected) {
  const found = baseLanguage(detected);
  return Object.hasOwn(LANGUAGES, found) && found !== baseLanguage(targetOf(job)) ? found : job.source;
}

// `hinted` is whether the engine was told the language that was set for this line's channel.
function deliver(job, answer, engine, ms, hinted = true) {
  if (!job.waiters.length && !job.sent) return;
  const raw = answer?.text;
  const result = typeof raw === 'string' && raw.trim().slice(0, 1000);
  if (!result) {
    job.problems.push({ engine, reason: answer?.error || (typeof raw === 'string' ? t('empty answer') : t('unexpected answer')) });
    return;
  }
  const same = result.toLowerCase() === job.text.toLowerCase();
  const source = sourceOf(job, answer.detected);
  const responseFor = (asked) => ({ success: true, translation: same || alreadyReadable(job, answer.detected, result, asked) ? '' : result,
    engine, ms, ...(source && { source }) });
  // One tab may have clicked a line that the filters hide in another.
  const usual = responseFor(false), asked = responseFor(true);
  if (!job.test) {
    const key = hinted ? job.key : jobKey({ ...job, assume: '' });
    remember(key, usual);
    if (clicked(job)) remember(askedKey(key), asked);
    const shown = job.waiters.length ? job.waiters.filter((waiter) => (waiter.asked ? asked : usual).translation).length : Number(Boolean(usual.translation));
    // Everyone else who asked for this line shares the same answer.
    count('translated', Math.min(1, shown));
    count('cached', shown - 1);
  }
  const rest = { ...(job.test && { thinks: answer.thinks }), waitMs: Math.max(0, Date.now() - job.queuedAt - ms) };
  for (const waiter of job.waiters) waiter.sendResponse({ ...(waiter.asked ? asked : usual), ...rest });
  job.waiters.length = 0;
}

async function dispatch({ engine, jobs, controller: { signal } }) {
  for (const job of jobs) job.remaining.shift();
  const start = Date.now();
  try {
    const reply = await sendReserved(engine, jobs, signal);
    if (signal.aborted || !reply) return;
    const ms = Math.max(0, Date.now() - start);
    // Free Google shares a request between channels, and then has to find each language itself.
    const told = engine !== 'gtx' || assumedSource(reply.jobs);
    reply.jobs.forEach((job, index) => deliver(job, reply.answers[index], engine, ms, !job.assume || Boolean(told)));
    const incomplete = reply.answers.some((answer) => typeof answer?.text !== 'string' || !answer.text.trim());
    record(engine, reply.jobs.length, ms, incomplete ? t('Incomplete response') : '');
  } catch (error) {
    if (signal.aborted) return;
    const reason = error instanceof EngineError ? error.message : t('could not connect');
    record(engine, jobs.length, Math.max(0, Date.now() - start), reason, true);
    const rest = restAfter(engine, error, stats[engine].failures);
    if (rest) await pause(engine, rest);
    for (const job of jobs) job.problems.push({ engine, reason, brief: error.brief });
  }
}

async function perform(run) {
  run.startedAt = Date.now();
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
    const single = retry.filter((job) => goesAlone(job, job.remaining));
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

// Wait for an answer, but let the other lines go on once it takes very long.
async function answered(run, work) {
  let timer;
  const slow = new Promise((resolve) => {
    timer = setTimeout(() => {
      run.beside = run.stuck = true;
      wake?.();
      resolve();
    }, SLOW_MS);
  });
  await Promise.race([work, slow]);
  clearTimeout(timer);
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
      if (run.jobs) {
        const work = perform(run);
        const alone = !PROVIDERS[run.engine].batch;
        if (!run.beside) await (alone ? answered(run, work) : work);
        else if (alone && !run.jobs[0].test && sharing()) answered(run, work);
      } else if (requestQueue.length) await waitForSlot(run.wait);
    }
  } finally {
    processing = false;
  }
}
