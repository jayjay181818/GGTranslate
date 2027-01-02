// Twitch and 7TV share the same queue. Extract only message fragments, never
// the entire line (which can include badges, links, a reply or a username).
const LIVE_TEXT = '.text-fragment, [data-a-target="chat-message-text"]';
const ADAPTERS = [
  { container: '.seventv-chat-list', line: '.seventv-message', body: '.seventv-chat-message-body', text: '.text-token' },
  { container: '.video-chat__message-list-wrapper', line: '.vod-message, .video-chat__message', body: '.video-chat__message', text: LIVE_TEXT },
  { container: '.chat-scrollable-area__message-container, [data-test-selector="chat-scrollable-area__message-container"]',
    line: '.chat-line__message, [data-a-target="chat-line-message"]', body: '[data-a-target="chat-line-message-body"]', text: LIVE_TEXT }
];
const AUTHORS = ['.chat-author__display-name', '.chat-author__intl-login', '[data-a-target="chat-message-username"]',
  '.chat-line__username', '.seventv-chat-user-username'];
const OUTPUT = '.pink-translation, .translation-failure';
const REJECTED_TEXT = 'a, .mention-fragment, .chat-line__message--emote, .seventv-chat-user, .emote-token, ' + OUTPUT;
// Another extension can put links and emotes inside a message's own text.
const INSIDE_TEXT = REJECTED_TEXT + ', img, :has(img), [class*="tooltip"]';
const CATCH_UP = 10;
// Matches the worker's queue, so a raid or a hype moment reaches one request.
const LIVE_BURST = 40;
let settings = { ...CONTENT_DEFAULTS, enabled: false };
// The same settings as browser sync holds them.
let synced = { ...settings };
let ignoredUsers = new Set();
let dictionary = new Map();
let channel = '';
let sourceHints = {};
let path = '';
let pathSince = 0, lastOwner = '';
let observer, chatCheck, chatContainer, adapter;
let seen = new WeakMap();
const pending = new Map();
let failed = new WeakMap();
// Lines that already had a second try after the extension's worker went away.
const lost = new WeakSet();
// How often each line was tried again after an outage. An engine that keeps refusing, such as
// one with a wrong key, must not get the same chat over and over.
const retried = new WeakMap();
const MAX_RETRIES = 2;
let retryTimer, retryTime;
let noticeRoute;
let rendered = new WeakMap();
// What each translation on screen says, so its look can change later.
const shown = new WeakMap();
let sequence = 0;
let notice, noticeTimer;
const outages = new Map();
const SAME_OUTAGE_MS = 5 * 60000;

function parseIgnoredUsers(list) {
  return parseNames(list);
}

function getChannel() {
  const parts = (globalThis.location?.pathname || '').toLowerCase().split('/').filter(Boolean);
  let login = parts[0];
  if (login === 'u') login = parts[1];
  else if (login === 'popout' && ['u', 'moderator'].includes(parts[1])) login = parts[2];
  else if (['embed', 'popout', 'moderator'].includes(login)) login = parts[1];
  else if (login === 'videos') {
    // The first generic link can be the game category rather than the owner.
    const link = document.querySelector('[data-a-target="video-owner"] a[href], a[data-a-target="video-owner"]') ||
      document.querySelector('.channel-info-content .metadata-layout__support a[href] h1, .video-info-content a[href] h1')?.closest('a');
    login = link?.pathname?.split('/')[1]?.toLowerCase();
  }
  if (!/^[a-z0-9_]{1,25}$/.test(login || '') ||
      ['directory', 'settings', 'videos', 'downloads', 'search', 'subscriptions', 'inventory', 'drops',
        'messages', 'wallet', 'turbo', 'team', 'friends', 'jobs', 'store', 'p', 'u'].includes(login)) return '';
  return login;
}

// The category link is the same on live pages and replays. Pop-out chat has none.
function getGame() {
  const link = document.querySelector('[data-a-target="stream-game-link"], .channel-info-content a[href*="/directory/category/"]');
  const id = link?.getAttribute?.('href')?.match(/\/directory\/category\/([\w-]+)/)?.[1];
  return id ? { id, name: link.textContent } : undefined;
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (request.type === 'get_channel') reply({ channel: getChannel() });
  if (request.type === 'toggle') toggle();
  if (request.type === 'routes_changed') {
    if (request.routeToken !== noticeRoute) clearNotices();
    recoverRows(request.routeToken);
  }
});

