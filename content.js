// content.js - The Observer

// Twitch's class names and attributes. Update these if Twitch changes its layout.
const SELECTORS = {
  CHAT_CONTAINER: '.chat-scrollable-area__message-container',
  MESSAGE_LINE: '.chat-line__message',
  MESSAGE_TEXT: '.text-fragment',
  DISPLAY_NAME: ['.chat-author__display-name', '[data-a-target="chat-message-username"]', '.chat-line__username'],
  LOGIN_ATTRIBUTE: 'data-a-user'
};

const TRANSLATION_CLASS = 'pink-translation';
const ERROR_CLASS = 'translation-failure';
const OVERLAY_ID = 'twitch-translator-overlay';

const CATCH_UP_MESSAGES = 10; // Recent messages to translate on joining a chat or returning to it

// Any letter outside A-Z. Emoji, punctuation and invisible characters are not letters.
const FOREIGN_LETTER = /(?![A-Za-z])\p{L}/u;

const CONTENT_DEFAULTS = { enabled: true, color: '#ff69b4', ignoredUsers: '' };
let settings = { ...CONTENT_DEFAULTS, enabled: false };
const pendingMessages = new Map();
let ignoredUsers = new Set();
let observer = null;
let chatContainer = null;
let chatCheck = null;

// --- Settings ---

function parseIgnoredUsers(list) {
  return new Set((list || '').split(/[,\r\n]+/).map((name) => name.trim().replace(/^@/, '').toLowerCase()).filter(Boolean));
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  if (changes.color) {
    settings.color = changes.color.newValue ?? CONTENT_DEFAULTS.color;
    document.querySelectorAll(`.${TRANSLATION_CLASS}`).forEach((el) => { el.style.color = settings.color; });
  }
  if (changes.ignoredUsers) ignoredUsers = parseIgnoredUsers(changes.ignoredUsers.newValue);
  if (changes.enabled) {
    settings.enabled = changes.enabled.newValue ?? CONTENT_DEFAULTS.enabled;
    if (settings.enabled) catchUp();
    else forgetPending();
  }
});

// --- Settings overlay ---

function toggleSettings() {
  const existing = document.getElementById(OVERLAY_ID);
  if (existing) existing.remove();
  else createSettingsOverlay();
}

