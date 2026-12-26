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
const CATCH_UP = 10;
// Matches the worker's queue, so a raid or a hype moment reaches one request.
const LIVE_BURST = 40;
let settings = { ...CONTENT_DEFAULTS, enabled: false };
let ignoredUsers = new Set();
let dictionary = new Map();
let channel = '';
let sourceHints = {};
let path = '';
let observer, chatCheck, chatContainer, adapter;
let seen = new WeakMap();
const pending = new Map();
let failed = new WeakMap();
let noticeRoute;
let rendered = new WeakMap();
let sequence = 0;
let notice, noticeTimer;
const outages = new Map();

function parseIgnoredUsers(list) {
  return parseNames(list);
}

function getChannel() {
  const parts = (globalThis.location?.pathname || '').toLowerCase().split('/').filter(Boolean);
  let login = parts[0];
  if (login === 'u') login = parts[1];
  else if (login === 'popout' && parts[1] === 'u') login = parts[2];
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
  if (request.type === 'routes_changed') {
    if (request.routeToken !== noticeRoute) clearNotices();
    recoverRows(request.routeToken);
  }
});

function isFromIgnoredUser(node) {
  if (!ignoredUsers.size) return false;
  const names = [
    node.getAttribute('data-a-user'), node.querySelector('[data-a-user]')?.getAttribute('data-a-user'),
    ...AUTHORS.map((selector) => node.querySelector(selector)?.textContent)
  ];
  return names.some((name) => name && name.split(/[()]/).some((s) => ignoredUsers.has(s.trim().toLowerCase())));
}

function lineBody(node) {
  return node.querySelector(adapter.body) || node;
}

function messageText(node) {
  if (node.querySelector('.seventv-user-message.deleted, .seventv-chat-message-moderated, [data-a-target="chat-deleted-message-placeholder"]')) return '';
  const body = lineBody(node);
  return [...body.querySelectorAll(adapter.text)]
    .filter((part) => !part.closest?.(REJECTED_TEXT) && !part.querySelector?.(adapter.text))
    .map((part) => part.textContent).join(' ').replace(/\s+/g, ' ').trim().normalize('NFC');
}

function rowLanguage(text) {
  const source = dictionary.has(text.trim().toLowerCase()) ? languageHint(text) :
    planLanguage(text, settings, channelSource(sourceHints, channel));
  return typeof source === 'string' && skipLanguage(settings, source) ? null : source;
}

function active() {
  return settings.enabled && !document.hidden && allowedChannel(settings, channel);
}

function clearNotices() {
  outages.clear();
  notice?.remove();
  if (noticeTimer) clearTimeout(noticeTimer);
  notice = noticeTimer = undefined;
}

function showNotice(text) {
  notice?.remove();
  if (noticeTimer) clearTimeout(noticeTimer);
  notice = document.createElement('div');
  notice.className = 'ggtranslate-notice';
  notice.setAttribute('role', 'status');
  notice.textContent = text;
  document.body.appendChild(notice);
}

function paint(span) {
  // The stylesheet picks a readable default for the light and dark themes.
  span.style.color = settings.color === CONTENT_DEFAULTS.color ? '' : settings.color;
}

function showProblem(response) {
  const error = response?.error || 'Translation failed';
  const key = response?.issue || error;
  const now = Date.now();
  if (outages.get(key) > now) return;
  const retry = response?.retryAt;
  outages.set(key, retry || Infinity);
  noticeRoute = response?.routeToken;
  if (!document.body) return;
  const time = retry && new Date(retry).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  showNotice('GGTranslate · ' + error + (time ? ' · Retry at ' + time : ' · Check settings'));
  noticeTimer = setTimeout(() => notice?.remove(), 8000);
}

// Google asks for its badge beside results. One link moves to the newest line,
// because a badge on every message would drown out the chat.
let googleCredit;
function creditGoogle(span) {
  if (!googleCredit) {
    googleCredit = document.createElement('a');
    googleCredit.className = 'gg-google';
    googleCredit.href = 'https://translate.google.com';
    googleCredit.target = '_blank';
    googleCredit.rel = 'noopener noreferrer';
    googleCredit.title = 'Translated by Google';
    googleCredit.setAttribute('aria-label', 'Translated by Google');
  }
  span.appendChild(googleCredit);
}

