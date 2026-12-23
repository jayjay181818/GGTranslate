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
  if (!channel) return feedback('Open a Twitch channel or replay for quick controls.');
  const state = await chrome.storage.sync.get({ ...CONTENT_DEFAULTS, sourceHints: {} });
  for (const [code, name] of Object.entries(LANGUAGES)) get('source').add(new Option(name, code));
  get('login').textContent = 'Translate #' + channel;
  display(state);
  get('controls').addEventListener('change', save);
  get('controls').hidden = get('controls').disabled = false;
}

load().catch(() => feedback('Could not read channel settings. Try again.', true));
