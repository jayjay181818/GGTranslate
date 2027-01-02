// Shared by the settings page and worker. The order also defines the choices in the UI.
const ENGINE_NAMES = {
  browser: t('On-device translator'), offline: t('Offline packs'), azure: 'Azure Translator', official: 'Google Cloud',
  local: t('Local LLM'), deepl: 'DeepL', gtx: t('Free Google')
};
const ENGINE_SLOTS = Object.keys(ENGINE_NAMES).map((_, index) => `priority${index + 1}`);
const DEVICE_ENGINES = new Set(['browser', 'offline', 'local']);
// Mozilla ships one model for these three languages. Keep the individual
// language codes for filters and hints until the offline engine is selected.
const offlinePackFor = (source) => HBS_LANGUAGES.includes(source) ? 'hbs' : source;
const isOnline = (engine) => !DEVICE_ENGINES.has(engine);
const SECRET_KEYS = { official: 'googleApiKey', azure: 'azureApiKey' };
const LOCAL_FIELDS = [...Object.values(SECRET_KEYS), 'legacyLocalFallback', 'offlineOnly', 'relayEnabled', 'busyEngine', 'offlinePacks',
  'onDeviceFirst', 'browserPairs', 'onlineAllowed'];
// Written for Twitch chat and measured with Hy-MT3 on real messages. The rules about
// added slang, laughter, game names and unknown words each fix a mistake seen there.
// {game} becomes a sentence about the stream's category, or nothing.
const DEFAULT_PROMPT = 'You are a professional translator for live Twitch chat. ' +
  'Translate each message into {target} accurately, in natural everyday wording. Keep names, and keep the tone. ' +
  'Never add slang, swearing, jokes or laughter that the message does not have. ' +
  '草, ww, ㅋㅋ and jajaja are laughter: write lol. ' +
  '配信 means live stream, 初見 means first time here, катка means match.{game} ' +
  'Copy emotes, random letters and unknown words unchanged. ' +
  'If a message is already in {target}, repeat it unchanged. Return only the {target} text, no explanations.';
// What the viewer types goes the other way. It should read like their own message.
const DRAFT_PROMPT = 'You are a professional translator for live Twitch chat. ' +
  'Translate the message a viewer is about to post into {target}, in the natural, casual wording a native {target} chatter would use. ' +
  'Keep the meaning, tone and length. Never add slang, swearing, jokes or laughter that the message does not have.{game} ' +
  'Copy names, @mentions, emotes and links unchanged. ' +
  'If the message is already in {target}, repeat it unchanged. Return only the {target} text, no explanations.';
// The default in 0.7.1.
const CASUAL_PROMPT = 'You translate live Twitch chat from gaming streams into {target}. ' +
  'Messages are short, casual and full of slang, and usually talk to or about the streamer playing the game. ' +
  'Write what a native {target} chatter would type. ' +
  'Translate laughter such as 草, ww, ㅋㅋ or jajaja as lol, and never add it to other messages. ' +
  '配信 means live stream, 初見 means first time here, катка means match. ' +
  'If a message is already in {target}, repeat it unchanged. Return only the {target} text, no explanations.';
// The default before 0.7.1, and its English-only form before 0.3.1.
const PLAIN_PROMPT = 'You are a professional translator. Translate the following text to {target}. Return only the translated text, no explanations.';
const LEGACY_PROMPT = PLAIN_PROMPT.replace('{target}', 'English');

// A busy chat backup only helps after an engine that messages can have to wait for: Free Google
// has to space its requests, and one on this device takes as long as the computer needs.
const canWait = (engine) => engine === 'gtx' || DEVICE_ENGINES.has(engine);
const backupFits = (order, backup) => order.slice(0, Math.max(0, order.indexOf(backup))).some(canWait);

function engineOrder(settings) {
  return [...new Set(ENGINE_SLOTS.map((slot) => settings[slot]))].filter((engine) => Object.hasOwn(ENGINE_NAMES, engine));
}

const AZURE_ORIGIN = 'https://api.cognitive.microsofttranslator.com';
const AZURE_PERMISSION = { origins: [AZURE_ORIGIN + '/*'] };

// Offline packs come from Mozilla's public model storage, which doesn't allow cross-origin
// reads. Settings asks for access before a download and gives it back afterwards. The tab holds
// a lock meanwhile, so access left over by a closed tab is given back here instead.
const PACK_PERMISSION = { origins: ['https://storage.googleapis.com/*'] };
const PACK_LOCK = 'pack-download';
async function releasePackAccess(options = { ifAvailable: true }) {
  if (!globalThis.navigator?.locks) return;
  await navigator.locks.request(PACK_LOCK, options, (lock) => lock && chrome.permissions.remove(PACK_PERMISSION)).catch(() => {});
}

// Synced between the user's browsers. The content script can read these, so no secrets here.
const DEFAULTS = {
  ...CONTENT_DEFAULTS,

  // Engine order. 'none' leaves a slot empty.
  priority1: 'gtx',
  priority2: 'official',
  priority3: 'none',
  priority4: 'none',
  priority5: 'none',
  priority6: 'none',
  priority7: 'none',

  // Free Google Translate (counted in requests). A limit of 0 turns the engine off.
  gtxHourlyLimit: 99,
  gtxDailyLimit: 1000,
  gtxRpm: 12, // 12 requests per minute = one every 5 seconds

  // Google Cloud (counted in characters). A limit of 0 turns the engine off.
  officialDailyLimit: 50000,
  officialMonthlyLimit: 495000, // Google's free 500,000 minus a 5,000 safety margin

  // Azure has a monthly budget. The DeepL relay has a cumulative local cap.
  azureRegion: '',
  azureDailyLimit: 100000,
  azureMonthlyLimit: 1990000,
  deeplTotalLimit: 100000,

  // Local LLM
  localUrl: 'http://localhost:1234/v1/chat/completions',
  localModel: 'local-model',
  localPrompt: DEFAULT_PROMPT,
  localPreset: 'chat'
};

