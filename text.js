// Everything people read is written in English where it's used. t() looks it up in _locales in the
// browser's language, by a key made from the English words. Without a translation it stays English.
function browserText(key, values) {
  // Chrome refuses once an update has replaced this script in an open tab.
  try { return globalThis.chrome?.i18n?.getMessage(key, values) || ''; } catch { return ''; }
}
const UI_LANGUAGE = browserText('language') || 'en';
// Chrome ignores capitals in a key, but "Off" on its own and "off" inside a sentence can need different words.
const textKey = (english) => (/^[a-z]/.test(english) ? 'lower_' : '') +
  english.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 70);

// $1, $2 and so on stand for the values, so each language can put them in its own order.
function t(english, ...values) {
  const text = UI_LANGUAGE !== 'en' && /[a-z]/i.test(english) && browserText(textKey(english), values.map(String));
  return text || english.replace(/\$([1-9])/g, (_, index) => values[index - 1] ?? '');
}

// Language names as this browser's user knows them. Prompts for AI models keep the English ones.
const uiNames = UI_LANGUAGE !== 'en' && new Intl.DisplayNames([UI_LANGUAGE], { type: 'language' });
function languageName(code) {
  if (code === 'zh-Hant') return t('Chinese (Traditional)');
  if (!uiNames || !Object.hasOwn(LANGUAGES, code)) return LANGUAGES[code];
  const name = uiNames.of(code === 'no' ? 'nb' : code);
  return name.charAt(0).toLocaleUpperCase(UI_LANGUAGE) + name.slice(1);
}
// Chinese needs saying which one only where someone can choose between the two.
const targetName = (code) => code === 'zh' ? t('Chinese (Simplified)') : languageName(code);
const namedLanguages = (languages, name) => Object.keys(languages).map((code) => [code, name(code)])
  .sort((a, b) => a[1].localeCompare(b[1], UI_LANGUAGE));
const languageChoices = () => namedLanguages(LANGUAGES, languageName);
const targetChoices = () => namedLanguages(TARGETS, targetName);

// A sentence with links or bold parts in it is one piece of text, marked data-text. Its parts are
// numbered, as in "Read the <1>privacy policy</1>.", because their order can change too.
const partsPattern = /<(\d)>(.*?)<\/\1>/g;
function translateSentence(node) {
  const parts = [...node.children];
  const english = [...node.childNodes].map((child) => child.nodeType === Node.TEXT_NODE ? child.data :
    `<${parts.indexOf(child) + 1}>${child.textContent}</${parts.indexOf(child) + 1}>`).join('').trim().replace(/\s+/g, ' ');
  const text = t(english);
  if (text === english) return;
  const pieces = [];
  let end = 0;
  for (const { 0: whole, 1: number, 2: words, index } of text.matchAll(partsPattern)) {
    const part = parts[number - 1];
    if (words) part.textContent = words;
    pieces.push(text.slice(end, index), part);
    end = index + whole.length;
  }
  node.replaceChildren(...pieces, text.slice(end));
}

// Text that a script fills in is translated there instead.
function translatePage() {
  document.documentElement.lang = UI_LANGUAGE;
  if (UI_LANGUAGE === 'en') return;
  for (const node of document.querySelectorAll('[data-text]')) translateSentence(node);
  const words = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const node = words.currentNode;
    const english = node.data.trim().replace(/\s+/g, ' ');
    if (english && !node.parentElement.closest('[data-text], script')) node.data = node.data.replace(node.data.trim(), () => t(english));
  }
  for (const name of ['aria-label', 'title', 'placeholder']) {
    for (const node of document.querySelectorAll(`[${name}]`)) node.setAttribute(name, t(node.getAttribute(name)));
  }
}
