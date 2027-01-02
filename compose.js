// "Translate what I type" shows a translation of the unsent draft above the chat box.
// It is off until someone turns it on. Nothing here can send a message: Tab, or a
// click, only replaces the text in the box, and the viewer presses Enter themselves.
const CHAT_BOX = '[data-a-target="chat-input"]';
// Only this stream's own tags. Other links on the page belong to other streams.
const STREAM_TAGS = ':is(#live-channel-stream-information, .channel-info-content) a[href*="/directory/all/tags/"]';
const CHAT_LIMIT = 500;
const TYPING_PAUSE = 700;
let chatBox, boxObserver;
let bar, preview, previewText, previewNote, languageButton, undoButton, copyButton;
let draftTimer, draftRequest;
// Typing with an input method, such as Japanese, isn't finished until it says so.
let composing = false;
// While GGTranslate changes the box, its own changes are not a new draft.
let placing = false;
// A draft whose translation was closed with Escape, and one that waits for the tab to be seen again.
let dismissed = '', paused = false;
// The draft last read, its translation while one is offered, and the text put in the box.
let draft = '', offered = '', placed = '', original = '';

// Languages of recent messages, for channels that don't say what they speak, and what the Chinese
// ones look like. Kept in this page only.
const heard = [];
let chinese = [];
function noteLanguage(source, text) {
  if (!Object.hasOwn(LANGUAGES, source || '')) return;
  heard.push(source);
  if (heard.length > 40) heard.shift();
  noteChinese(source, text);
}
// Also for messages that aren't translated because the reader knows Chinese.
function noteChinese(source, text) {
  if (source === 'zh') chinese = [...chinese, text].slice(-20);
}

function channelLanguage() {
  const tags = [...document.querySelectorAll(STREAM_TAGS)].map((tag) => tag.getAttribute('data-a-target') || tag.textContent);
  const counts = new Map();
  for (const source of heard) counts.set(source, (counts.get(source) || 0) + 1);
  const found = channelSource(sourceHints, channel) || tagLanguage(tags) || [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return found === 'zh' ? writtenChinese(chinese) : found;
}

const composeTarget = () => isTarget(settings.composeLanguage) ? settings.composeLanguage : channelLanguage();

// Twitch's box is a Slate editor. Emotes in it are pictures named after their code.
function readBox(box) {
  if ('value' in box) return box.value;
  const parts = [...box.querySelectorAll('[data-slate-string], img[alt]')].map((node) => node.tagName === 'IMG' ? node.alt : node.textContent);
  return parts.join('').replace(/\uFEFF/g, '');
}

const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const compact = (text) => text.replace(/\s+/g, '');

async function selectBox(box) {
  // The editor follows the selection with a short delay. Until then a key would
  // replace everything, and Enter would send the old text.
  writing = true;
  for (let attempt = 0; attempt < 2; attempt++) {
    getSelection().selectAllChildren(box);
    await after(130);
    // A click meanwhile moves the caret, and the text would only be added to the draft.
    if (!box.isConnected || (!getSelection().isCollapsed && box.contains(getSelection().anchorNode))) break;
  }
  writing = false;
  return box.isConnected && !getSelection().isCollapsed && box.contains(getSelection().anchorNode);
}

// Replace the text the way a paste does, so Twitch keeps its own copy in step.
// Changing the page directly would leave Twitch sending the old text. Returns true,
// false if nothing changed, or null if something else is in the box now.
let writing = false;
async function writeBox(box, text) {
  const before = readBox(box);
  box.focus();
  if ('value' in box) {
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  const events = [
    () => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      return new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    },
    () => new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true })
  ];
  for (const event of events) {
    if (!await selectBox(box)) return false;
    box.dispatchEvent(event());
    await after(60);
    const now = readBox(box);
    // The viewer may already have typed more, or sent it.
    if (!now.trim() || compact(now).startsWith(compact(text))) return true;
    if (now !== before) return null;
  }
  return false;
}