function append(node, text, response) {
  if (!node.isConnected) return;
  const span = document.createElement('span');
  span.className = 'pink-translation';
  span.textContent = ` (${text})`;
  paint(span);
  if (response.engine) {
    const name = { official: 'Google Cloud', gtx: 'Free Google', local: 'Local LLM', browser: 'On-device', offline: 'Offline packs',
      azure: 'Azure', deepl: 'DeepL', dictionary: 'Dictionary' }[response.engine];
    span.title = `${name} · ${response.cached ? 'cached' : response.ms + ' ms'}`;
    if (response.waitMs > 0) span.title += ` · waited ${response.waitMs} ms`;
    span.dataset.ggEngine = name;
    span.classList.toggle('gg-show-engine', settings.showEngine);
    span.title += '\nClick to correct';
    corrections.set(span, { text: seen.get(node), translation: text });
    if (response.engine === 'gtx' || response.engine === 'official') creditGoogle(span);
  }
  rendered.set(node, span);
  lineBody(node).appendChild(span);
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

function prepareRow(node) {
  if (!active() || !node.isConnected) return;
  const text = isFromIgnoredUser(node) ? '' : messageText(node);
  if (seen.get(node) === text) {
    const span = rendered.get(node);
    if (span?.isConnected === false) lineBody(node).appendChild(span);
    return;
  }
  // VOD seeks and virtualised lists may reuse a row or fill it after insertion.
  cancelRow(node);
  rendered.delete(node);
  failed.delete(node);
  node.querySelector(OUTPUT)?.remove();
  seen.set(node, text);
  if (!text) return;
  const plan = rowLanguage(text);
  if (plan === null) return;
  return { node, text, plan };
}

function processMessageNode({ node, text, plan }) {
  if (!chrome.runtime?.id) return stop();
  const known = dictionary.get(text.toLowerCase());
  if (known) return append(node, known, { engine: 'dictionary', ms: 0 });

  const ticket = { id: ++sequence, sent: false };
  pending.set(node, ticket);
  const valid = () => pending.get(node) === ticket && node.isConnected && active() &&
    path === (globalThis.location?.pathname || '') && text === messageText(node) && !isFromIgnoredUser(node);
  const dispatch = (source) => {
    if (pending.get(node) !== ticket) return;
    if (!valid() || source === null || skipLanguage(settings, source)) {
      pending.delete(node);
      return;
    }
    if (!chrome.runtime?.id) return stop();
    ticket.sent = true;
    chrome.runtime.sendMessage({ type: 'translate', id: ticket.id, text, channel, source, game: getGame() }, (response) => {
      const error = chrome.runtime.lastError;
      if (pending.get(node) !== ticket) return;
      const current = valid();
      pending.delete(node);
      if (!current) return;
      if (!error && response?.success) {
        if (response.engine && !response.cached) {
          for (const key of outages.keys()) if (key.startsWith(response.engine + ':')) outages.delete(key);
        }
        if (response.translation) append(node, response.translation, response);
      } else if (response?.skipped) {
        if (response.skipped === 'cancelled') seen.delete(node);
      } else {
        failed.set(node, response?.routeToken);
        showProblem(error ? { error: 'Extension error' } : response);
      }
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
  candidates.map(prepareRow).filter(Boolean).slice(-LIVE_BURST).forEach(processMessageNode);
}

function catchUp() {
  if (chatContainer && active()) scan(chatContainer.querySelectorAll(adapter.line), true);
}

// A correction only touches the lines it matches. Everything else stays on screen.
function applyDictionary() {
  const before = dictionary;
  dictionary = dictionaryEntries(settings);
  if (!chatContainer) return;
  const rows = [...new Set([...chatContainer.querySelectorAll(adapter.line)].map(canonical))].filter((node) => {
    const key = seen.get(node)?.toLowerCase();
    return key && before.get(key) !== dictionary.get(key);
  });
  for (const node of rows) seen.delete(node);
  if (active()) scan(rows);
}

function recoverRows(token) {
  if (!chatContainer) return;
  const rows = [...new Set([...chatContainer.querySelectorAll(adapter.line)].map(canonical))].slice(-CATCH_UP);
  for (const node of rows) {
    // Avoid retrying a fresh failure that arrived during the save debounce.
    if (failed.has(node) && failed.get(node) !== token) seen.delete(node);
  }
  if (active()) scan(rows);
}

function handleMutations(mutations) {
  if (!active() || path !== globalThis.location.pathname) return;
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
  scan(rows);
}

function cancelPending() {
  for (const node of pending.keys()) seen.delete(node);
  pending.clear();
  if (chrome.runtime?.id) chrome.runtime.sendMessage({ type: 'cancel' }, () => void chrome.runtime.lastError);
}

function watchChat() {
  if (!chrome.runtime?.id) return stop();
  if (document.hidden) return;
  const nextPath = globalThis.location?.pathname || '';
  const nextChannel = getChannel();
  let found, nextAdapter;
  for (const candidate of ADAPTERS) {
    found = document.querySelector(candidate.container);
    if (found) {
      nextAdapter = candidate;
      break;
    }
  }
  if (found === chatContainer && path === nextPath && channel === nextChannel) return;
  observer?.disconnect();
  if (chatContainer) cancelPending();
  clearNotices();
  channel = nextChannel;
  path = nextPath;
  adapter = nextAdapter;
  chatContainer = found;
  if (!found) return;
  observer = new MutationObserver(handleMutations);
  observer.observe(found, { childList: true, subtree: true, characterData: true });
  catchUp();
}

// The page keeps this old script after an update, but it can no longer reach the
// extension. Only a refresh loads the new one, so say so until it is dismissed.
let stopped = false;
function stop() {
  clearNotices();
  observer?.disconnect();
  clearInterval(chatCheck);
  pending.clear();
  if (stopped || !settings.enabled || !chatContainer || !document.body) return;
  stopped = true;
  showNotice('GGTranslate was updated or turned off · Refresh this tab to translate chat');
  notice.classList.add('gg-stays');
  notice.title = 'Dismiss';
  notice.addEventListener('click', ({ currentTarget }) => currentTarget.remove());
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  const wasAllowed = allowedChannel(settings, channel);
  const changed = Object.keys(CONTENT_DEFAULTS).filter((key) =>
    changes[key] && settings[key] !== (changes[key].newValue ?? CONTENT_DEFAULTS[key]));
  for (const key of changed) settings[key] = changes[key].newValue ?? CONTENT_DEFAULTS[key];
  if (changes.sourceHints) {
    const old = channelSource(sourceHints, channel);
    sourceHints = changes.sourceHints.newValue || {};
    if (channelSource(sourceHints, channel) !== old && !changed.length) {
      // Keep successful translations and avoid resending already billed text.
      clearNotices();
      recoverRows(null);
      return;
    }
  }
  if (changed.length && changed.every((key) => key.startsWith('slang'))) return applyDictionary();
  if (changed.includes('color') || changed.includes('showEngine')) {
    document.querySelectorAll('.pink-translation').forEach((span) => {
      paint(span);
      span.classList.toggle('gg-show-engine', settings.showEngine);
    });
  }
  if (wasAllowed === allowedChannel(settings, channel) &&
      changed.every((key) => ['color', 'showEngine', 'channels', 'channelMode'].includes(key))) return;
  ignoredUsers = parseIgnoredUsers(settings.ignoredUsers);
  dictionary = dictionaryEntries(settings);
  cancelPending();
  clearNotices();
  if (changed.some((key) => !['enabled', 'channels', 'channelMode', 'color', 'showEngine'].includes(key))) {
    seen = new WeakMap();
    rendered = new WeakMap();
    failed = new WeakMap();
    chatContainer?.querySelectorAll(OUTPUT).forEach((node) => node.remove());
  }
  catchUp();
});

document.addEventListener('visibilitychange', () => {
  if (stopped) return;
  if (document.hidden) cancelPending();
  else {
    watchChat();
    catchUp();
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
    settings = stored;
    ignoredUsers = parseIgnoredUsers(settings.ignoredUsers);
    dictionary = dictionaryEntries(settings);
    watchChat();
    chatCheck = setInterval(watchChat, 1000);
  });
}

startWatching();
