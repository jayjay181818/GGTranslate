// Read the active channel through our content script without needing page URLs.
const get = (id) => document.getElementById(id);
let channel = '';
let tabId;

async function identify() {
  const tab = await chrome.tabs.sendMessage(tabId, { type: 'get_channel' }).catch(() => null);
  return /^[a-z0-9_]{1,25}$/.test(tab?.channel || '') ? tab.channel : '';
}

function feedback(text, failed = false) {
  get('feedback').className = failed ? 'warning' : '';
  get('feedback').textContent = text;
}

function display(settings, saved = false) {
  get('channel').checked = allowedChannel(settings, channel);
  get('source').value = channelSource(settings.sourceHints, channel);
  get('destination').textContent = 'Translate into ' + LANGUAGES[settings.targetLanguage];
  feedback(settings.enabled ? (saved ? 'Channel settings saved.' : 'Changes save automatically.') :
    'Translation is off globally. Turn it on in All settings.', !settings.enabled);
}

// Show this on every page. A limit can stop translation long after its chat
// notice has faded.
async function showRoute() {
  const status = await chrome.runtime.sendMessage({ type: 'route_status' }).catch(() => null);
  if (!status || status.state === 'off') return;
  const line = get('route');
  if (status.state === 'ready') {
    line.textContent = 'Ready · ' + status.message +
      (status.limit ? ` · ${status.left} of ${status.limit} requests left this hour` : '');
    if (status.prepare) line.append(Object.assign(document.createElement('small'), {
      textContent: 'To translate on this device, prepare a language in All settings.'
    }));
    return;
  }
  const time = status.retryAt && new Date(status.retryAt).toLocaleString([], {
    ...(new Date(status.retryAt).toDateString() !== new Date().toDateString() && { weekday: 'short' }),
    hour: '2-digit', minute: '2-digit'
  });
  line.className = 'warning';
  line.textContent = (time ? `Paused until ${time} · ` : 'Not translating · ') + status.message;
}

async function save(event) {
  const enabled = get('channel').checked;
  const hint = get('source').value;
  get('controls').disabled = true;
  try {
    if (await identify() !== channel) {
      get('controls').hidden = true;
      return feedback('The channel changed. Reopen GGTranslate.', true);
    }
    const state = await chrome.storage.sync.get({ ...CONTENT_DEFAULTS, sourceHints: {} });
    if (event.target.id === 'channel') {
      state.channels = channelRule(state, channel, enabled);
      await chrome.storage.sync.set({ channels: state.channels });
    } else {
      const hints = { ...state.sourceHints, [channel]: hint };
      if (!hint) delete hints[channel];
      await chrome.storage.sync.set({ sourceHints: hints });
      state.sourceHints = hints;
    }
    display(state, true);
  } catch {
    get('controls').hidden = true;
    feedback('Could not save this change. Reopen GGTranslate to retry.', true);
  } finally {
    get('controls').disabled = false;
  }
}

get('open').addEventListener('click', async () => {
  try {
    await chrome.storage.session.set({ currentChannel: channel });
    await chrome.runtime.openOptionsPage();
    window.close();
  } catch {
    feedback('Could not open settings. Try again.', true);
  }
});

async function load() {
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = current?.id;
  channel = tabId == null ? '' : await identify();
  if (!channel) {
    return feedback('Open a Twitch channel or replay for quick controls. Already on one? Refresh the tab to reconnect GGTranslate.');
  }
  const state = await chrome.storage.sync.get({ ...CONTENT_DEFAULTS, sourceHints: {} });
  for (const [code, name] of Object.entries(LANGUAGES)) get('source').add(new Option(name, code));
  get('login').textContent = 'Translate #' + channel;
  display(state);
  get('controls').addEventListener('change', save);
  get('controls').hidden = get('controls').disabled = false;
}

showRoute();
load().catch(() => feedback('Could not read channel settings. Try again.', true));