function removeCompose() {
  clearTimeout(draftTimer);
  boxObserver?.disconnect();
  chatBox?.removeEventListener('input', draftChanged);
  chatBox?.removeEventListener('compositionstart', startComposing);
  chatBox?.removeEventListener('compositionend', endComposing);
  composing = paused = false;
  if (languageList?.anchor === languageButton) closeLanguages(false);
  bar?.remove();
  dropDraft();
  bar = chatBox = boxObserver = undefined;
  draft = offered = placed = original = dismissed = '';
}

function startComposing() {
  composing = true;
  clearTimeout(draftTimer);
}
function endComposing() {
  composing = false;
  setTimeout(() => draftChanged(undefined, true), 0);
}

// Nothing typed is sent while the tab is out of sight.
function pauseDraft() {
  if (!bar || !draft || offered || placed || preview.dataset.state === 'problem') return;
  clearTimeout(draftTimer);
  dropDraft();
  paused = true;
}

function resumeDraft() {
  if (paused && bar) draftChanged(undefined, true);
  paused = false;
}

// Runs every second with the chat check, because Twitch rebuilds its chat box.
function updateCompose(changed = false) {
  const wanted = settings.enabled && settings.composeEnabled && channel && allowedChannel(settings, channel);
  const box = wanted ? document.querySelector(CHAT_BOX) : null;
  if (!box) return bar && removeCompose();
  if (box !== chatBox || !bar?.isConnected) {
    removeCompose();
    makeBar(box);
  }
  showTarget();
  if (changed) draftChanged(undefined, true);
}

function makeBar(box) {
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    return node;
  };
  chatBox = box;
  bar = make('div', 'ggtranslate-compose');
  preview = make('div', 'gg-preview');
  preview.hidden = true;
  // A real button would keep people from selecting the text to copy it.
  previewText = make('div', 'gg-draft');
  previewText.dir = 'auto';
  previewText.addEventListener('click', () => offered && getSelection().isCollapsed && place());
  previewText.addEventListener('keydown', (event) => {
    if (!offered || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    place();
  });
  previewNote = make('span', 'gg-note');
  previewNote.setAttribute('role', 'status');
  undoButton = make('button', 'gg-undo', t('Undo'));
  undoButton.addEventListener('click', undo);
  copyButton = make('button', 'gg-undo', t('Copy'));
  copyButton.addEventListener('click', () => navigator.clipboard.writeText(previewText.textContent)
    .then(() => { copyButton.textContent = t('Copied'); }).catch(() => getSelection().selectAllChildren(previewText)));
  const foot = make('div', 'gg-foot');
  foot.append(previewNote, copyButton, undoButton);
  preview.append(previewText, foot);

  const line = make('div', 'gg-line');
  languageButton = make('button', 'gg-to');
  languageButton.setAttribute('aria-haspopup', 'dialog');
  languageButton.setAttribute('aria-expanded', 'false');
  languageButton.addEventListener('click', () => openLanguages({
    anchor: languageButton, label: t('Translate what I type into'), value: settings.composeLanguage,
    choices: [{ code: '', name: t('Channel’s language'), note: targetName(channelLanguage()) || t('Not known yet') },
      ...targetChoices().map(([code, name]) => ({ code, name }))],
    pick: (code) => chrome.runtime?.id && chrome.storage.sync.set(toSync({ composeLanguage: code }))
  }));
  line.append(languageButton);
  bar.append(preview, line);
  // Keep clicks and keys on these buttons away from Twitch's own shortcuts.
  for (const type of ['keydown', 'keypress', 'keyup', 'click', 'mousedown']) bar.addEventListener(type, (event) => event.stopPropagation());
  // A click here must not take the caret out of the chat box, but the text can be selected.
  bar.addEventListener('mousedown', (event) => previewText.contains(event.target) || event.preventDefault());

  const home = box.closest('.chat-input');
  if (home) home.prepend(bar);
  else (box.closest('form') || box).before(bar);
  boxObserver = new MutationObserver(() => draftChanged());
  boxObserver.observe(box, { childList: true, subtree: true, characterData: true });
  box.addEventListener('input', draftChanged);
  box.addEventListener('compositionstart', startComposing);
  box.addEventListener('compositionend', endComposing);
}

