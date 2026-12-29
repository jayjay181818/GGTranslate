// Shared language and channel rules. No network calls or downloaded code.
const CONTENT_DEFAULTS = {
  enabled: true, color: '#ff69b4', ignoredUsers: '', channelMode: 'exclude', channels: '',
  detectLatin: true, targetLanguage: 'en', skippedLanguages: '', showEngine: false,
  slangEnabled: false, slangDictionary: '草 = lol\nㅋㅋㅋ = hahaha\n8888 = applause', slangTarget: 'en',
  layout: 'beside', showOriginal: true, languageBadge: false,
  // An empty language follows the channel.
  composeEnabled: false, composeLanguage: ''
};
// These change how a finished translation looks, so chat is never sent again.
const DISPLAY_FIELDS = ['color', 'showEngine', 'layout', 'showOriginal', 'languageBadge'];
const COMPOSE_FIELDS = ['composeEnabled', 'composeLanguage'];

const LANGUAGES = {
  sq: 'Albanian', ar: 'Arabic', az: 'Azerbaijani', eu: 'Basque', be: 'Belarusian',
  bs: 'Bosnian', bg: 'Bulgarian', ca: 'Catalan', zh: 'Chinese', hr: 'Croatian',
  cs: 'Czech', da: 'Danish', nl: 'Dutch', en: 'English', et: 'Estonian', fi: 'Finnish',
  fr: 'French', gl: 'Galician', de: 'German', el: 'Greek', he: 'Hebrew', hi: 'Hindi',
  hu: 'Hungarian', is: 'Icelandic', id: 'Indonesian', it: 'Italian', ja: 'Japanese',
  ko: 'Korean', lv: 'Latvian', lt: 'Lithuanian', no: 'Norwegian Bokmål', nn: 'Norwegian Nynorsk',
  pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', sr: 'Serbian', sk: 'Slovak',
  sl: 'Slovenian', es: 'Spanish', sv: 'Swedish', th: 'Thai', tr: 'Turkish',
  uk: 'Ukrainian', vi: 'Vietnamese'
};

// Chromium ships limited locale data. For these languages DisplayNames can
// silently return the browser's UI language instead of the native name.
const NATIVE_NAMES = { be: 'беларуская', eu: 'euskara', gl: 'galego', is: 'íslenska', nn: 'norsk nynorsk', sq: 'shqip' };
function nativeName(code) {
  const locale = code === 'no' ? 'nb' : code;
  return NATIVE_NAMES[locale] || new Intl.DisplayNames([locale], { type: 'language' }).of(locale);
}

const searchKey = (text) => text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Manual tests are restricted to fixed, non-personal text.
const SAMPLES = {
  sq: 'Përshëndetje të gjithëve', ar: 'مرحبا بالعالم', az: 'Salam dünya', eu: 'Kaixo mundua',
  be: 'Прывітанне ўсім', bs: 'Pozdrav svima', bg: 'Здравей, свят', ca: 'Hola a tothom',
  zh: '你好世界', hr: 'Bok svima', cs: 'Ahoj světe', da: 'Hej verden',
  nl: 'Hallo wereld', en: 'Hello everyone', et: 'Tere maailm', fi: 'Hei maailma', fr: 'Bonjour tout le monde',
  gl: 'Ola a todos', de: 'Hallo Welt', el: 'Γεια σου κόσμε', he: 'שלום עולם', hi: 'नमस्ते दुनिया',
  hu: 'Helló világ', is: 'Halló heimur',
  id: 'Halo dunia', it: 'Ciao a tutti', ja: 'こんにちは', ko: '안녕하세요', lv: 'Sveika pasaule',
  lt: 'Labas pasauli', no: 'Hei verden', nn: 'Hei verda', pl: 'Witaj świecie', pt: 'Olá mundo', ro: 'Salut lume',
  ru: 'Всем привет', sr: 'Здраво свима', sk: 'Ahoj svet', sl: 'Pozdravljen svet', es: 'Hola a todos', sv: 'Hej världen',
  th: 'สวัสดีชาวโลก', tr: 'Merhaba dünya', uk: 'Привіт світе', vi: 'Xin chào thế giới'
};