function createSettingsOverlay() {
  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    background-color: rgba(0, 0, 0, 0.5);
    z-index: 2147483647;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(2px);
  `;
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) overlay.remove();
  });

  const iframe = document.createElement('iframe');
  iframe.src = chrome.runtime.getURL('popup.html');
  iframe.title = 'GGTranslate settings';
  iframe.addEventListener('load', () => iframe.focus(), { once: true });
  iframe.style.cssText = `
    width: 80vw;
    max-width: 1100px;
    height: 70vh;
    max-height: 700px;
    border: none;
    border-radius: 12px;
    box-shadow: 0 10px 40px rgba(0,0,0,0.7);
    background-color: #18181b;
  `;

  overlay.appendChild(iframe);
  document.body.appendChild(overlay);
}

// Before focus enters an iframe, Escape can land in the Twitch document.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const overlay = document.getElementById(OVERLAY_ID);
  if (overlay) {
    event.stopPropagation();
    overlay.remove();
  }
}, true);

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'toggle_settings') {
    toggleSettings();
    sendResponse({ ok: true });
  }
});

// The settings page asks to be closed. Ignore the same message from anything else on the page.
window.addEventListener('message', (event) => {
  if (event.data?.type !== 'close_translator_settings') return;
  const overlay = document.getElementById(OVERLAY_ID);
  if (overlay && event.source === overlay.querySelector('iframe')?.contentWindow) overlay.remove();
});

// --- Messages ---

function shouldTranslate(text) {
  return FOREIGN_LETTER.test(text.normalize('NFC'));
}

// Matches the login name as well as the display name, which can be in another script
function isFromIgnoredUser(node) {
  if (ignoredUsers.size === 0) return false;
  const names = [
    node.getAttribute(SELECTORS.LOGIN_ATTRIBUTE),
    node.querySelector(`[${SELECTORS.LOGIN_ATTRIBUTE}]`)?.getAttribute(SELECTORS.LOGIN_ATTRIBUTE),
    ...SELECTORS.DISPLAY_NAME.map((selector) => node.querySelector(selector)?.textContent)
  ];
  return names.some((name) => name && ignoredUsers.has(name.trim().toLowerCase()));
}

function processMessageNode(node) {
  // Leave the message untagged, so catchUp() can pick it up later
  if (!settings.enabled || document.hidden) return;
  if (node.dataset.translated === 'true') return;
  node.dataset.translated = 'true';

  if (isFromIgnoredUser(node)) return;

  // Text fragments leave out emotes, links and mentions
  const text = [...node.querySelectorAll(SELECTORS.MESSAGE_TEXT)].map((part) => part.textContent).join('');
  if (!shouldTranslate(text)) return;

  // After the extension is updated, this old copy can no longer reach it
  if (!chrome.runtime?.id) {
    stop();
    return;
  }

  const ticket = Symbol();
  pendingMessages.set(node, ticket);
  chrome.runtime.sendMessage({ type: 'translate', text }, (response) => {
    const error = chrome.runtime.lastError;
    // A hidden tab may already have come back and requested this line again.
    if (pendingMessages.get(node) !== ticket) return;
    pendingMessages.delete(node);
    if (error) {
      console.warn('GGTranslate:', error.message);
      appendToMessage(node, 'Extension error', ERROR_CLASS);
    } else if (response?.success) {
      if (response.translation) appendToMessage(node, response.translation, TRANSLATION_CLASS, settings.color);
    } else if (response?.skipped) {
      if (response.skipped === 'cancelled') delete node.dataset.translated;
    } else {
      appendToMessage(node, response?.error || 'Translation failed', ERROR_CLASS);
    }
  });
}

function appendToMessage(node, text, className, color) {
  if (!node.isConnected) return; // Twitch has already removed the message
  const span = document.createElement('span');
  span.className = className;
  span.textContent = ` (${text})`;
  if (color) span.style.color = color;
  node.appendChild(span);
}

// Translates the newest messages that arrived while the extension wasn't watching
function catchUp() {
  if (!chatContainer) return;
  [...chatContainer.querySelectorAll(SELECTORS.MESSAGE_LINE)].slice(-CATCH_UP_MESSAGES).forEach(processMessageNode);
}

// --- Watching chat ---

function handleMutations(mutations) {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.matches(SELECTORS.MESSAGE_LINE)) processMessageNode(node);
      else node.querySelectorAll(SELECTORS.MESSAGE_LINE).forEach(processMessageNode);
    }
  }
}

function forgetPending() {
  // Make these lines eligible for catchUp immediately, even if the worker
  // has not yet acknowledged the cancellation.
  for (const node of pendingMessages.keys()) delete node.dataset.translated;
  pendingMessages.clear();
}

function cancelPending() {
  forgetPending();
  if (chrome.runtime?.id) chrome.runtime.sendMessage({ type: 'cancel' }, () => void chrome.runtime.lastError);
}

// Twitch swaps the chat container without reloading the page, so keep checking for a new one
function watchChat() {
  const found = document.querySelector(SELECTORS.CHAT_CONTAINER);
  if (found === chatContainer) return;

  observer?.disconnect();
  if (chatContainer) cancelPending();
  chatContainer = found;
  if (!found) return;

  observer = new MutationObserver(handleMutations);
  observer.observe(found, { childList: true, subtree: true });
  catchUp();
}

function stop() {
  observer?.disconnect();
  clearInterval(chatCheck);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelPending();
  else catchUp();
});

function startWatching() {
  if (!chrome.runtime?.id) return;
  chrome.storage.sync.get(CONTENT_DEFAULTS, (stored) => {
    if (chrome.runtime.lastError || !stored) {
      setTimeout(startWatching, 5000);
      return;
    }
    settings = stored;
    ignoredUsers = parseIgnoredUsers(stored.ignoredUsers);
    watchChat();
    chatCheck = setInterval(watchChat, 1000);
  });
}

startWatching();
