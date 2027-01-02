// Map the form to storage without ever copying credentials into sync.
const byId = (id) => document.getElementById(id);
let order = [];
// Saved as soon as it is answered, not with the form. Undefined means not asked yet.
let onlineAllowed;
const NUMBER_FIELDS = {
  gtxHourlyLimit: t('Hourly requests'), gtxDailyLimit: t('Daily requests'), gtxRpm: t('Requests per minute'),
  officialDailyLimit: t('Google daily limit'), officialMonthlyLimit: t('Google monthly limit'),
  azureDailyLimit: t('Azure daily limit'), azureMonthlyLimit: t('Azure monthly limit'),
  deeplTotalLimit: t('DeepL total limit')
};
// Kept on this device only.
const DEVICE_DEFAULTS = { offlineOnly: false, busyEngine: '', googleApiKey: '', azureApiKey: '', relayEnabled: false };
// The dictionary is one field here, however many items it takes in storage.
const FORM_DEFAULTS = { ...Object.fromEntries(Object.entries(DEFAULTS).filter(([key]) =>
  !ENGINE_SLOTS.includes(key) && !DICTIONARY_PARTS.slice(1).includes(key) && !Object.values(SCRIPT_FIELDS).includes(key))), sourceHints: '{}', ...DEVICE_DEFAULTS };
// Fields that only make sense together, or lists where replacing one loses entries.
const TOGETHER = {
  [t('Engine order')]: ['order', 'busyEngine'],
  [t('Languages I read')]: ['skippedLanguages'],
  [t('Channel rules')]: ['channels', 'channelMode'],
  [t('Ignored chatters')]: ['ignoredUsers'],
  [t('Chat dictionary entries')]: ['slangEnabled', 'slangTarget', 'slangDictionary'],
  [t('Channel languages')]: ['sourceHints']
};
// Browser sync refuses an item that is too long, together with everything saved beside it.
const LONG_FIELDS = {
  channels: t('Channel logins'), ignoredUsers: t('Ignored chatters'), slangDictionary: t('Custom translations'), localPrompt: t('System prompt'),
  sourceHints: t('Channel languages'), localModel: t('Model identifier'), localUrl: t('Chat completions URL')
};
// The languages set for channels, always written the same way. People choose them in the toolbar menu.
const hintsText = (hints) => JSON.stringify(Object.fromEntries(Object.entries(hints || {})
  .filter(([channel, source]) => /^[a-z0-9_]{1,25}$/.test(channel) && typeof source === 'string' && Object.hasOwn(LANGUAGES, source)).sort()));

const isSwitch = (key) => typeof FORM_DEFAULTS[key] === 'boolean';
const fieldFor = (key) => byId(key === 'googleApiKey' ? 'apiKey' : key);
const fieldValue = (key) => isSwitch(key) ? fieldFor(key).checked : fieldFor(key).value.trim();

function showField(key, value) {
  if (isSwitch(key)) fieldFor(key).checked = value;
  else fieldFor(key).value = value;
}

// What storage held when this page last looked, and what its fields said then. Another tab, the
// toolbar or another computer can change settings while this page is open.
let saved = {};
let shown = {};
// The engines in use right now, also while a different order is being edited here.
let savedOrder = '';

async function readSaved() {
  const [local, sync] = await Promise.all([chrome.storage.local.get(LOCAL_FIELDS), chrome.storage.sync.get([...Object.keys(DEFAULTS), 'sourceHints'])]);
  const settings = resolveSettings(sync, local, local.offlineOnly !== undefined && local.offlineOnly !== false);
  const values = { order: engineOrder(settings).join() };
  for (const key of Object.keys(FORM_DEFAULTS)) {
    values[key] = Object.hasOwn(DEVICE_DEFAULTS, key) && key !== 'offlineOnly' ?
      (isSwitch(key) ? local[key] === true : local[key] || '') : settings[key];
  }
  values.slangDictionary = dictionaryText(settings);
  values.sourceHints = hintsText(sync.sourceHints);
  return { values, answer: local.onlineAllowed };
}

const usableBackup = () => backupFits(order, byId('busyEngine').value) ? byId('busyEngine').value : '';
function formValues() {
  return { ...Object.fromEntries(Object.keys(FORM_DEFAULTS).map((key) => [key, fieldValue(key)])), busyEngine: usableBackup(), order: order.join() };
}
const rememberShown = (keys = Object.keys(saved)) => {
  const now = formValues();
  for (const key of keys) shown[key] = now[key];
};
function editedFields() {
  const now = formValues();
  const edited = Object.keys(shown).filter((key) => now[key] !== shown[key]);
  // A stored backup that didn't fit the old order is shown as off. A new order must not wake it.
  if (edited.includes('order') && now.busyEngine !== saved.busyEngine && !edited.includes('busyEngine')) edited.push('busyEngine');
  return edited;
}