const FREE_TIER_CHARS = 500000;
const ONE_HOUR_MS = 60 * 60 * 1000;

// An upgrade may have used the old third slot without ever saving the form.
// Keep that choice on this device only, until an explicit order is saved. The same
// goes for a new installation in a browser that has its own translator.
const ON_DEVICE_FIRST = { priority1: 'browser', priority2: 'gtx', priority3: 'official' };
function resolveSettings(saved, local = {}, offlineOnly = false) {
  // The privacy switch is device-only. A sync update must never lift it.
  const resolved = {
    ...DEFAULTS, ...(local.legacyLocalFallback && { priority3: 'local' }), ...(local.onDeviceFirst && ON_DEVICE_FIRST),
    ...saved, offlineOnly
  };
  // The form saves every field, so an unedited old default is not a custom prompt.
  if ([CASUAL_PROMPT, PLAIN_PROMPT, LEGACY_PROMPT].includes(resolved.localPrompt)) resolved.localPrompt = DEFAULT_PROMPT;
  return fromSync(resolved);
}

// Free Google and the daily Google Cloud limit reset at local midnight.
function dayKey(date = new Date()) {
  return date.toDateString();
}

// Google's billing month runs on Pacific Time. Months are numbered from 0, as in v0.1.0.
// Formatting a time zone is slow and limits are checked for every waiting line,
// so keep the answer for the current quarter of an hour.
let billingMonth = {};
function billingMonthKey(date = new Date()) {
  const quarter = Math.floor(date / 900000);
  if (billingMonth.quarter !== quarter) {
    const [month, year] = date
      .toLocaleString('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric' })
      .split('/');
    billingMonth = { quarter, key: `${Number(month) - 1}-${year}` };
  }
  return billingMonth.key;
}

// A backward clock change must not grant a second daily or monthly budget.
// Keep the most recent period until the calendar advances beyond it.
function monthIndex(key) {
  const [month, year] = String(key).split('-').map(Number);
  return year * 12 + month;
}

function currentUsage(stored, date = new Date()) {
  const usage = stored || {};
  const today = dayKey(date);
  const month = billingMonthKey(date);
  const gtxDay = Date.parse(usage.gtxDay) > Date.parse(today) ? usage.gtxDay : today;
  const officialDay = Date.parse(usage.officialDay) > Date.parse(today) ? usage.officialDay : today;
  const officialMonth = monthIndex(usage.officialMonth) > monthIndex(month) ? usage.officialMonth : month;
  const azureDay = Date.parse(usage.azureDay) > Date.parse(today) ? usage.azureDay : today;
  const azureMonth = Math.max(usage.azureMonth || 0, utcMonth(date));
  const now = date.getTime();
  // Keep counting future attempts without adding hours to the rate-limit wait.
  const recent = (times = []) => times.filter((t) => t > now - ONE_HOUR_MS).map((t) => Math.min(t, now));
  return {
    gtxTimestamps: recent(usage.gtxTimestamps),
    // The ones among them that translated what someone was typing.
    gtxDrafts: recent(usage.gtxDrafts),
    gtxDay,
    gtxDaily: usage.gtxDay === gtxDay ? usage.gtxDaily || 0 : 0,
    officialDay,
    officialDailyChars: usage.officialDay === officialDay ? usage.officialDailyChars || 0 : 0,
    officialMonth,
    officialMonthlyChars: usage.officialMonth === officialMonth ? usage.officialMonthlyChars || 0 : 0,
    azureDay,
    azureDailyChars: usage.azureDay === azureDay ? usage.azureDailyChars || 0 : 0,
    azureMonth,
    azureMonthlyChars: usage.azureMonth === azureMonth ? usage.azureMonthlyChars || 0 : 0,
    deeplTotalChars: usage.deeplTotalChars || 0
  };
}

function utcMonth(date = new Date()) {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

// The manifest grants access to a server on this computer. A server on one of
// your other computers needs permission for its own address. Public hosts are
// never accepted. 100.64.0.0/10 and ts.net are Tailscale addresses.
const PRIVATE_HOST = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)[\d.]+$|^[a-z0-9.-]+\.(?:ts\.net|local)$/;
function serverHost(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' || url.username || url.password) return '';
    const host = url.hostname;
    return host === 'localhost' || host === '127.0.0.1' || PRIVATE_HOST.test(host) ? host : '';
  } catch {
    return '';
  }
}
const isAllowedLocalUrl = (value) => serverHost(value) !== '';
const isNetworkServer = (value) => !['', 'localhost', '127.0.0.1'].includes(serverHost(value));
const serverOrigin = (value) => `http://${serverHost(value)}/*`;

// Local only means this computer, so it also blocks a server on another one.
const staysOnDevice = (engine, localUrl) => DEVICE_ENGINES.has(engine) && !(engine === 'local' && isNetworkServer(localUrl));

// People often paste the server's base address. Fill in the rest.
function completeLocalUrl(value) {
  const text = value.trim();
  if (!text) return '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text);
    if (!/^\/(?:v1\/?)?$/.test(url.pathname) || url.search || url.hash) return url.href;
    url.pathname = '/v1/chat/completions';
    return url.href;
  } catch {
    return text;
  }
}
