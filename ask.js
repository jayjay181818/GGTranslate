// While the mouse is over a message that wasn't translated, a small button appears at its end.
// Clicking it translates that one message, whatever the language filters said about it. The
// button belongs to the page body, so nothing in chat moves and Twitch's rows stay as they are.
// With the keyboard it appears for the row that has the focus, and Tab gets to it after that row.
const ASK_SHOW_MS = 120, ASK_HIDE_MS = 300, ASK_NOTE_MS = 4000;
// Twitch and 7TV put their own buttons at the right end of a row.
const ASK_MARGIN = 34;
let askBox, askRow, askTimer;
// '' offers a translation, 'busy' waits for it, and 'note' says why there is none.
let askState = '';
// Where the offer was made, and for which text. The keyboard keeps it on its row when chat moves.
let askSpot = {}, askKeys = false;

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
  askKeys = false;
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
  askBox.addEventListener('keydown', leaveAsk);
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

function endOfRow() {
  const range = document.createRange();
  if (askRow.isConnected) range.selectNodeContents(lineBody(askRow));
  return [...range.getClientRects()].filter(({ width, height }) => width && height).at(-1);
}

// After the last word or emote, or just below it when that line is full.
function placeAsk() {
  const end = endOfRow();
  if (!end || end.bottom < 0 || end.top > innerHeight) return hideAsk();
  const { width, height } = askBox.getBoundingClientRect();
  const edge = Math.min(chatContainer.getBoundingClientRect().right, innerWidth);
  const beside = end.right + 6 + width <= edge - ASK_MARGIN;
  const below = end.bottom + height + 2 <= innerHeight ? end.bottom : end.top - height;
  askBox.style.left = Math.max(4, beside ? end.right + 6 : edge - width - 8) + 'px';
  askBox.style.top = Math.max(4, beside ? end.top + (end.height - height) / 2 : below) + 'px';
}

function showAsk(node, keys = false) {
  const text = node && askText(node);
  if (!text) return hideAsk();
  if (!askBox) makeAsk();
  askRow = node;
  askKeys = keys;
  // Adding it again would take the focus away from it.
  if (!askBox.isConnected) document.body.append(askBox);
  setAsk('');
  if (askRow) askSpot = { text, end: endOfRow() };
}

// Chat may have moved. Then an offer disappears, so a click can't reach another message. An answer
// follows its own, and so does an offer for the keyboard, which can't miss.
function moveAsk() {
  if (!askRow) return;
  if (askState) return placeAsk();
  if (askText(askRow) !== askSpot.text) return hideAsk();
  if (askKeys) return placeAsk();
  const end = endOfRow();
  if (!end || end.right !== askSpot.end.right || end.top !== askSpot.end.top) hideAsk();
}

// Everything in a row that Tab stops at, in order.
function tabStops(row) {
  return [row, ...row.querySelectorAll('a[href], button, [tabindex]')].filter((node) =>
    node.tabIndex >= 0 && !node.disabled && node.checkVisibility({ visibilityProperty: true }));
}

// From the button, Tab goes on from the row it belongs to, and Shift+Tab goes back into that row.
function leaveAsk(event) {
  if (event.key !== 'Tab' || !askRow) return;
  const stop = tabStops(askRow).at(-1);
  if (!stop) return;
  if (event.shiftKey) event.preventDefault();
  // Without preventDefault, the browser moves on from here.
  stop.focus({ preventScroll: true });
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
  const focused = askBox.contains(document.activeElement);
  setAsk('busy', t('Translating…'));
  // The button goes away with the answer, and the place in chat must not go with it.
  if (focused) tabStops(node)[0]?.focus({ preventScroll: true });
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
  // Chat that scrolls under a resting mouse must not take the button from the keyboard.
  if (askKeys && [askRow, askBox].some((node) => node.contains(document.activeElement))) return;
  const line = chatContainer?.contains(target) && target.closest(adapter.line);
  const node = line ? canonical(line) : askBox?.contains(target) ? askRow : undefined;
  clearTimeout(askTimer);
  if (node !== askRow) askTimer = setTimeout(() => showAsk(node), node ? ASK_SHOW_MS : ASK_HIDE_MS);
}, { passive: true });
document.addEventListener('focusin', ({ target }) => {
  if (askState || askBox?.contains(target)) return;
  // A click on a name moves the focus too, but then the mouse is there already.
  const line = settings.askButton && chatContainer?.contains(target) && target.matches(':focus-visible') && target.closest(adapter.line);
  if (line) showAsk(canonical(line), true);
  else if (askKeys) hideAsk();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || !askKeys || askState || !askRow) return;
  if (document.activeElement !== tabStops(askRow).at(-1)) return;
  event.preventDefault();
  event.stopPropagation();
  askBox.querySelector('button').focus({ preventScroll: true });
}, true);
document.addEventListener('scroll', moveAsk, { capture: true, passive: true });