// Someone pressed the shortcut here. The switch is the same one as in the toolbar menu.
let toggled = false;
function toggle() {
  chrome.storage.sync.get({ enabled: true }, (saved) => {
    if (chrome.runtime.lastError || !saved) return;
    toggled = true;
    chrome.storage.sync.set({ enabled: !saved.enabled }, () => {
      if (!chrome.runtime.lastError) return;
      toggled = false;
      showNotice('GGTranslate · ' + t('Could not save. Try again.'), { ms: 4000 });
    });
  });
}

function isFromIgnoredUser(node) {
  if (!ignoredUsers.size) return false;
  const names = [
    node.getAttribute('data-a-user'), node.getAttribute('data-user'), node.querySelector('[data-a-user]')?.getAttribute('data-a-user'),
    ...AUTHORS.map((selector) => node.querySelector(selector)?.textContent)
  ];
  return names.some((name) => name && name.split(/[()]/).some((s) => ignoredUsers.has(s.trim().toLowerCase())));
}

function lineBody(node) {
  return node.querySelector(adapter.body) || node;
}

function ownText(part) {
  if (!part.querySelector?.(INSIDE_TEXT)) return part.textContent;
  const copy = part.cloneNode(true);
  copy.querySelectorAll(INSIDE_TEXT).forEach((inside) => inside.remove());
  return copy.textContent;
}

function messageText(node) {
  if (node.querySelector('.seventv-user-message.deleted, .seventv-chat-message-moderated, [data-a-target="chat-deleted-message-placeholder"]')) return '';
  const body = lineBody(node);
  return [...body.querySelectorAll(adapter.text)]
    .filter((part) => !part.closest?.(REJECTED_TEXT) && !part.querySelector?.(adapter.text))
    .map(ownText).join(' ').replace(/\s+/g, ' ').trim().normalize('NFC');
}

function rowLanguage(text) {
  const source = dictionary.has(text.trim().toLowerCase()) ? languageHint(text) :
    planLanguage(text, settings, channelSource(sourceHints, channel));
  if (typeof source !== 'string' || !skipLanguage(settings, source)) return source;
  noteChinese(source, text);
  return null;
}

function active() {
  return settings.enabled && !document.hidden && allowedChannel(settings, channel);
}

function closeNotice() {
  notice?.remove();
  if (noticeTimer) clearTimeout(noticeTimer);
  notice = noticeTimer = undefined;
}

function clearNotices() {
  outages.clear();
  closeNotice();
}

// A page's own script can't open settings, or a notice that someone still needs.
function noticeButton(className, text, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.addEventListener('click', (event) => event.isTrusted && action());
  return button;
}

// `engine` adds a way to its settings. `ms` is how long to show it, or nothing to keep it until it's closed.
function showNotice(text, { engine, ms } = {}) {
  closeNotice();
  notice = document.createElement('div');
  notice.className = 'ggtranslate-notice';
  notice.setAttribute('role', 'status');
  notice.textContent = text;
  if (engine || !ms) {
    notice.classList.add('gg-clickable');
    if (engine) notice.append(' · ', noticeButton('gg-open', t('Check settings'), () => openSettings(engine)));
    const close = noticeButton('gg-close', '×', closeNotice);
    close.setAttribute('aria-label', DISMISS);
    notice.append(close);
  }
  document.body.appendChild(notice);
  if (ms) noticeTimer = setTimeout(closeNotice, ms);
}

function openSettings(engine) {
  if (!chrome.runtime?.id) return stop();
  chrome.runtime.sendMessage({ type: 'open_settings', engine, channel }, () => void chrome.runtime.lastError);
  closeNotice();
}

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

