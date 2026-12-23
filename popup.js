// popup.js - Settings page (DEFAULTS and usage helpers come from shared.js)

const byId = (id) => document.getElementById(id);

// Form fields that map straight to a setting of the same name
const TEXT_FIELDS = ['color', 'ignoredUsers', 'priority1', 'priority2', 'priority3', 'localUrl', 'localModel', 'localPrompt'];
const NUMBER_FIELDS = {
  gtxHourlyLimit: { label: 'Hourly limit', min: 0 },
  gtxDailyLimit: { label: 'Daily limit (requests)', min: 0 },
  gtxRpm: { label: 'Max speed', min: 1, max: 120 },
  officialDailyLimit: { label: 'Daily character limit', min: 0 },
  officialMonthlyLimit: { label: 'Monthly character limit', min: 0 }
};

let statusTimer = null;

function showStatus(message, isError) {
  clearTimeout(statusTimer);
  const status = byId('status');
  status.textContent = message;
  status.style.color = isError ? '#ff5f56' : '#00f593';
  if (!isError) statusTimer = setTimeout(() => { status.textContent = ''; }, 1500);
}

async function restoreOptions() {
  try {
    // Never enable Save over a failed or unfinished key/usage migration.
    if (!await chrome.runtime.sendMessage({ type: 'settings_ready' })) throw new Error('Storage unavailable');
    const { googleApiKey = '', legacyLocalFallback } = await chrome.storage.local.get(['googleApiKey', 'legacyLocalFallback']);
    const settings = resolveSettings(await chrome.storage.sync.get(Object.keys(DEFAULTS)), legacyLocalFallback);
    if (settings.localUrl && !isAllowedLocalUrl(settings.localUrl)) {
      settings.localUrl = '';
      byId('local-url-warning').hidden = false;
    }
    byId('enabled').checked = settings.enabled;
    for (const id of [...TEXT_FIELDS, ...Object.keys(NUMBER_FIELDS)]) byId(id).value = settings[id];
    byId('apiKey').value = googleApiKey;
    updateCostWarning();
    await updateUsage();
    byId('save').disabled = false;
  } catch (error) {
    console.error('Could not load settings:', error);
    showStatus('Could not load settings. Close this window and try again.', true);
  }
}

// Reads the form. Throws an Error with a message for the user if something isn't valid.
function readForm() {
  const settings = { enabled: byId('enabled').checked };
  for (const id of TEXT_FIELDS) settings[id] = byId(id).value.trim();

  for (const [id, { label, min, max = Number.MAX_SAFE_INTEGER }] of Object.entries(NUMBER_FIELDS)) {
    const raw = byId(id).value.trim();
    const number = raw === '' ? DEFAULTS[id] : Number(raw);
    if (byId(id).validity.badInput || !Number.isInteger(number) || number < min || number > max) {
      throw new Error(`${label} must be a whole number${max < Number.MAX_SAFE_INTEGER ? ` from ${min} to ${max}` : `, ${min} or more`}.`);
    }
    settings[id] = number;
  }

  const apiKey = byId('apiKey').value.trim();
  if (apiKey && apiKey.length < 20) throw new Error('That API key looks too short.');
  if (settings.localUrl && !isAllowedLocalUrl(settings.localUrl)) {
    throw new Error('The local server address must start with http://localhost or http://127.0.0.1.');
  }
  return { settings, apiKey };
}

async function saveOptions() {
  let form;
  try {
    form = readForm();
  } catch (error) {
    showStatus(error.message, true);
    return;
  }

  byId('save').disabled = true;
  let preferencesSaved = false;
  try {
    await chrome.storage.sync.set(form.settings);
    preferencesSaved = true;
    await chrome.storage.local.set({ googleApiKey: form.apiKey, legacyLocalFallback: false });
  } catch (error) {
    console.error('Could not save settings:', error);
    if (preferencesSaved) {
      showStatus('Preferences saved, but local settings could not be saved. Check your API key and try again.', true);
      return;
    }
    const tooLong = /quota_?bytes/i.test(error.message);
    showStatus(tooLong ? 'Not saved: the ignored users list or system prompt is too long.' : 'Not saved. Wait a minute and try again.', true);
    return;
  } finally {
    byId('save').disabled = false;
  }

  byId('local-url-warning').hidden = true;
  for (const id of Object.keys(NUMBER_FIELDS)) byId(id).value = form.settings[id];
  updateCostWarning();
  showStatus('Settings saved.');
  updateUsage();
}

// --- Usage bars ---

async function updateUsage() {
  const settings = await chrome.storage.sync.get(DEFAULTS);
  const { usage: stored } = await chrome.storage.local.get('usage');
  const usage = currentUsage(stored);
  updateBar('gtx-hourly', usage.gtxTimestamps.length, settings.gtxHourlyLimit, '#2196F3');
  updateBar('gtx-daily', usage.gtxDaily, settings.gtxDailyLimit, '#2196F3');
  updateBar('official-daily', usage.officialDailyChars, settings.officialDailyLimit, '#9c27b0');
  updateBar('official-monthly', usage.officialMonthlyChars, settings.officialMonthlyLimit, '#4caf50');
}

function updateBar(name, used, limit, color) {
  const percentage = limit > 0 ? Math.min((used / limit) * 100, 100) : 0;
  const bar = byId(`${name}-bar`);
  bar.style.width = `${percentage}%`;
  bar.style.backgroundColor = percentage >= 100 ? '#f44336' : percentage > 80 ? '#ff9800' : color;
  byId(`${name}-text`).textContent = limit > 0
    ? `${used.toLocaleString()} / ${limit.toLocaleString()} (Remaining: ${Math.max(0, limit - used).toLocaleString()})`
    : 'Turned off';
}

function updateCostWarning() {
  byId('cost-warning').hidden = !(Number(byId('officialMonthlyLimit').value) > FREE_TIER_CHARS);
}

function closeSettings() {
  // The content script removes the iframe
  window.parent.postMessage({ type: 'close_translator_settings' }, '*');
}

byId('save').addEventListener('click', saveOptions);
byId('officialMonthlyLimit').addEventListener('input', updateCostWarning);
byId('closeBtn').addEventListener('click', closeSettings);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeSettings();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.usage) updateUsage();
});

restoreOptions();