let targetShown;
function showTarget() {
  const target = composeTarget();
  if (targetShown === target && languageButton.firstChild) return;
  const changed = targetShown !== target;
  targetShown = target;
  dismissed = '';
  const name = targetName(target);
  const code = document.createElement('span');
  code.textContent = target ? languageCode(target) : t('Choose a language');
  languageButton.replaceChildren(t('Type in') + ' ', flagIcon(target), code);
  languageButton.title = name ? t('What you type is shown in $1. Click to change.', name) : t('Choose the language for what you type');
  languageButton.setAttribute('aria-label', name ? t('Translate what I type into $1. Change language', name) : t('Choose a language for what I type'));
  if (changed && draft) draftChanged(undefined, true);
}

function dropDraft() {
  if (draftRequest && chrome.runtime?.id) {
    chrome.runtime.sendMessage({ type: 'cancel_row', id: draftRequest }, () => void chrome.runtime.lastError);
  }
  draftRequest = undefined;
}

function show(state, { text = '', note = '', engine, undoable = false } = {}) {
  offered = state === 'ready' ? text : '';
  preview.hidden = state === 'hidden';
  preview.dataset.state = state;
  previewText.textContent = text;
  previewText.hidden = !text;
  for (const [name, value] of [['role', 'button'], ['tabindex', '0']]) {
    if (state === 'ready') previewText.setAttribute(name, value);
    else previewText.removeAttribute(name);
  }
  previewText.title = state === 'ready' ? t('Put this in the chat box') : '';
  if (text && targetShown) previewText.lang = targetShown;
  previewNote.replaceChildren(note);
  if (state === 'ready') {
    const key = document.createElement('kbd');
    key.textContent = 'Tab';
    previewNote.replaceChildren(key, note);
  }
  undoButton.hidden = !(state === 'placed' || undoable);
  copyButton.hidden = state !== 'problem' || !text;
  copyButton.textContent = t('Copy');
  bar.querySelector('.gg-google')?.remove();
  if (engine === 'gtx' || engine === 'official') preview.lastChild.append(googleBadge());
}

function draftChanged(event, force = false) {
  if (!bar || composing || placing) return;
  const text = readBox(chatBox).trim();
  if (text === draft && (!force || text === dismissed)) return;
  dismissed = '';
  draft = text;
  clearTimeout(draftTimer);
  // Leave the text alone after putting it in the box, until it is changed.
  if (placed && text === placed) return;
  placed = original = '';
  undoButton.hidden = true;
  dropDraft();
  if (!text) return show('hidden');
  // An older translation no longer matches, so Tab must not use it.
  if (offered) show('waiting', { text: offered });
  draftTimer = setTimeout(translateDraft, force ? 0 : TYPING_PAUSE);
}

// Names at the start say who a message is for, and aren't part of it. Emotes at either
// end stay as they are, so a service can't change their names.
function splitDraft(text) {
  const pictures = [chatBox, chatContainer].flatMap((place) => place ? [...place.querySelectorAll('img[alt]')] : []);
  const emotes = new Set(pictures.map((image) => image.alt));
  const words = text.split(/(\s+)/);
  const keep = (word) => !word.trim() || emotes.has(word);
  let start = 0, end = words.length;
  while (start < end && (keep(words[start]) || /^@\S/.test(words[start]))) start++;
  while (end > start && keep(words[end - 1])) end--;
  return [words.slice(0, start).join(''), words.slice(start, end).join(''), words.slice(end).join('')];
}