// Apply the display settings. This can run again on a finished translation, so
// it never needs the engine.
function dress(span) {
  const { text, translation, source, engine, time } = shown.get(span);
  const credit = googleCredit?.parentNode === span;
  const below = settings.layout === 'below';
  span.className = ['pink-translation', below && 'gg-below', !settings.showOriginal && 'gg-only',
    engine && settings.showEngine && 'gg-show-engine'].filter(Boolean).join(' ');
  // Keep punctuation on the right side of Arabic and Hebrew, whatever the page around it.
  const words = RIGHT_TO_LEFT.test(translation) ? `\u2068${translation}\u2069` : translation;
  // The brackets set a translation apart from the message it follows.
  span.textContent = below || !settings.showOriginal ? words : ` (${words})`;
  span.lang = settings.targetLanguage;
  if (settings.languageBadge && source) span.prepend(languageBadge(source));
  if (credit) creditGoogle(span);
  // The stylesheet picks a readable default for the light and dark themes.
  span.style.color = settings.color === CONTENT_DEFAULTS.color ? '' : settings.color;
  if (engine) {
    span.title = [!settings.showOriginal && text, [languageName(source), engine, time].filter(Boolean).join(' · '), t('Click to correct')]
      .filter(Boolean).join('\n');
  }
}

function languageBadge(source) {
  const badge = document.createElement('span');
  badge.className = 'gg-language';
  badge.append(flagIcon(source), languageCode(source));
  return badge;
}

function showProblem(response) {
  const error = response?.error || t('Translation failed');
  const key = response?.issue || error;
  const now = Date.now();
  const retry = response?.retryAt;
  retryFailed(retry);
  // One notice for each outage. Failing again soon after a new try is still the same one.
  const known = outages.get(key) + SAME_OUTAGE_MS > now;
  outages.set(key, retry || Infinity);
  if (known) return;
  noticeRoute = response?.routeToken;
  if (!document.body) return;
  const time = retry && new Date(retry).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  // While nothing can translate at all, and waiting won't change that, it stays until someone has seen it.
  showNotice(['GGTranslate', error, time && t('Retry at $1', time)].filter(Boolean).join(' · '),
    { engine: !time && response?.issue ? response.issue.split(':')[0] : undefined, ms: !time && response?.blocked ? 0 : 8000 });
}

// Google asks for its badge beside results. One link moves to the newest line,
// because a badge on every message would drown out the chat.
let googleCredit;
function creditGoogle(span) {
  googleCredit ??= googleBadge();
  span.appendChild(googleCredit);
}

function googleBadge() {
  const link = document.createElement('a');
  link.className = 'gg-google';
  link.href = 'https://translate.google.com';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.title = 'Translated by Google';
  link.setAttribute('aria-label', 'Translated by Google');
  return link;
}

function append(node, text, response) {
  if (!node.isConnected) return;
  const span = document.createElement('span');
  const details = { text: seen.get(node), translation: text, source: response.source };
  shown.set(span, details);
  noteLanguage(response.source, details.text);
  if (response.engine) {
    const name = details.engine = { official: 'Google Cloud', gtx: t('Free Google'), local: t('Local LLM'), browser: t('On-device'), offline: t('Offline packs'),
      azure: 'Azure', deepl: 'DeepL', dictionary: t('Dictionary') }[response.engine];
    details.time = response.cached ? t('cached') : response.ms + ' ms';
    if (response.waitMs > 0) details.time += ' · ' + t('waited $1 ms', response.waitMs);
    span.dataset.ggEngine = name;
    corrections.set(span, { text: seen.get(node), translation: text });
  }
  dress(span);
  if (response.engine === 'gtx' || response.engine === 'official') creditGoogle(span);
  rendered.set(node, span);
  lineBody(node).appendChild(span);
  if (node === askRow) hideAsk();
}

function cancelRow(node) {
  const ticket = pending.get(node);
  if (!ticket) return;
  pending.delete(node);
  seen.delete(node);
  if (ticket.sent && chrome.runtime?.id) {
    chrome.runtime.sendMessage({ type: 'cancel_row', id: ticket.id }, () => void chrome.runtime.lastError);
  }
}

// When their engine is back, try the newest failed lines again and let the toolbar know.
function retryFailed(time) {
  const now = Date.now();
  if (!(time > now) || (retryTimer && retryTime <= time)) return;
  clearTimeout(retryTimer);
  retryTime = time;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    if (!chrome.runtime?.id) return stop();
    chrome.runtime.sendMessage({ type: 'check_routes' }, () => void chrome.runtime.lastError);
    recoverRows(null, false, true);
  }, time - now + 500);
}