function showSaved(keys, values) {
  for (const key of keys) {
    saved[key] = values[key];
    if (key === 'order') order = values.order ? values.order.split(',') : [];
    else if (key !== 'localUrl') showField(key, values[key]);
    else {
      const allowed = !values.localUrl || isAllowedLocalUrl(values.localUrl);
      showField(key, allowed ? values.localUrl : '');
      byId('local-url-warning').hidden = allowed;
    }
  }
}

async function loadForm() {
  if (!await chrome.runtime.sendMessage({ type: 'settings_ready' })) throw new Error('Storage unavailable');
  const { values, answer } = await readSaved();
  onlineAllowed = answer;
  savedOrder = values.order;
  showSaved(Object.keys(values), values);
  rememberShown();
}

// Show what changed elsewhere, but keep what is being edited here. Returns what it changed.
async function refreshForm() {
  const { values, answer } = await readSaved();
  const edited = editedFields();
  const held = new Set([...edited, ...Object.values(TOGETHER).filter((keys) => keys.some((key) => edited.includes(key))).flat()]);
  const updated = Object.keys(values).filter((key) => values[key] !== saved[key] && !held.has(key));
  showSaved(updated, values);
  rememberShown(updated);
  if (values.order !== savedOrder) {
    savedOrder = values.order;
    updated.push('savedOrder');
  }
  if (answer !== onlineAllowed) {
    onlineAllowed = answer;
    updated.push('onlineAllowed');
  }
  return updated;
}

// Check the whole form, and return only what was changed on this page.
function readForm() {
  const form = formValues();
  for (const id of Object.keys(NUMBER_FIELDS)) {
    const n = form[id] === '' ? DEFAULTS[id] : Number(form[id]);
    const valid = Number.isSafeInteger(n) && (id === 'gtxRpm' ? n >= 1 && n <= 120 : n >= 0);
    if (!valid || byId(id).validity.badInput) {
      throw new Error(id === 'gtxRpm' ? t('$1 must be a whole number from 1 to 120.', NUMBER_FIELDS[id]) :
        t('$1 must be a whole number of zero or more.', NUMBER_FIELDS[id]));
    }
    form[id] = n;
  }
  form.localUrl = completeLocalUrl(form.localUrl);
  if (form.googleApiKey && form.googleApiKey.length < 20) throw new Error(t('That Google API key looks too short.'));
  if (form.azureApiKey && form.azureApiKey.length < 20) throw new Error(t('That Azure API key looks too short.'));
  if (!/^[a-z0-9-]{0,60}$/i.test(form.azureRegion)) throw new Error(t('Use the Azure region identifier, such as uksouth.'));
  if (form.localUrl && !isAllowedLocalUrl(form.localUrl)) {
    throw new Error(t('Use an http:// address for a server on this computer (localhost) or your own network, such as 192.168.1.20 or a Tailscale address.'));
  }
  if (![...parseNames(form.channels)].every((s) => /^[a-z0-9_]{1,25}$/.test(s))) {
    throw new Error(t('Use Twitch channel logins separated by commas or line breaks.'));
  }
  if (form.slangEnabled && form.slangDictionary.split(/\r?\n/).some((s) => s.trim() && !/^[^=]*[^=\s]\s*=\s*\S/.test(s))) {
    throw new Error(t('Each dictionary entry needs a phrase and a translation separated by =.'));
  }
  if (!isTarget(form.targetLanguage)) throw new Error(t('Choose a language to translate into.'));

  const edited = editedFields();
  const dictionary = edited.includes('slangDictionary') && splitDictionary(form.slangDictionary);
  for (const [key, name] of Object.entries(LONG_FIELDS)) {
    const value = key === 'sourceHints' ? JSON.parse(form[key]) : form[key];
    if (edited.includes(key) && (key === 'slangDictionary' ? !dictionary : syncBytes(key, value) > SYNC_ITEM_BYTES)) {
      throw new Error(t('$1 is too long to save. Shorten it and try again.', name));
    }
  }
  // An address from an old version that is no longer allowed was cleared for this form.
  if (saved.localUrl && !isAllowedLocalUrl(saved.localUrl) && !edited.includes('localUrl')) edited.push('localUrl');
  const settings = {}, local = {};
  for (const key of edited) {
    if (key === 'order') {
      ENGINE_SLOTS.forEach((slot, i) => { settings[slot] = order[i] || 'none'; });
      local.legacyLocalFallback = false;
    } else (Object.hasOwn(DEVICE_DEFAULTS, key) ? local : settings)[key] = form[key];
  }
  if (edited.includes('sourceHints')) settings.sourceHints = JSON.parse(form.sourceHints);
  return { settings: { ...settings, ...dictionary }, local, edited };
}