function translateDraft() {
  if (!bar || composing || !chrome.runtime?.id) return;
  // The address can change to a channel with other rules before the next check.
  if (path !== (globalThis.location?.pathname || '')) {
    watchChat();
    if (!bar) return;
  }
  if (document.hidden) return pauseDraft();
  const target = composeTarget();
  const [names, text, emotes] = splitDraft(draft);
  const source = draftLanguage(text, baseLanguage(settings.targetLanguage));
  if (source === null || source === baseLanguage(target) || text.length > CHAT_LIMIT) return show('hidden');
  if (!target) return show('problem', { note: t('Choose a language to translate what you type.') });
  const id = draftRequest = ++sequence;
  if (preview.hidden) show('waiting', { note: t('Translating…') });
  chrome.runtime.sendMessage({ type: 'translate_draft', id, text, source: source === 'hbs' ? 'hr' : source, target, ...(!isTarget(settings.composeLanguage) && { guessed: true }), channel, game: getGame() }, (response) => {
    const failed = chrome.runtime.lastError;
    if (id !== draftRequest || !bar) return;
    draftRequest = undefined;
    if (failed || !response) return show('problem', { note: t('Extension error. Refresh this tab.') });
    if (response.skipped || (response.success && !response.translation)) return show('hidden');
    if (!response.success) {
      const time = response.retryAt && new Date(response.retryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return show('problem', { note: t('Not translated · $1', response.error) + (time ? ' · ' + t('Retry at $1', time) : '') });
    }
    const result = names + response.translation + emotes;
    const over = result.length > CHAT_LIMIT ? ' · ' + t('too long for chat ($1 of $2)', result.length, CHAT_LIMIT) : '';
    show('ready', { text: result, note: t('or click to use it') + over, engine: response.engine });
  });
}

// 7TV and similar extensions complete a half-written emote with Tab. Let them see the key
// first, and only use the translation if the draft is still the same.
async function acceptWithTab() {
  const before = draft, text = offered;
  writing = true;
  await after(60);
  writing = false;
  if (bar && offered === text && readBox(chatBox).trim() === before) place();
}

async function place() {
  const text = offered;
  original = draft;
  placed = draft = text;
  show('placed', { note: t('In the chat box. Press Enter to send it.') });
  placing = true;
  const written = await writeBox(chatBox, text).finally(() => { placing = false; });
  if (!bar) return;
  const now = readBox(chatBox).trim();
  if (written && compact(now) !== compact(text)) return draftChanged();
  // Treat what is in the box as seen, so it isn't translated again.
  placed = draft = now;
  // Twitch may change its editor one day. Say so instead of pretending it worked.
  if (!written) show('problem', { text, undoable: written === null, note: written === null ? t('Check the chat box before you send. This is the whole translation.') :
    t('Couldn’t change the chat box. Copy this text instead.') });
}

function undo() {
  const text = original;
  if (!text) return;
  // Treat the restored draft as already seen, so it isn't translated again at once.
  placed = draft = text;
  original = '';
  show('hidden');
  placing = true;
  writeBox(chatBox, text).finally(() => {
    placing = false;
    draftChanged();
  });
}

document.addEventListener('keydown', (event) => {
  if (!bar || event.isComposing || !chatBox.contains(event.target)) return;
  if (writing) {
    event.preventDefault();
    event.stopImmediatePropagation();
  } else if (event.key === 'Tab' && offered && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
    // Tab completes emotes and names in Twitch, 7TV and similar extensions.
    if (/(?:^|\s)[:@]\S*$/.test(readBox(chatBox))) return;
    // Without this, Tab would also move to the next button.
    event.preventDefault();
    acceptWithTab();
  } else if (event.key === 'Escape' && !preview.hidden) {
    event.preventDefault();
    event.stopImmediatePropagation();
    clearTimeout(draftTimer);
    dropDraft();
    dismissed = draft;
    show('hidden');
  }
}, true);