function baseLanguage(code) {
  const language = String(code || '').toLowerCase().split(/[-_]/)[0];
  return ({ nb: 'no', iw: 'he', in: 'id' })[language] || language;
}

const HBS_LANGUAGES = ['bs', 'hr', 'sr'];

function parseNames(value) {
  return new Set(String(value || '').split(/[,\r\n]+/).map((s) => s.trim().replace(/^[@#]/, '').toLowerCase()).filter(Boolean));
}

function allowedChannel(settings, channel) {
  const channels = parseNames(settings.channels);
  // A replay's owner link can be rendered after the chat. Wait for it when
  // a filter is in force, including when the user has excluded that owner.
  if (!channel && channels.size) return false;
  const listed = channels.has(channel);
  return settings.channelMode === 'include' ? listed : !listed;
}

function channelRule(settings, channel, enabled) {
  const channels = parseNames(settings.channels);
  if ((settings.channelMode === 'include') === enabled) channels.add(channel);
  else channels.delete(channel);
  return [...channels].join(', ');
}

function channelSource(hints, channel) {
  const source = hints?.[channel];
  return Object.hasOwn(LANGUAGES, source) ? source : '';
}

// Twitch gives each stream a tag with its language, written in that language and
// without spaces. People add more by hand, mostly in English, so those come second.
const tagKey = (name) => searchKey(name).replace(/\s+/g, '').replace(/^(?:bahasa|ภาษา)/, '');
let tagNames;
function tagLanguage(tags) {
  const codes = Object.keys(LANGUAGES);
  tagNames ??= [
    new Map([...codes.filter((code) => code !== 'en').map((code) => [tagKey(nativeName(code)), code]), ['norsk', 'no']]),
    new Map([...codes.map((code) => [tagKey(LANGUAGES[code]), code]), ['norwegian', 'no']])
  ];
  const keys = tags.map((tag) => tagKey(tag || ''));
  for (const names of tagNames) {
    const found = keys.find((key) => names.has(key));
    if (found) return names.get(found);
  }
  return '';
}

function skipLanguage(settings, source) {
  if (!source) return false;
  const skipped = parseNames(settings.skippedLanguages);
  const skip = (code) => code === settings.targetLanguage || skipped.has(code);
  // A shared phrase may be in any of the three languages the reader skips.
  return source === 'hbs' ? HBS_LANGUAGES.some(skip) : skip(source);
}

function dictionaryEntries(settings) {
  const entries = new Map();
  if (!settings.slangEnabled || settings.slangTarget !== settings.targetLanguage) return entries;
  for (const line of settings.slangDictionary.split(/\r?\n/)) {
    const split = line.indexOf('=');
    if (split < 1) continue;
    const key = line.slice(0, split).trim().toLowerCase();
    const value = line.slice(split + 1).trim();
    if (key && value) entries.set(key, value);
  }
  return entries;
}

// Add one correction to the saved dictionary, replacing any entry for that message.
function correctDictionary(settings, text, translation) {
  const key = text.trim(), value = translation.replace(/\s+/g, ' ').trim();
  if (!value) return { error: t('Write a translation first.') };
  if (key.includes('=')) return { error: t('A message containing = can’t be saved in the dictionary.') };
  let list = settings.slangDictionary;
  if (settings.slangTarget !== settings.targetLanguage) {
    // The examples are English. Start again in the reader's language, but never
    // mix languages in a dictionary that somebody has written or switched on.
    if (settings.slangEnabled || list !== CONTENT_DEFAULTS.slangDictionary) {
      return { error: t('Your chat dictionary is for $1. Change its language in settings first.', languageName(settings.slangTarget)) };
    }
    list = '';
  }
  const lines = list.split(/\r?\n/).filter((line) =>
    line.trim() && line.split('=')[0].trim().toLowerCase() !== key.toLowerCase());
  return { changes: { slangEnabled: true, slangTarget: settings.targetLanguage,
    slangDictionary: [...lines, `${key} = ${value}`].join('\n') } };
}

// The letters і, ы, э and ё also occur in Belarusian. A lone one is not
// enough to distinguish it from Ukrainian or Russian.
function cyrillicHint(line) {
  if (/ў|дзякуй|прывітанне|вельмі|гэт[аыую]|гульн|перамог|віншую|добры вечар|як справы/u.test(line) ||
      (line.includes('і') && /[ыэё]/u.test(line))) return 'be';
  if (/[їєґ]|дякую|привіт|добрий|дуже|як справи|вітаю/u.test(line)) return 'uk';
  if (/[ћђ]|хвала|свима|одлично|шта играш|честитам/u.test(line)) return 'sr';
  // Russian ъ precedes a vowel, while Bulgarian also uses it as a vowel.
  if (/ъ[бвгджзклмнпрстфхцчшщ]|благодаря|здравей|много добре|честита /u.test(line)) return 'bg';
  if (/ъ[еёюя]|привет|спасибо|хорошо|добрый|как дела|очень|пожалуйста|играешь|ещё|сегодня/u.test(line)) return 'ru';
  return '';
}

// Nynorsk and Bokmål often get the same browser code. Use distinctive
// words or combinations. "byrjar" alone is also Icelandic, "ein" is German.
function norwegianHint(line, hintSource) {
  if (/\b(?:ikkje|korleis|kvifor|kven|dykk|nokon|utruleg|hei verda|alle saman|bra spelt|det var ein|når byrjar|i morgon kjem)\b/u.test(line) ||
      /^(?:kva |eg (?:likar|elskar|trur|veit|skal|vil|har|er|heiter) |dei (?:har|er|vann) )/u.test(line) ||
      /\bspele\b.*\bi morgon\b/u.test(line)) return 'nn';
  if (/^(tusen takk|takk for (streamen|i dag|hjelpa)|veldig bra)[!?. ]*$/u.test(line)) return hintSource === 'nn' ? 'nn' : 'no';
  if (/^(hei (alle sammen|verden)|bra spilt|hvordan går det med deg)[!?. ]*$/u.test(line) || /\bjeg liker\b/u.test(line)) return 'no';
  return '';
}

// Short messages rarely give the browser detector enough evidence. Use distinctive
// scripts and a few unambiguous chat phrases before consulting its confidence.
function languageHint(text, hintSource = '') {
  if (/[\p{Script=Katakana}\p{Script=Hiragana}]/u.test(text) || /^(?:草+|最高|神回|大丈夫|最強|天才的)[！!？?]*$/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) {
    // Chinese and Japanese share ideographs. Let a detector or engine decide
    // short ambiguous strings instead of filtering them as definitely Chinese.
    if (/你好|谢谢|謝謝|加油|再见|再見|大家好|什么|这是/u.test(text)) return 'zh';
    if (/初見歓迎|配信開始|優勝確定|完全勝利/u.test(text)) return 'ja';
    return '';
  }
  if (/\p{Script=Thai}/u.test(text)) return 'th';
  if (/\p{Script=Hebrew}/u.test(text)) return 'he';
  if (/\p{Script=Greek}/u.test(text)) return 'el';
  const line = text.toLowerCase();
  if (/\p{Script=Cyrillic}/u.test(line)) return cyrillicHint(line);
  if (/[\u0600-\u06ff]/u.test(text) && !/[پچژگ]/u.test(text)) return 'ar';
  if (/[\u0900-\u097f]/u.test(text)) return 'hi';
  if (/^(?:p[eë]rsh[eë]ndetje|faleminderit|mir[eë](?:dita|mbr[eë]ma|m[eë]ngjes))(?=$|[^\p{L}])/u.test(line)) return 'sq';
  if (/\p{Script=Latin}ə|ə\p{Script=Latin}|çox sağ ol/u.test(line)) return 'az';
  if (hintSource === 'az' && /^salam(?: dostlar)?[!?. ]*$/u.test(line)) return 'az';
  if (/\b(?:merhaba|teşekkürler)\b/u.test(line)) return 'tr';
  if (/^(?:kaixo|eskerrik asko|egun on|arratsalde on|gabon denoi|zer moduz|oso ondo)(?=$|[^\p{L}])/u.test(line)) return 'eu';
  if (/þ\p{L}|góðan (?:dag|morgun)|gott kvöld|takk fyrir|hvenær/u.test(line)) return 'is';
  // Catalan and Galician phrases must take precedence over shared words
  // like "hola" and "que tal" in the Spanish rules below.
  if (/\b(?:gràcies|bon dia|bona nit|bona tarda|a tothom|ben jugat|quina)\b|com estàs|molt bé|demà|l·l/u.test(line)) return 'ca';
  if (/\b(?:grazas|boas noites|bos días|que tal estades|ben xogado|saúdos)\b/u.test(line)) return 'gl';
  if (/^olá(?=$|[^\p{L}])/u.test(line)) return 'pt';
  if (/^bok svima\b/u.test(line)) return 'hr';
  if (/\b(?:sledeć\p{L}*|dobro veče)\b/u.test(line)) return 'sr';
  // Some Latin-script greetings cannot distinguish these three. Use one
  // shared model without inventing a specific language for the text.
  if (/^(?:hvala (?:puno|(?:vam )?na pomoći)|pozdrav svima|vidimo se sutra|svaka čast|šta igraš|super si odigrao)(?=$|[^\p{L}])/u.test(line)) {
    return HBS_LANGUAGES.includes(hintSource) ? hintSource : 'hbs';
  }
  if (/\b(hola|gracias|buen[ao]s (dias|días|noches|tardes)|que tal|como estas|muy bien)\b/u.test(line) || /^sí$/u.test(line) || /^¿.*ñ/u.test(line)) return 'es';
  if (/\b(bonjour|bonsoir|merci|salut tout le monde|bonne nuit)\b/.test(line)) return 'fr';
  if (/\b(guten (tag|morgen|abend)|danke|vielen dank|gute nacht|hallo (welt|zusammen))\b/.test(line)) return 'de';
  if (/\b(obrigad[oa]|bom dia|boa noite|boa tarde|tudo bem)\b/.test(line)) return 'pt';
  if (/\b(buongiorno|buonasera|buonanotte|grazie|ciao a tutti)\b/.test(line)) return 'it';
  if (/\b(por el|que pasa|muchas gracias|vamos amigos)\b/.test(line)) return 'es';
  if (/^(trop fort|salut|merci beaucoup)\W*$/u.test(line)) return 'fr';
  if (/^(vamos|muy bueno)\W*$/u.test(line)) return 'es';
  if (/^muito bom\W*$/u.test(line)) return 'pt';
  // Short greetings are easily confused across the Scandinavian languages.
  // Keep shared words like "hej" and "tak" out of these whole-line matches.
  if (/^(hej (allihopa|allesammans|världen)|tack så mycket|tack för (streamen|idag)|(?:bra|snyggt) spelat|hur mår du)[!?. ]*$/u.test(line) || /^vad heter /u.test(line)) return 'sv';
  const norwegian = norwegianHint(line, hintSource);
  if (norwegian) return norwegian;
  if (/^(hej (alle sammen|verden)|mange tak|tusind tak|tak for (streamen|i dag)|godt spillet|hvordan går det med dig|(?:det var )?helt utroligt)[!?. ]*$/u.test(line)) return 'da';
  if (/^(salut (lume|tuturor)|mul[țţt]umesc( mult| pentru stream)?|bine jucat|foarte bine|ce faci|bun[ăa] (ziua|seara))[!?. ]*$/u.test(line)) return 'ro';
  if (/^(hello( everyone| friends)?|thanks( everyone)?|thank you|good (morning|evening|night|luck)|nice (play|shot)|hey everyone|no way|how are you|so good|have fun)[!?. ]*$/u.test(line)) return 'en';
  return '';
}

const FOREIGN_LETTER = /(?![A-Za-z])\p{L}/u;

// The browser detector calls ordinary English chat Welsh, Danish or Hausa. Look
// for common English words first. Words that other languages share count half.
const ENGLISH_WORDS = new Set((
  'the this that these those there they them their then than what when where which who whos why how with without ' +
  'would wont wouldnt was were wasnt isnt arent aint dont doesnt didnt cant couldnt shouldnt im ive ill its youre ' +
  'youve hes shes theyre thats whats lets gonna wanna gotta gimme kinda i you your yours he she we my mine our his ' +
  'her is are am be been being have has had having does could should must and but of to from by about into after ' +
  'before again off out up down just really very too only even still already never always ever now here back like ' +
  'love need know think see look watch play playing played games streamer streaming dude guys guy boys girl lmao ' +
  'omg wtf idk tbh ngl imo rn pls plz please thanks thank hello yes yeah yep nope not got getting going coming ' +
  'came make made makes take took say said says tell told give let keep feel win won winning lose losing killed ' +
  'dead good bad best better worst worse nice great clean crazy insane sick awesome amazing funny sad happy hard ' +
  'easy new old first last next time today tomorrow tonight day night music more most much many some any every ' +
  'everyone anyone someone nobody something anything nothing thing things people two way actually literally ' +
  'imagine skill issue high low health right top window').split(' '));
const SHARED_WORDS = new Set((
  'no a me on in at do did done can will one for or so over go gone come game song chat bro man boss die kill lost ' +
  'hate want hi hey lol stream clip old cool fr top all sub raid level mid fight gun').split(' '));

// A hint for one of these can't explain a line written only in Latin letters.
const OTHER_SCRIPTS = new Set(['ar', 'be', 'bg', 'zh', 'el', 'he', 'hi', 'ja', 'ko', 'ru', 'th', 'uk']);

function looksEnglish(text, share) {
  const words = text.toLowerCase().replace(/[’']/g, '').match(/\p{L}+/gu) || [];
  const strong = words.filter((word) => ENGLISH_WORDS.has(word)).length;
  const weak = words.filter((word) => SHARED_WORDS.has(word)).length;
  return strong > 0 && (strong + weak / 2) / words.length >= share;
}

// Helium exposes chrome.i18n even where Chrome's newer models aren't present.
// Only consult the richer API if the browser already has a detector available.
// During chat, never call create() for a model that would need a download.
let installedDetector;
async function detectLocally(sample) {
  if (globalThis.LanguageDetector) {
    installedDetector ??= LanguageDetector.availability()
      .then((state) => state === 'available' ? LanguageDetector.create() : null)
      .catch(() => null);
    const detector = await installedDetector;
    if (detector) {
      try {
        const [best] = await detector.detect(sample);
        if (best?.confidence >= 0.9 && best.detectedLanguage !== 'und') {
          return { isReliable: true, languages: [{ language: best.detectedLanguage, percentage: 100 }] };
        }
      } catch {
        detector.destroy();
        installedDetector = Promise.resolve(null);
      }
    }
  }
  return chrome.i18n.detectLanguage(sample);
}

// Strip non-message text before either the live burst cap or language detection.
// Faces borrow letters from many scripts, such as ¯\_(ツ)_/¯ and ༼ つ ◕_◕ ༽つ. Drop
// a bracketed group only if it has a drawing character and no ordinary word.
const FACE_GROUP = /[¯\\_/ヽノﾉづつง٩╯┻━┳ლ]*\s*([(（༼])([^()（）༼༽]{1,24})[)）༽]\s*[¯\\_/ノﾉづつง۶╯彡┻━┳︵ლ]*/gu;
const FACE_MARK = /[ಠಥຈ◕•°͜͡ʖω‿﹏╥ᴥ益｡´｀\x60≧≦^]/u;
function chatSample(text) {
  const sample = text.normalize('NFC').replace(/(?:https?:\/\/|www\.|@)\S+/giu, ' ')
    .replace(FACE_GROUP, (face, open, inside) =>
      inside.trim() === 'ツ' || (FACE_MARK.test(inside) && !/\p{L}{3}/u.test(inside.replace(/[ಠಥຈʖω益ᴥノ]/gu, ' '))) ? ' ' : face)
    .replace(/ʕ[^\sʔ]{1,8}ʔ|[ಠಥ눈][_.ʖ益]+[ಠಥ눈]/gu, ' ').trim();
  return !/\p{L}/u.test(sample) || /^![\w-]+(?:\s|$)/.test(sample) ? '' : sample;
}

// Only start detector work for rows that survive the live burst cap.
// Null means skip, an empty string leaves detection to the engine.
function planLanguage(text, settings, hintSource = '') {
  const sample = chatSample(text);
  if (!sample) return null;
  const foreign = FOREIGN_LETTER.test(sample);
  if (!foreign && settings.targetLanguage === 'en' && !settings.detectLatin) return null;
  const hint = languageHint(sample, hintSource);
  if (hint) return hint;
  const words = sample.match(/\p{L}+/gu) || [];
  // Accents also appear in English, as in Pokémon, but one English word in a
  // short line does not outweigh them.
  const latin = /^[\p{Script=Latin}\P{L}]+$/u.test(sample);
  if (latin && looksEnglish(sample, foreign ? 0.55 : 0.3)) return 'en';
  // One plain word is usually a name, an emote or slang.
  if (!foreign && (words.length < 2 || words.join('').length < 6)) return null;
  // An empty source leaves an uncertain line to the engine. Providers report the
  // language they find, so English that got this far is not shown.
  const fallback = latin && OTHER_SCRIPTS.has(hintSource) ? '' : hintSource;
  return (detect) => detectSample(sample, foreign, fallback, detect);
}

function resolveLanguage(plan, detect) {
  return typeof plan === 'function' ? plan(detect) : plan;
}

function detectSample(sample, foreign, fallback, detect) {
  if (!detect) return fallback;
  return detect(sample).then(({ isReliable, languages }) => {
    const best = languages?.[0];
    if (!best || best.language === 'und') return fallback;
    const code = baseLanguage(best.language);
    if (isReliable && best.percentage >= 75) return code;
    if (!foreign && code === 'en' && best.percentage >= 90) return 'en';
    // An explicit channel hint can break a tie within the same language family.
    if ((code === 'no' && fallback === 'nn') || (code === 'tr' && fallback === 'az') ||
        (['bs', 'hr', 'sr', 'sl', 'mk'].includes(code) && HBS_LANGUAGES.includes(fallback))) return fallback;
    // CLD marks almost all chat as unreliable. Its best guess is still useful
    // for choosing between languages that share a script.
    if (best.percentage >= 90 &&
        (/\p{Script=Cyrillic}/u.test(sample) && ['be', 'bg', 'ru', 'sr', 'uk'].includes(code) ||
         /\p{Script=Latin}/u.test(sample) && code !== 'en' && !OTHER_SCRIPTS.has(code) && Object.hasOwn(LANGUAGES, code))) return code;
    return fallback;
  }).catch(() => fallback);
}

// What someone types is usually in the language they read. Null means there is
// nothing to translate, such as a command, a link or a line of emotes.
function draftLanguage(text, own) {
  const sample = text.trim().startsWith('/') ? '' : chatSample(text);
  if (!sample) return null;
  const hint = languageHint(sample, own);
  if (hint) return hint;
  return /^[\p{Script=Latin}\P{L}]+$/u.test(sample) && looksEnglish(sample, 0.3) ? 'en' : own;
}