function forget(node) {
  cancelRow(node);
  if (node === askRow) hideAsk();
  rendered.delete(node);
  failed.delete(node);
  node.querySelector(OUTPUT)?.remove();
}

// Twitch reuses and deletes rows while translation is paused or the tab is hidden too.
function clearStale(node) {
  if (!seen.has(node) || seen.get(node) === messageText(node)) return;
  forget(node);
  seen.delete(node);
}

function prepareRow(node) {
  if (!active() || !node.isConnected) return;
  const text = isFromIgnoredUser(node) ? '' : messageText(node);
  if (seen.get(node) === text) {
    const span = rendered.get(node);
    if (span?.isConnected === false) lineBody(node).appendChild(span);
    return;
  }
  // VOD seeks and virtualised lists may reuse a row or fill it after insertion.
  forget(node);
  seen.set(node, text);
  if (!text) return;
  const plan = rowLanguage(text);
  if (plan === null) return;
  return { node, text, plan };
}

// `asked` hears what became of a message that someone clicked.
function processMessageNode({ node, text, plan, asked }) {
  if (!chrome.runtime?.id) return stop();
  const ticket = { id: ++sequence, sent: false };
  pending.set(node, ticket);
  const valid = () => pending.get(node) === ticket && node.isConnected && active() &&
    path === (globalThis.location?.pathname || '') && text === messageText(node) && !isFromIgnoredUser(node);
  const dispatch = (source) => {
    if (pending.get(node) !== ticket) return;
    if (!valid() || (!asked && (source === null || skipLanguage(settings, source)))) {
      noteChinese(source, text);
      pending.delete(node);
      asked?.();
      return;
    }
    if (!chrome.runtime?.id) return stop();
    ticket.sent = true;
    chrome.runtime.sendMessage({ type: 'translate', id: ticket.id, text, channel, source, game: getGame(), ...(asked && { asked: true }),
      ...(source && source === channelSource(sourceHints, channel) && { assume: true }) }, (response) => {
      const error = chrome.runtime.lastError;
      if (pending.get(node) !== ticket) return;
      const current = valid();
      pending.delete(node);
      if (!current) return asked?.();
      if (!error && response?.success) {
        if (response.engine && !response.cached) {
          // A limit that leaves room for one more request hasn't gone away.
          for (const key of outages.keys()) if (key.startsWith(response.engine + ':') && !key.endsWith(':limit')) outages.delete(key);
        }
        if (response.translation) append(node, response.translation, response);
      } else if (asked) {
        // The button says what went wrong. It says nothing about the rest of chat.
        seen.set(node, text);
      } else if (response?.skipped) {
        if (response.skipped === 'cancelled') seen.delete(node);
      } else if (error && !lost.has(node)) {
        // The browser stopped the worker in the middle of this. It starts again when asked.
        lost.add(node);
        seen.delete(node);
        setTimeout(() => active() && node.isConnected && scan([node]), 1000);
      } else {
        failed.set(node, response?.routeToken);
        showProblem(error ? { error: t('Extension error') } : response);
      }
      asked?.(error ? { error: t('Extension error') } : response);
    });
  };
  const detector = chrome.i18n?.detectLanguage ? detectLocally : null;
  const source = resolveLanguage(plan, detector);
  if (source?.then) source.then(dispatch);
  else dispatch(source);
}

// Use one canonical row even when a VOD message contains another matching element.
function canonical(node) {
  const parent = node.parentElement?.closest(adapter.line);
  return parent && chatContainer.contains(parent) ? parent : node;
}

function scan(nodes, catchingUp = false) {
  const rows = [...new Set([...nodes].map(canonical))];
  // Joining still looks back exactly ten rows. During live bursts, ineligible
  // lines must not push translations out. Also clear stale output on reused rows.
  const candidates = catchingUp ? rows.slice(-CATCH_UP) : rows;
  const waiting = candidates.map(prepareRow).filter((row) => row && !useDictionary(row));
  // The toolbar says when chat is too fast. Lines that may be in the reader's own language don't count.
  const lines = waiting.slice(0, -LIVE_BURST).filter(({ plan }) => typeof plan === 'string').length;
  if (lines && chrome.runtime?.id) chrome.runtime.sendMessage({ type: 'left_out', lines }, () => void chrome.runtime.lastError);
  waiting.slice(-LIVE_BURST).forEach(processMessageNode);
}

