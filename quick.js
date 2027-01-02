// Read the active channel through our content script without needing page URLs.
const get = (id) => document.getElementById(id);
const SWITCHES = ['enabled', 'showOriginal', 'languageBadge', 'composeEnabled'];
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

const readSettings = () => chrome.storage.sync.get({ ...CONTENT_DEFAULTS, sourceHints: {} }).then(fromSync);

function display(settings) {
  for (const id of SWITCHES) get(id).checked = settings[id];
  get('enabled-text').textContent = settings.enabled ? t('On') : t('Off');
  get('targetLanguage').value = settings.targetLanguage;
  get('composeLanguage').value = settings.composeLanguage;
  get('compose-row').hidden = !settings.composeEnabled;
  for (const input of document.querySelectorAll('[name=layout]')) input.checked = input.value === settings.layout;
  if (channel) {
    get('channel').checked = allowedChannel(settings, channel);
    get('source').value = channelSource(settings.sourceHints, channel);
  }
  showPicked();
}

// Show this on every page. A limit can stop translation long after its chat
// notice has faded.
async function showRoute() {
  const status = await chrome.runtime.sendMessage({ type: 'route_status' }).catch(() => null);
  const line = get('route');
  line.className = '';
  line.textContent = '';
  if (!status) return;
  if (status.state === 'off') {
    line.textContent = t('Translation is off on every channel.');
    return;
  }
  if (status.state === 'ready') {
    line.textContent = status.limit ? t('Ready · $1 · $2 of $3 requests left this hour', status.message, status.left, status.limit) : t('Ready · $1', status.message);
    const tip = status.behind ? t('Chat is faster than your engines, so some messages are skipped.') :
      status.some ? t('Only for the languages you have downloaded or prepared.') :
      status.prepare && t('Prepare a language in settings to translate on this device.');
    if (tip) line.append(Object.assign(document.createElement('small'), { textContent: tip }));
    return;
  }
  const time = status.retryAt && new Date(status.retryAt).toLocaleString([], {
    ...(new Date(status.retryAt).toDateString() !== new Date().toDateString() && { weekday: 'short' }),
    hour: '2-digit', minute: '2-digit'
  });
  line.className = 'warning';
  line.textContent = time ? t('Paused until $1 · $2', time, status.message) : t('Not translating · $1', status.message);
}

async function showEngines(type = 'toolbar_status') {
  const status = await chrome.runtime.sendMessage({ type }).catch(() => null);
  if (!status?.engines) return;
  get('engines').replaceChildren(...status.engines.map(({ engine, name, problem }) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.textContent = name;
    button.title = problem ? problem.charAt(0).toUpperCase() + problem.slice(1) : t('Configure $1', name);
    if (problem) {
      button.className = 'off';
      button.append(Object.assign(document.createElement('span'), { className: 'sr', textContent: ', ' + problem }));
    }
    button.addEventListener('click', () => openSettings('engines/' + engine));
    item.append(button);
    return item;
  }));
  if (!status.engines.length) get('engines').append(Object.assign(document.createElement('li'), { className: 'none', textContent: t('None chosen') }));
  for (const [id, total] of Object.entries(status.today)) {
    if (get(id)) get(id).textContent = total.toLocaleString();
  }
  get('status-group').hidden = false;
}

// Each change is saved on its own, starting from what is stored now. Settings
// may be open in another tab.
async function save({ target }) {
  const id = target.name || target.id;
  const value = target.type === 'checkbox' ? target.checked : target.value;
  get('everywhere').disabled = get('enabled').disabled = true;
  try {
    if (['channel', 'source'].includes(id)) {
      if (await identify() !== channel) {
        get('controls').hidden = true;
        return feedback(t('The channel changed. Reopen GGTranslate.'), true);
      }
      const state = await readSettings();
      if (id === 'channel') await chrome.storage.sync.set({ channels: channelRule(state, channel, value) });
      else {
        const hints = { ...state.sourceHints, [channel]: value };
        if (!value) delete hints[channel];
        await chrome.storage.sync.set({ sourceHints: hints });
      }
    } else await chrome.storage.sync.set(toSync({ [id]: value }));
    display(await readSettings());
    if (channel) feedback('');
    await Promise.all([showRoute(), showEngines()]);
  } catch {
    get('controls').hidden = true;
    feedback(t('Could not save this change. Reopen GGTranslate to retry.'), true);
  } finally {
    get('everywhere').disabled = get('enabled').disabled = false;
    document.getElementById(target.id + '-button')?.focus();
    if (!target.classList.contains('gg-value')) target.focus();
  }
}

async function openSettings(page) {
  try {
    await chrome.storage.session.set({ currentChannel: channel, settingsPage: page });
    await chrome.runtime.openOptionsPage();
    window.close();
  } catch {
    feedback(t('Could not open settings. Try again.'), true);
  }
}

get('open').addEventListener('click', () => openSettings(''));
get('order').addEventListener('click', () => openSettings('engines'));
get('clear').addEventListener('click', () => showEngines('toolbar_clear'));

async function load() {
  for (const [code, name] of languageChoices()) get('source').add(new Option(name, code));
  for (const [code, name] of targetChoices()) {
    for (const id of ['targetLanguage', 'composeLanguage']) get(id).add(new Option(name, code));
  }
  addPicker(get('targetLanguage'), t('Translate into'));
  addPicker(get('source'), t('If the language is unclear, assume'));
  addPicker(get('composeLanguage'), t('Translate what I type into'));
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = current?.id;
  channel = tabId == null ? '' : await identify();
  display(await readSettings());
  get('everywhere').addEventListener('change', save);
  get('enabled').addEventListener('change', save);
  get('everywhere').disabled = get('enabled').disabled = false;
  if (!channel) {
    return feedback(t('Open a Twitch channel or replay for channel controls. Already on one? Refresh the tab to reconnect GGTranslate.'));
  }
  get('login').textContent = t('Translate #$1', channel);
  get('controls').hidden = get('controls').disabled = false;
  feedback('');
}

translatePage();
chrome.commands?.getAll().then((commands) => {
  const { shortcut } = commands.find(({ name }) => name === 'toggle-translation') || {};
  if (shortcut) document.querySelector('header .switch').title = t('Shortcut: $1', shortcut);
}).catch(() => {});
showRoute();
showEngines();
load().catch(() => feedback(t('Could not read your settings. Try again.'), true));
