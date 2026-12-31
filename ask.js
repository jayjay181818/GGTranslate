// While the mouse is over a message that wasn't translated, a small button appears at its end.
// Clicking it translates that one message, whatever the language filters said about it. The
// button belongs to the page body, so nothing in chat moves and Twitch's rows stay as they are.
const ASK_SHOW_MS = 120, ASK_HIDE_MS = 300, ASK_NOTE_MS = 4000;
// Twitch and 7TV put their own buttons at the right end of a row.
const ASK_MARGIN = 34;
let askBox, askRow, askTimer;
// '' offers a translation, 'busy' waits for it, and 'note' says why there is none.
let askState = '';

// The text someone can ask for, or nothing.
function askText(node) {
  // An update leaves this script in the page, but it can't reach the extension any more.
  if (!settings.askButton || !chrome.runtime?.id || !active() || !node.isConnected || node.querySelector(OUTPUT) || isFromIgnoredUser(node)) return '';
  const text = messageText(node);
  return chatSample(text) && text;
}

function hideAsk() {
  if (askTimer) clearTimeout(askTimer);
  askBox?.remove();
  askRow = undefined;
  askState = '';
}

function makeAsk() {
  const make = (tag, attributes, parent) => {
    const node = document.createElementNS(tag === 'svg' || tag === 'path' ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    parent?.append(node);
    return node;
  };
  askBox = make('div', { class: 'ggtranslate-ask' });
  const label = t('Translate this message');
  const button = make('button', { type: 'button', title: label, 'aria-label': label }, askBox);
  make('path', { d: 'M3 5h12M9 3v2M6 8c2 4 4 6 7 8M13 5c-1 5-4 10-10 13m10 3 4-11 4 11m-6-4h4' }, make('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, button));
  make('span', { role: 'status' }, askBox);
  button.addEventListener('click', askNow);
  // Someone may be typing in the chat box. Keep the caret there, and clicks away from Twitch.
  askBox.addEventListener('mousedown', (event) => event.preventDefault());
  for (const type of ['click', 'mousedown', 'keydown', 'keyup']) askBox.addEventListener(type, (event) => event.stopPropagation());
}

function setAsk(state, note = '') {
  clearTimeout(askTimer);
  askState = state;
  askBox.dataset.state = state;
  askBox.lastChild.textContent = note;
  placeAsk();
  if (state === 'note') askTimer = setTimeout(hideAsk, ASK_NOTE_MS);
}

// After the last word or emote, or just below it when that line is full.
function placeAsk() {
  const range = document.createRange();
  if (askRow.isConnected) range.selectNodeContents(lineBody(askRow));
  const end = [...range.getClientRects()].filter(({ width, height }) => width && height).at(-1);
  if (!end || end.bottom < 0 || end.top > innerHeight) return hideAsk();
  const { width, height } = askBox.getBoundingClientRect();
  const edge = Math.min(chatContainer.getBoundingClientRect().right, innerWidth);
  const beside = end.right + 6 + width <= edge - ASK_MARGIN;
  const below = end.bottom + height + 2 <= innerHeight ? end.bottom : end.top - height;
  askBox.style.left = Math.max(4, beside ? end.right + 6 : edge - width - 8) + 'px';
  askBox.style.top = Math.max(4, beside ? end.top + (end.height - height) / 2 : below) + 'px';
}

function showAsk(node) {
  if (!node || !askText(node)) return hideAsk();
  if (!askBox) makeAsk();
  askRow = node;
  document.body.append(askBox);
  setAsk('');
}

// Chat moved. An offer disappears, so a click can't reach another message. An answer follows its own.
function moveAsk() {
  if (askRow) askState ? placeAsk() : hideAsk();
}

// The filters may have taken it for the reader's own language, so use the best other guess.
async function likelySource(text) {
  const own = baseLanguage(settings.targetLanguage);
  const hint = channelSource(sourceHints, channel);
  const sample = chatSample(text);
  const source = await resolveLanguage(planLanguage(text, { ...settings, detectLatin: true }, hint), chrome.i18n?.detectLanguage ? detectLocally : null);
  if (source && source !== own) return source;
  if (hint && hint !== own && (usesOwnLatin(hint) || !/^[\p{Script=Latin}\P{L}]+$/u.test(sample))) return hint;
  const { languages = [] } = await chrome.i18n.detectLanguage(sample).catch(() => ({}));
  return languages.map(({ language }) => baseLanguage(language)).find((code) => code !== own && Object.hasOwn(LANGUAGES, code)) || '';
}

function askNow() {
  if (askState === 'busy') return;
  if (!chrome.runtime?.id) return stop();
  const node = askRow, text = askText(node);
  if (!text) return hideAsk();
  // It may still be waiting for its turn. This request goes ahead of the others.
  cancelRow(node);
  seen.set(node, text);
  setAsk('busy', t('Translating…'));
  processMessageNode({ node, text, plan: () => likelySource(text), asked(response) {
    if (askRow !== node) return;
    if (!response || response.translation || ['cancelled', 'filtered'].includes(response.skipped)) return hideAsk();
    setAsk('note', response.success ? t('The translation is the same.') :
      t('Not translated · $1', response.error || t('took too long to answer')));
  } });
}

document.addEventListener('mouseover', ({ target, buttons }) => {
  // Not while someone drags over text to select it.
  if (askState || buttons || !settings.askButton) return;
  const line = chatContainer?.contains(target) && target.closest(adapter.line);
  const node = line ? canonical(line) : askBox?.contains(target) ? askRow : undefined;
  clearTimeout(askTimer);
  if (node !== askRow) askTimer = setTimeout(() => showAsk(node), node ? ASK_SHOW_MS : ASK_HIDE_MS);
}, { passive: true });
document.addEventListener('scroll', moveAsk, { capture: true, passive: true });