// The dictionary costs nothing, so it covers every line however busy chat is.
function useDictionary({ node, text, plan }) {
  const known = dictionary.get(text.toLowerCase());
  if (known) append(node, known, { engine: 'dictionary', ms: 0, source: typeof plan === 'string' ? plan : '' });
  return known;
}

function catchUp() {
  if (chatContainer && active()) scan(chatContainer.querySelectorAll(adapter.line), true);
}

// A correction only touches the lines it matches. Everything else stays on screen.
function applyDictionary() {
  const before = dictionary;
  dictionary = dictionaryEntries(settings);
  if (!chatContainer) return;
  const rows = [...new Set([...chatContainer.querySelectorAll(adapter.line)].map(canonical))].filter((node, index, all) => {
    const key = seen.get(node)?.toLowerCase();
    // Without an entry a line needs an engine again. Older ones keep what they show.
    return key && before.get(key) !== dictionary.get(key) && (dictionary.has(key) || index >= all.length - CATCH_UP);
  });
  for (const node of rows) seen.delete(node);
  if (active()) scan(rows);
}

function recoverRows(token, skipped = false, automatic = false) {
  if (!chatContainer) return;
  const rows = [...new Set([...chatContainer.querySelectorAll(adapter.line)].map(canonical))].slice(-CATCH_UP);
  for (const node of rows) {
    const text = seen.get(node);
    const last = retried.get(node);
    const times = last && last.text === text ? last.times : 0;
    if (automatic && failed.has(node)) {
      if (times >= MAX_RETRIES) continue;
      retried.set(node, { text, times: times + 1 });
    }
    // Avoid retrying a fresh failure that arrived during the save debounce.
    if ((failed.has(node) && failed.get(node) !== token) || (skipped && !rendered.has(node) && !pending.has(node))) seen.delete(node);
  }
  if (active()) scan(rows);
}

function handleMutations(mutations) {
  const live = active() && path === globalThis.location.pathname;
  if (mutations.some((m) => m.removedNodes?.length)) {
    for (const node of pending.keys()) {
      if (!node.isConnected || !chatContainer.contains(node)) cancelRow(node);
    }
  }
  const rows = new Set();
  for (const { target, addedNodes } of mutations) {
    const owner = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
    if (owner?.closest(OUTPUT)) continue;
    const row = owner?.closest(adapter.line);
    if (row) rows.add(row);
    for (const node of addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches(OUTPUT)) continue;
      if (node.matches(adapter.line)) rows.add(node);
      else if (!row) node.querySelectorAll(adapter.line).forEach((line) => rows.add(line));
    }
  }
  if (live) scan(rows);
  else rows.forEach(clearStale);
  moveAsk();
}

function cancelPending() {
  hideAsk();
  for (const node of pending.keys()) seen.delete(node);
  pending.clear();
  if (chrome.runtime?.id) chrome.runtime.sendMessage({ type: 'cancel' }, () => void chrome.runtime.lastError);
}

// 7TV and Twitch can both have a chat on the page, with one of them hidden.
function findChat() {
  const found = ADAPTERS.flatMap((candidate) => [...document.querySelectorAll(candidate.container)].map((node) => [node, candidate]));
  return (found.length > 1 && found.find(([node]) => node.checkVisibility?.({ visibilityProperty: true }))) || found[0] || [];
}

function watchChat() {
  if (!chrome.runtime?.id) return stop();
  if (document.hidden) return;
  const nextPath = globalThis.location?.pathname || '';
  if (nextPath !== path) {
    pathSince = path && Date.now();
    lastOwner = channel;
  }
  let nextChannel = getChannel();
  // A replay's address changes before its page does. Don't use the last owner's rules for it.
  if (nextChannel && nextChannel === lastOwner && Date.now() - pathSince < 2000 && nextPath.startsWith('/videos/') &&
      parseNames(settings.channels).size) nextChannel = '';
  const [found, nextAdapter] = findChat();
  if (found === chatContainer && path === nextPath && channel === nextChannel) return updateCompose();
  observer?.disconnect();
  closeCorrection();
  hideAsk();
  if (chatContainer) cancelPending();
  clearNotices();
  if (channel !== nextChannel) heard.length = chinese.length = 0;
  channel = nextChannel;
  path = nextPath;
  adapter = nextAdapter;
  chatContainer = found;
  updateCompose();
  if (!found) return;
  observer = new MutationObserver(handleMutations);
  observer.observe(found, { childList: true, subtree: true, characterData: true });
  catchUp();
}