// A list edited here and changed elsewhere would lose one of the two versions.
async function checkElsewhere(edited) {
  const { values } = await readSaved();
  for (const [name, keys] of Object.entries(TOGETHER)) {
    if (keys.some((key) => edited.includes(key)) && keys.some((key) => values[key] !== saved[key])) {
      throw new Error(t('$1 changed elsewhere. Reopen settings to review the current list.', name));
    }
  }
}

async function storeForm({ settings, local, edited }) {
  let guardSaved = false, syncSaved = false;
  try {
    // Set the guard before changing any routes. Lift it only after all other
    // preferences have been saved, even if a write on the way fails.
    if (local.offlineOnly) {
      await chrome.storage.local.set({ offlineOnly: true });
      guardSaved = true;
    }
    if (saved.busyEngine && 'busyEngine' in local) {
      await chrome.storage.local.set({ busyEngine: '' });
      // If the next write fails, trying again must not take this for a change from elsewhere.
      saved.busyEngine = shown.busyEngine = '';
    }
    if (Object.keys(settings).length) {
      await chrome.storage.sync.set(toSync(settings));
      syncSaved = true;
    }
    if (Object.keys(local).length) await chrome.storage.local.set(local);
  } catch (error) {
    if (syncSaved) throw new Error(t('Preferences saved, but device settings failed. Check Local only and your API keys, then retry.'));
    const reason = /quota_?bytes/i.test(error.message) ? t('A list or prompt is too long.') : t('Could not write settings. Try again.');
    throw new Error((guardSaved ? t('Local only is on. Other changes were not saved.') : t('Not saved.')) + ' ' + reason);
  }
  const values = { ...settings, ...local, order: order.join() };
  if (edited.includes('order')) savedOrder = values.order;
  if (edited.includes('slangDictionary')) values.slangDictionary = dictionaryText(settings);
  if (edited.includes('sourceHints')) values.sourceHints = hintsText(settings.sourceHints);
  showSaved(edited, values);
  rememberShown(edited);
}

// Some servers take a key as part of their address.
function withoutQuery(value) {
  if (!isAllowedLocalUrl(value)) return '';
  const url = new URL(value);
  url.search = url.hash = '';
  return url.href;
}

// A copy of the saved settings for another browser. API keys and everything else that belongs to
// this device stay here.
const FILE_KEYS = Object.keys(FORM_DEFAULTS).filter((key) => !Object.hasOwn(DEVICE_DEFAULTS, key));
async function settingsFile(version) {
  const { values } = await readSaved();
  const settings = { engines: values.order.split(',').filter(Boolean), ...Object.fromEntries(FILE_KEYS.map((key) => [key, values[key]])),
    localUrl: withoutQuery(values.localUrl), sourceHints: JSON.parse(values.sourceHints) };
  return JSON.stringify({ app: 'GGTranslate', version, settings }, null, 2);
}

const FILE_CHECKS = {
  color: (value) => /^#[0-9a-f]{6}$/i.test(value),
  channelMode: (value) => ['exclude', 'include'].includes(value),
  layout: (value) => ['beside', 'below'].includes(value),
  localPreset: (value) => ['chat', 'translategemma'].includes(value),
  targetLanguage: isTarget, slangTarget: isTarget, composeLanguage: (value) => !value || isTarget(value),
  localUrl: (value) => !value || isAllowedLocalUrl(value),
  gtxRpm: (value) => value >= 1 && value <= 120
};

// What a file has to say about each setting. Whatever this version doesn't know or can't use is left out.
function readSettingsFile(text) {
  let file;
  try { file = JSON.parse(text); } catch {}
  const given = file?.settings;
  if (file?.app !== 'GGTranslate' || !given || typeof given !== 'object') throw new Error(t('That isn’t a GGTranslate settings file.'));
  const values = {};
  for (const key of FILE_KEYS) {
    const value = given[key];
    if (key === 'sourceHints' || !Object.hasOwn(given, key) || typeof value !== typeof FORM_DEFAULTS[key] || FILE_CHECKS[key]?.(value) === false) continue;
    if (typeof value === 'number' && !(Number.isSafeInteger(value) && value >= 0)) continue;
    values[key] = value;
  }
  if (values.skippedLanguages) values.skippedLanguages = [...parseNames(values.skippedLanguages)].filter((code) => Object.hasOwn(LANGUAGES, code)).join();
  if (Array.isArray(given.engines)) values.order = [...new Set(given.engines)].filter((engine) => typeof engine === 'string' && Object.hasOwn(ENGINE_NAMES, engine)).join();
  if (given.sourceHints && typeof given.sourceHints === 'object' && !Array.isArray(given.sourceHints)) values.sourceHints = hintsText(given.sourceHints);
  return values;
}

// Nothing is saved yet, so someone can look through it first.
function showFile(values) {
  for (const [key, value] of Object.entries(values)) {
    if (key === 'order') order = value ? value.split(',') : [];
    else showField(key, value);
  }
}
