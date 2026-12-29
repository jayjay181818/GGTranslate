// Map the form to storage without ever copying credentials into sync.
const byId = (id) => document.getElementById(id);
let savedBackup = '';
// Saved as soon as it is answered, not with the form. Undefined means not asked yet.
let onlineAllowed;
const NUMBER_FIELDS = {
  gtxHourlyLimit: t('Hourly requests'), gtxDailyLimit: t('Daily requests'), gtxRpm: t('Requests per minute'),
  officialDailyLimit: t('Google daily limit'), officialMonthlyLimit: t('Google monthly limit'),
  azureDailyLimit: t('Azure daily limit'), azureMonthlyLimit: t('Azure monthly limit'),
  deeplTotalLimit: t('DeepL total limit')
};

async function loadForm() {
  if (!await chrome.runtime.sendMessage({ type: 'settings_ready' })) throw new Error('Storage unavailable');
  const [local, sync] = await Promise.all([chrome.storage.local.get(LOCAL_FIELDS), chrome.storage.sync.get(Object.keys(DEFAULTS))]);
  const settings = resolveSettings(sync, local);
  if (!isAllowedLocalUrl(settings.localUrl) && settings.localUrl) {
    settings.localUrl = '';
    byId('local-url-warning').hidden = false;
  }
  for (const id of Object.keys(DEFAULTS)) {
    if (ENGINE_SLOTS.includes(id)) continue;
    if (typeof DEFAULTS[id] === 'boolean') byId(id).checked = settings[id];
    else byId(id).value = settings[id];
  }
  byId('apiKey').value = local.googleApiKey || '';
  byId('azureApiKey').value = local.azureApiKey || '';
  byId('relayEnabled').checked = local.relayEnabled === true;
  savedBackup = local.busyEngine || '';
  onlineAllowed = local.onlineAllowed;
  byId('offlineOnly').checked = local.offlineOnly !== undefined && local.offlineOnly !== false;
  return engineOrder(settings);
}

function readForm(order) {
  const settings = {};
  for (const id of Object.keys(DEFAULTS)) {
    if (ENGINE_SLOTS.includes(id)) continue;
    const field = byId(id);
    if (id in NUMBER_FIELDS) {
      const raw = field.value.trim();
      const n = raw === '' ? DEFAULTS[id] : Number(raw);
      const valid = Number.isSafeInteger(n) && (id === 'gtxRpm' ? n >= 1 && n <= 120 : n >= 0);
      if (!valid || field.validity.badInput) {
        throw new Error(id === 'gtxRpm' ? t('$1 must be a whole number from 1 to 120.', NUMBER_FIELDS[id]) :
          t('$1 must be a whole number of zero or more.', NUMBER_FIELDS[id]));
      }
      settings[id] = n;
    } else settings[id] = typeof DEFAULTS[id] === 'boolean' ? field.checked : field.value.trim();
  }
  settings.localUrl = completeLocalUrl(settings.localUrl);
  ENGINE_SLOTS.forEach((slot, i) => { settings[slot] = order[i] || 'none'; });
  const local = {
    offlineOnly: byId('offlineOnly').checked,
    busyEngine: order[0] === 'gtx' && order.indexOf(byId('busyEngine').value) > 0 ? byId('busyEngine').value : '',
    googleApiKey: byId('apiKey').value.trim(),
    azureApiKey: byId('azureApiKey').value.trim(),
    relayEnabled: byId('relayEnabled').checked,
    legacyLocalFallback: false
  };
  if (local.googleApiKey && local.googleApiKey.length < 20) throw new Error(t('That Google API key looks too short.'));
  if (local.azureApiKey && local.azureApiKey.length < 20) throw new Error(t('That Azure API key looks too short.'));
  if (!/^[a-z0-9-]{0,60}$/i.test(settings.azureRegion)) throw new Error(t('Use the Azure region identifier, such as uksouth.'));
  if (settings.localUrl && !isAllowedLocalUrl(settings.localUrl)) {
    throw new Error(t('Use an http:// address for a server on this computer (localhost) or your own network, such as 192.168.1.20 or a Tailscale address.'));
  }
  if (![...parseNames(settings.channels)].every((s) => /^[a-z0-9_]{1,25}$/.test(s))) {
    throw new Error(t('Use Twitch channel logins separated by commas or line breaks.'));
  }
  if (settings.slangEnabled && settings.slangDictionary.split(/\r?\n/).some((s) => s.trim() && !/^[^=]*[^=\s]\s*=\s*\S/.test(s))) {
    throw new Error(t('Each dictionary entry needs a phrase and a translation separated by =.'));
  }
  if (!Object.hasOwn(LANGUAGES, settings.targetLanguage)) throw new Error(t('Choose a language to translate into.'));
  return { settings, local };
}

async function storeForm({ settings, local }) {
  let guardSaved = false, syncSaved = false;
  try {
    // Set the guard before changing any routes. Lift it only after all other
    // preferences have been saved, even if a write on the way fails.
    if (local.offlineOnly) {
      await chrome.storage.local.set({ offlineOnly: true });
      guardSaved = true;
    }
    if (savedBackup && savedBackup !== local.busyEngine) {
      await chrome.storage.local.set({ busyEngine: '' });
      savedBackup = '';
    }
    await chrome.storage.sync.set(settings);
    syncSaved = true;
    await chrome.storage.local.set(local);
    savedBackup = local.busyEngine;
  } catch (error) {
    if (syncSaved) throw new Error(t('Preferences saved, but device settings failed. Check Local only and your API keys, then retry.'));
    const reason = /quota_?bytes/i.test(error.message) ? t('A list or prompt is too long.') : t('Could not write settings. Try again.');
    throw new Error((guardSaved ? t('Local only is on. Other changes were not saved.') : t('Not saved.')) + ' ' + reason);
  }
}