// The page keeps this old script after an update, but it can no longer reach the
// extension. Only a refresh loads the new one, so say so until it is dismissed.
let stopped = false;
// Chrome can't translate these once they apply.
const STOPPED = t('GGTranslate was updated or turned off · Refresh this tab to translate chat');
const DISMISS = t('Dismiss');
function stop() {
  // A click on an old button gets here again. That mustn't take the request to refresh away.
  if (!stopped) clearNotices();
  observer?.disconnect();
  clearInterval(chatCheck);
  clearTimeout(retryTimer);
  closeCorrection(true);
  hideAsk();
  pending.clear();
  removeCompose();
  if (stopped || !settings.enabled || !chatContainer || !document.body) return;
  stopped = true;
  showNotice(STOPPED);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  const wasAllowed = allowedChannel(settings, channel);
  synced = { ...synced };
  for (const key of Object.keys(CONTENT_DEFAULTS)) if (changes[key]) synced[key] = changes[key].newValue ?? CONTENT_DEFAULTS[key];
  const next = fromSync(synced);
  const changed = Object.keys(next).filter((key) => (changes[key] || changes[SCRIPT_FIELDS[key]]) && settings[key] !== next[key]);
  for (const key of changed) settings[key] = next[key];
  if (changes.sourceHints) {
    const old = channelSource(sourceHints, channel);
    sourceHints = changes.sourceHints.newValue || {};
    if (channelSource(sourceHints, channel) !== old && !changed.length) {
      // Keep successful translations and avoid resending already billed text.
      clearNotices();
      recoverRows(null, true);
      updateCompose(true);
      return;
    }
  }
  if (changed.length && changed.every((key) => key.startsWith('slang'))) return applyDictionary();
  if (changed.some((key) => DISPLAY_FIELDS.includes(key))) {
    document.querySelectorAll('.pink-translation').forEach((span) => shown.has(span) && dress(span));
  }
  if (changed.includes('targetLanguage')) closeCorrection();
  updateCompose(changed.some((key) => COMPOSE_FIELDS.includes(key) || key === 'targetLanguage'));
  // None of these change what a message says.
  const unchanged = [...DISPLAY_FIELDS, ...COMPOSE_FIELDS, 'askButton', 'channels', 'channelMode'];
  if (wasAllowed === allowedChannel(settings, channel) && changed.every((key) => unchanged.includes(key))) return;
  ignoredUsers = parseIgnoredUsers(settings.ignoredUsers);
  dictionary = dictionaryEntries(settings);
  cancelPending();
  clearNotices();
  if (changed.some((key) => key !== 'enabled' && !unchanged.includes(key))) {
    seen = new WeakMap();
    rendered = new WeakMap();
    failed = new WeakMap();
    chatContainer?.querySelectorAll(OUTPUT).forEach((node) => node.remove());
  }
  if (toggled && changed.includes('enabled')) {
    showNotice('GGTranslate · ' + (settings.enabled ? t('Translation is on.') : t('Translation is off on every channel.')), { ms: 2500 });
  }
  toggled = false;
  catchUp();
});

document.addEventListener('visibilitychange', () => {
  if (stopped) return;
  if (document.hidden) {
    cancelPending();
    pauseDraft();
  } else {
    watchChat();
    catchUp();
    resumeDraft();
  }
});

function startWatching() {
  if (!chrome.runtime?.id) return;
  chrome.storage.sync.get({ ...CONTENT_DEFAULTS, sourceHints: {} }, (stored) => {
    if (chrome.runtime.lastError || !stored) {
      setTimeout(startWatching, 5000);
      return;
    }
    sourceHints = stored.sourceHints;
    synced = stored;
    settings = fromSync(stored);
    ignoredUsers = parseIgnoredUsers(settings.ignoredUsers);
    dictionary = dictionaryEntries(settings);
    watchChat();
    chatCheck = setInterval(watchChat, 1000);
  });
}

startWatching();
