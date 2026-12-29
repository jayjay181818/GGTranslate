// "Translate what I type" shows a translation of the unsent draft above the chat box.
// It is off until someone turns it on. Nothing here can send a message: Tab, or a
// click, only replaces the text in the box, and the viewer presses Enter themselves.
const CHAT_BOX = '[data-a-target="chat-input"]';
// Only this stream's own tags. Other links on the page belong to other streams.
const STREAM_TAGS = ':is(#live-channel-stream-information, .channel-info-content) a[href*="/directory/all/tags/"]';
const CHAT_LIMIT = 500;
const TYPING_PAUSE = 700;
let chatBox, boxObserver;
let bar, preview, previewText, previewNote, languageButton, undoButton;
let draftTimer, draftRequest;
// The draft last read, its translation while one is offered, and the text put in the box.
let draft = '', offered = '', placed = '', original = '';

// Languages of recent messages, for channels that don't say what they speak.
const heard = [];
function noteLanguage(source) {
  if (!Object.hasOwn(LANGUAGES, source || '')) return;
  heard.push(source);
  if (heard.length > 40) heard.shift();
}

function channelLanguage() {
  const tags = [...document.querySelectorAll(STREAM_TAGS)].map((tag) => tag.getAttribute('data-a-target') || tag.textContent);
  const known = channelSource(sourceHints, channel) || tagLanguage(tags);
  if (known) return known;
  const counts = new Map();
  for (const source of heard) counts.set(source, (counts.get(source) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

const composeTarget = () => Object.hasOwn(LANGUAGES, settings.composeLanguage) ? settings.composeLanguage : channelLanguage();

// Twitch's box is a Slate editor. Emotes in it are pictures named after their code.
function readBox(box) {
  if ('value' in box) return box.value;
  const parts = [...box.querySelectorAll('[data-slate-string], img[alt]')].map((node) => node.tagName === 'IMG' ? node.alt : node.textContent);
  return parts.join('').replace(/\uFEFF/g, '');
}

const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Replace the text the way a paste does, so Twitch keeps its own copy in step.
// Changing the page directly would leave Twitch sending the old text.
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
    // The editor follows the selection with a short delay. Until then a key would
    // replace everything, and Enter would send the old text.
    writing = true;
    getSelection().selectAllChildren(box);
    await after(130);
    writing = false;
    if (!box.isConnected) return false;
    box.dispatchEvent(event());
    await after(60);
    // Any change means it worked. The viewer may already have typed more, or sent it.
    if (readBox(box) !== before) return true;
  }
  return false;
}

function removeCompose() {
  clearTimeout(draftTimer);
  boxObserver?.disconnect();
  chatBox?.removeEventListener('input', draftChanged);
  if (languageList?.anchor === languageButton) closeLanguages(false);
  bar?.remove();
  dropDraft();
  bar = chatBox = boxObserver = undefined;
  draft = offered = placed = original = '';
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
  previewText = make('button', 'gg-draft');
  previewText.addEventListener('click', () => offered && place());
  previewNote = make('span', 'gg-note');
  previewNote.setAttribute('role', 'status');
  undoButton = make('button', 'gg-undo', t('Undo'));
  undoButton.addEventListener('click', undo);
  const foot = make('div', 'gg-foot');
  foot.append(previewNote, undoButton);
  preview.append(previewText, foot);

  const line = make('div', 'gg-line');
  languageButton = make('button', 'gg-to');
  languageButton.setAttribute('aria-haspopup', 'dialog');
  languageButton.setAttribute('aria-expanded', 'false');
  languageButton.addEventListener('click', () => openLanguages({
    anchor: languageButton, label: t('Translate what I type into'), value: settings.composeLanguage,
    choices: [{ code: '', name: t('Channel’s language'), note: languageName(channelLanguage()) || t('Not known yet') },
      ...languageChoices().map(([code, name]) => ({ code, name }))],
    pick: (code) => chrome.runtime?.id && chrome.storage.sync.set({ composeLanguage: code })
  }));
  line.append(languageButton);
  bar.append(preview, line);
  // Keep clicks and keys on these buttons away from Twitch's own shortcuts.
  for (const type of ['keydown', 'keypress', 'keyup', 'click', 'mousedown']) bar.addEventListener(type, (event) => event.stopPropagation());
  // A click here must not take the caret out of the chat box.
  bar.addEventListener('mousedown', (event) => event.preventDefault());

  const home = box.closest('.chat-input');
  if (home) home.prepend(bar);
  else (box.closest('form') || box).before(bar);
  boxObserver = new MutationObserver(() => draftChanged());
  boxObserver.observe(box, { childList: true, subtree: true, characterData: true });
  box.addEventListener('input', draftChanged);
}

let targetShown;
function showTarget() {
  const target = composeTarget();
  if (targetShown === target && languageButton.firstChild) return;
  const changed = targetShown !== target;
  targetShown = target;
  const name = languageName(target);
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

function show(state, { text = '', note = '', engine } = {}) {
  offered = state === 'ready' ? text : '';
  preview.hidden = state === 'hidden';
  preview.dataset.state = state;
  previewText.textContent = text;
  previewText.hidden = !text;
  previewText.disabled = state !== 'ready';
  previewText.title = state === 'ready' ? t('Put this in the chat box') : '';
  if (text && targetShown) previewText.lang = targetShown;
  previewNote.replaceChildren(note);
  if (state === 'ready') {
    const key = document.createElement('kbd');
    key.textContent = 'Tab';
    previewNote.replaceChildren(key, note);
  }
  undoButton.hidden = state !== 'placed';
  bar.querySelector('.gg-google')?.remove();
  if (engine === 'gtx' || engine === 'official') preview.lastChild.append(googleBadge());
}

function draftChanged(event, force = false) {
  if (!bar) return;
  const text = readBox(chatBox).trim();
  if (text === draft && !force) return;
  draft = text;
  clearTimeout(draftTimer);
  // Leave the text alone after putting it in the box, until it is changed.
  if (placed && text === placed) return;
  placed = original = '';
  dropDraft();
  if (!text) return show('hidden');
  // An older translation no longer matches, so Tab must not use it.
  if (offered) show('waiting', { text: offered });
  draftTimer = setTimeout(translateDraft, force ? 0 : TYPING_PAUSE);
}

function translateDraft() {
  if (!bar || !chrome.runtime?.id) return;
  const target = composeTarget();
  // A name at the start says who the message is for. It isn't part of it.
  const [names] = /^(?:@\S+\s+)*/.exec(draft);
  const text = draft.slice(names.length);
  const source = draftLanguage(text, settings.targetLanguage);
  if (source === null || source === target || text.length > CHAT_LIMIT) return show('hidden');
  if (!target) return show('problem', { note: t('Choose a language to translate what you type.') });
  const id = draftRequest = ++sequence;
  if (preview.hidden) show('waiting', { note: t('Translating…') });
  chrome.runtime.sendMessage({ type: 'translate_draft', id, text, source: source === 'hbs' ? 'hr' : source, target, channel, game: getGame() }, (response) => {
    const failed = chrome.runtime.lastError;
    if (id !== draftRequest || !bar) return;
    draftRequest = undefined;
    if (failed || !response) return show('problem', { note: t('Extension error. Refresh this tab.') });
    if (response.skipped || (response.success && !response.translation)) return show('hidden');
    if (!response.success) return show('problem', { note: t('Not translated · $1', response.error) });
    const result = names + response.translation;
    const over = result.length > CHAT_LIMIT ? ' · ' + t('too long for chat ($1 of $2)', result.length, CHAT_LIMIT) : '';
    show('ready', { text: result, note: t('to use it') + over, engine: response.engine });
  });
}

async function place() {
  const text = offered;
  original = draft;
  placed = draft = text;
  show('placed', { note: t('In the chat box. Press Enter to send it.') });
  // Twitch may change its editor one day. Say so instead of pretending it worked.
  if (await writeBox(chatBox, text) || !bar || placed !== text || readBox(chatBox).trim() !== original) return;
  placed = draft = original;
  show('problem', { text, note: t('Couldn’t change the chat box. Copy this text instead.') });
}

function undo() {
  const text = original;
  // Treat the restored draft as already seen, so it isn't translated again at once.
  placed = draft = text;
  original = '';
  writeBox(chatBox, text);
  show('hidden');
}

document.addEventListener('keydown', (event) => {
  if (!bar || event.isComposing || !chatBox.contains(event.target)) return;
  if (writing) {
    event.preventDefault();
    event.stopImmediatePropagation();
  } else if (event.key === 'Tab' && offered && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
    // Tab completes emotes and names in Twitch, 7TV and similar extensions.
    if (/(?:^|\s)[:@]\S*$/.test(readBox(chatBox))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    place();
  } else if (event.key === 'Escape' && !preview.hidden) {
    event.preventDefault();
    event.stopImmediatePropagation();
    clearTimeout(draftTimer);
    dropDraft();
    show('hidden');
  }
}, true);
