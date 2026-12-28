// Standalone settings page. No form data or control messages pass through Twitch.
const all = (selector) => [...document.querySelectorAll(selector)];
const browserCapable = !!globalThis.Translator && !!chrome.offscreen;
const unavailable = (engine) => engine === 'browser' ? !browserCapable : engine === 'offline' && !chrome.offscreen;
const packNames = { ...LANGUAGES, hbs: 'Bosnian, Croatian and Serbian', zh: 'Chinese (Simplified)' };
const packCodes = Object.keys(OFFLINE_PACKS).sort((a, b) => packNames[a].localeCompare(packNames[b], 'en'));
const packSources = Object.keys(LANGUAGES).filter((code) => Object.hasOwn(OFFLINE_PACKS, offlinePackFor(code)));
const labels = {
  browser: 'Prepared language packs', offline: `${packSources.length} languages into English`, gtx: 'Unofficial Google endpoint', official: 'Cloud Translation v2',
  azure: 'Microsoft Translator', local: 'This computer', deepl: 'Via a local helper'
};
const serverField = () => completeLocalUrl(byId('localUrl').value);
const blockedHere = (engine) => byId('offlineOnly').checked && !staysOnDevice(engine, serverField());
const notAgreed = (engine) => isOnline(engine) && onlineAllowed !== true;
let order = [];
let currentChannel = '';
let dirty = false;
let savedOffline = false;
let activePage = 'translation';
let diagnosticTimer;
let packCheck = 0;
let packDownload;
let browserPairs = [];
let offlinePacks = [];
let offlineDownload;
let savedElsewhere = {};
// The toolbar and corrections made in chat can change these while settings are open.
const SHARED_FIELDS = {
  'The main switch or language': ['enabled', 'targetLanguage'],
  'Display options': ['layout', 'showOriginal', 'languageBadge'],
  'Typing options': COMPOSE_FIELDS,
  'Channel rules': ['channels', 'channelMode'],
  'Chat dictionary entries': ['slangEnabled', 'slangTarget', 'slangDictionary']
};
let sampleRevision = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, label, action, className) {
  const node = element('button', text, className);
  node.setAttribute('aria-label', label);
  node.addEventListener('click', action);
  return node;
}

function showStatus(text, kind = '') {
  byId('status').className = kind;
  byId('status').textContent = kind === 'error' ? 'Check settings' : text;
  byId('notice').hidden = kind !== 'error';
  byId('notice').textContent = kind === 'error' ? text : '';
}

function changed() {
  dirty = true;
  sampleRevision++;
  byId('sample-feedback').textContent = '';
  showStatus('Unsaved changes');
  preview();
  updateTestButtons();
}

function go(page) {
  activePage = page;
  for (const tab of all('nav button')) {
    const selected = tab.dataset.page === page;
    if (selected) {
      byId('heading').textContent = tab.textContent;
      tab.setAttribute('aria-current', 'page');
    } else tab.removeAttribute('aria-current');
    byId(tab.dataset.page).hidden = !selected;
  }
  window.scrollTo(0, 0);
  clearInterval(diagnosticTimer);
  if (page === 'usage') {
    refreshDiagnostics();
    diagnosticTimer = setInterval(() => {
      if (!document.hidden) refreshDiagnostics();
    }, 10000);
  }
}

function moveEngine(index, delta) {
  const focused = index + delta;
  const swap = order[focused];
  if (!swap) return;
  order[focused] = order[index];
  order[index] = swap;
  renderOrder();
  changed();
  byId('ranks').children[focused].querySelector('.name button').focus();
}

function renderOrder(backup = byId('busyEngine').value) {
  const ranks = byId('ranks');
  renderConsent();
  ranks.replaceChildren();
  if (!order.length) ranks.append(element('div', 'Choose an engine below to start translating.', 'row muted'));
  order.forEach((engine, index) => {
    const row = element('div', undefined, 'row');
    const name = element('div', undefined, 'name');
    const label = ENGINE_NAMES[engine];
    const blocked = blockedHere(engine);
    const place = engine === 'local' && isNetworkServer(serverField()) ? serverHost(serverField()) : labels[engine];
    const hint = blocked ? 'Blocked by Local only' : notAgreed(engine) ? (onlineAllowed === false ? 'Online translation is off' : 'Needs your agreement') : unavailable(engine) ? 'Unavailable in this browser' : place;
    name.append(button(label, `Configure ${label}`, () => {
      const detail = byId(`config-${engine}`);
      detail.open = true;
      detail.scrollIntoView({ block: 'start' });
      detail.querySelector('summary').focus({ preventScroll: true });
    }), element('small', hint));
    const controls = element('div', undefined, 'buttons');
    const up = button('↑', `Move ${label} up`, () => moveEngine(index, -1), 'move');
    const down = button('↓', `Move ${label} down`, () => moveEngine(index, 1), 'move');
    up.disabled = index === 0;
    down.disabled = index === order.length - 1;
    controls.append(up, down, button('Remove', `Remove ${label}`, () => {
      order.splice(index, 1);
      renderOrder();
      changed();
      byId('add-choice').focus();
    }));
    row.append(element('span', String(index + 1), 'number'), name, controls);
    ranks.append(row);
  });
  const available = Object.keys(ENGINE_NAMES).filter((engine) => !order.includes(engine));
  const providers = document.querySelector('.providers');
  for (const engine of [...order, ...available]) providers.append(byId('config-' + engine));
  const select = byId('add-choice');
  select.replaceChildren();
  for (const engine of available) {
    const option = new Option(ENGINE_NAMES[engine], engine);
    if (unavailable(engine)) {
      option.disabled = true;
      option.textContent += ' · unavailable';
    }
    select.add(option);
  }
  if (!available.length) select.add(new Option('All engines selected', ''));
  byId('add-engine').disabled = !select.value || select.selectedOptions[0]?.disabled;
  const busy = byId('busyEngine');
  busy.replaceChildren(new Option('Off', ''));
  if (order[0] === 'gtx') {
    for (const engine of order.slice(1)) {
      if (!unavailable(engine)) busy.add(new Option(ENGINE_NAMES[engine], engine));
    }
  }
  busy.disabled = busy.options.length === 1;
  busy.value = [...busy.options].some((opt) => opt.value === backup) ? backup : '';
  byId('busy-help').textContent = busy.disabled ?
    'Put Free Google first and add another engine to use this option.' :
    'On this device, send messages to the chosen engine between Free Google requests when it is likely to answer sooner. This can use paid quota. Local only and limits still apply.';
}

function preview() {
  const target = byId('targetLanguage').value;
  const offline = byId('offlineOnly').checked;
  const route = order.filter((e) => !blockedHere(e) && !unavailable(e) &&
    (e !== 'offline' || target === 'en'));
  byId('route').textContent = route.map((e) => {
    const key = { official: 'apiKey', azure: 'azureApiKey' }[e];
    return ENGINE_NAMES[e] + (notAgreed(e) ? (onlineAllowed === false ? ' (off)' : ' (needs your agreement)') : key && !byId(key).value.trim() ? ' (needs key)' : e === 'offline' && !offlinePacks.length ? ' (needs download)' :
      e === 'browser' && !browserPairs.some((pair) => pair.endsWith(':' + target)) ? ' (needs a language)' : '');
  }).join(' → ') || 'No available engine selected';
  const missing = byId('offline-warning');
  missing.hidden = route.length > 0 || !byId('enabled').checked;
  missing.textContent = offline ? 'Local only will block every selected engine here. Add Offline packs, a supported on-device translator or a Local LLM on this computer.' : 'Add a supported engine to translate messages.';
  byId('color-value').textContent = byId('color').value.toUpperCase();
  const result = byId('preview-result');
  const below = byId('layout').value === 'below', original = byId('showOriginal').checked;
  result.style.color = byId('color').value;
  result.className = 'pink-translation' + (below ? ' gg-below' : '');
  byId('preview-line').className = original ? '' : 'gg-only-line';
  result.textContent = (below || !original ? SAMPLES[target] : `(${SAMPLES[target]})`) +
    (byId('showEngine').checked && route.length ? ' · ' + ENGINE_NAMES[route[0]] : '');
  if (byId('languageBadge').checked) {
    const badge = element('span', undefined, 'gg-language');
    const source = target === 'ja' ? 'en' : 'ja';
    badge.append(flagIcon(source), languageCode(source));
    result.prepend(badge);
  }
  byId('compose-note').hidden = !byId('composeEnabled').checked;
  result.hidden = !byId('enabled').checked || !route.length;
  document.querySelector('.sample p span').textContent = target === 'ja' ? 'Hello everyone' : 'こんにちは！';
  byId('latin-help').textContent = target === 'en' ? 'Include phrases like “hola amigos”. Likely English and single words are skipped on this device. An unclear message can still be sent to your engine.' :
    'Latin text is also checked for English when your target is not English.';
  byId('detectLatin').disabled = target !== 'en';
  byId('cost-warning').hidden = Number(byId('officialMonthlyLimit').value) <= FREE_TIER_CHARS;
  byId('prompt-field').hidden = byId('localPreset').value !== 'chat';
  byId('gemma-help').hidden = !byId('prompt-field').hidden;
  byId('restore-prompt').disabled = byId('localPrompt').value.trim() === DEFAULT_PROMPT;
  byId('dictionary-help').textContent = byId('slangTarget').value === target ? 'Write one phrase = translation per line. You can also click a translation in chat to correct it.' :
    'The dictionary is paused because its language differs from your target.';
  byId('channel-toggle').checked = allowedChannel({ channelMode: byId('channelMode').value, channels: byId('channels').value }, currentChannel);
  const skipped = parseNames(byId('skippedLanguages').value);
  const list = [...skipped].map((code) => LANGUAGES[code]).filter(Boolean);
  byId('skip-summary').textContent = list.length > 2 ? `${list.length} selected` : list.join(', ') || 'None selected';
  for (const source of [byId('pack-source'), byId('test-source')]) {
    for (const opt of source.options) opt.disabled = opt.value === target;
    if (source.value === target) source.value = target === 'ja' ? 'en' : 'ja';
  }
  document.querySelector('.pair-target').textContent = '→ ' + LANGUAGES[target];
  byId('pack-typing-text').textContent = `Also prepare ${LANGUAGES[target]} → ${LANGUAGES[byId('pack-source').value]}, for what I type`;
  showPicked();
}

function fillLanguages() {
  for (const [code, name] of Object.entries(LANGUAGES)) {
    for (const id of ['targetLanguage', 'composeLanguage', 'slangTarget', 'test-source', 'pack-source']) byId(id).add(new Option(name, code));
    const check = element('input');
    check.type = 'checkbox';
    check.value = code;
    const label = element('label');
    label.append(check, flagIcon(code), name);
    byId('language-list').append(label);
  }
  byId('test-source').value = 'ja';
  byId('pack-source').value = 'ja';
  for (const [id, label] of [['targetLanguage', 'Translate into'], ['composeLanguage', 'Translate what I type into'],
    ['slangTarget', 'Dictionary language'], ['pack-source', 'Translate from'], ['test-source', 'Test language']]) addPicker(byId(id), label);
}

async function channelHint() {
  const { currentChannel: current } = await chrome.storage.session.get('currentChannel');
  currentChannel = current || '';
  byId('current-channel').hidden = !currentChannel;
  byId('current-login').textContent = `Translate #${currentChannel}`;
  preview();
}

function setCurrentChannel() {
  byId('channels').value = channelRule({ channelMode: byId('channelMode').value, channels: byId('channels').value },
    currentChannel, byId('channel-toggle').checked);
}

const isSwitch = (key) => typeof CONTENT_DEFAULTS[key] === 'boolean';
const fieldValue = (key) => isSwitch(key) ? byId(key).checked : byId(key).value.trim();

function rememberShared(keys = Object.values(SHARED_FIELDS).flat()) {
  for (const key of keys) savedElsewhere[key] = fieldValue(key);
}

const sharedEdited = (keys) => keys.some((key) => fieldValue(key) !== savedElsewhere[key]);

async function checkSample() {
  const id = ++sampleRevision;
  const show = (text) => {
    if (id === sampleRevision) byId('sample-feedback').textContent = text;
  };
  const text = byId('sample-text').value.trim().normalize('NFC').replace(/\s+/g, ' ');
  if (!text) return show('Enter a message first.');
  const prefs = Object.fromEntries(Object.entries(CONTENT_DEFAULTS).map(([key, value]) =>
    [key, typeof value === 'boolean' ? byId(key).checked : byId(key).value]));
  if (!prefs.enabled) return show('Translation is switched off.');
  if (currentChannel && !allowedChannel(prefs, currentChannel)) return show('This channel is excluded.');
  const entry = dictionaryEntries(prefs).get(text.toLowerCase());
  const { sourceHints } = await chrome.storage.sync.get('sourceHints');
  const hint = channelSource(sourceHints, currentChannel);
  const plan = entry ? languageHint(text) : planLanguage(text, prefs, hint);
  if (plan === null) {
    if (!chatSample(text)) return show('Skipped as a command, link, mention, face or line without words.');
    if (prefs.targetLanguage === 'en' && !prefs.detectLatin && !FOREIGN_LETTER.test(chatSample(text))) {
      return show('Skipped because Detect plain Latin text is off.');
    }
    return show('Skipped because a single plain word is usually a name, an emote or slang.');
  }
  const source = await resolveLanguage(plan, detectLocally);
  if (source === null) return show('Skipped because the language is uncertain.');
  const label = LANGUAGES[source] || packNames[source] || source || 'Unknown source';
  if (source === prefs.targetLanguage) return show(label + ' is the target language.');
  if (skipLanguage(prefs, source)) return show(label + ' is in Languages I read.');
  if (entry) return show('Local dictionary → ' + entry);
  const engines = order.filter((key) => !blockedHere(key) && !notAgreed(key) &&
    !unavailable(key) && (key !== 'browser' || source) &&
    (key !== 'offline' || (prefs.targetLanguage === 'en' && offlinePacks.includes(offlinePackFor(source)))) &&
    (key !== 'local' || byId('localPreset').value !== 'translategemma' || LANGUAGES[source]));
  show(label + (engines.length ? ' · Passes filters. Engine availability and limits still apply.' :
    ' · Passes filters, but no selected engine can handle this source here.'));
}

let modelCheck;
function resetModels() {
  modelCheck?.abort();
  modelCheck = undefined;
  byId('list-models').disabled = false;
  byId('model-choice').hidden = true;
  byId('local-models').replaceChildren();
  byId('model-result').textContent = 'Checks the local model list without sending a message.';
}

function useLocalServer(port) {
  resetModels();
  byId('localUrl').value = `http://127.0.0.1:${port}/v1/chat/completions`;
  byId('localModel').value = '';
  byId('localPreset').value = 'chat';
  byId('model-result').textContent = 'Check the server to choose a model or enter its identifier above.';
  changed();
}

// The browser only asks soon after a click. It answers at once if access was
// already given.
function requestServer(url) {
  if (!isNetworkServer(url)) return Promise.resolve(true);
  return chrome.permissions.request({ origins: [serverOrigin(url)] }).catch(() => false);
}

// Give back access to servers that are no longer in use.
async function forgetServers(url) {
  const { origins = [] } = await chrome.permissions.getAll();
  const old = origins.filter((origin) => isNetworkServer(origin.replace('*', '')) && origin !== serverOrigin(url));
  if (old.length) await chrome.permissions.remove({ origins: old });
}

async function listModels() {
  const url = serverField();
  const result = byId('model-result');
  resetModels();
  if (!isAllowedLocalUrl(url)) {
    result.textContent = 'Enter an http:// address on this computer or your own network first.';
    return;
  }
  if (blockedHere('local')) {
    result.textContent = 'Local only allows a server on this computer only.';
    return;
  }
  const access = requestServer(url);
  const controller = modelCheck = new AbortController();
  let timer;
  result.textContent = isNetworkServer(url) ? `If your browser asks, allow access to ${serverHost(url)}.` : 'Checking local server…';
  byId('list-models').disabled = true;
  try {
    const allowed = await access;
    if (controller !== modelCheck) return;
    if (!allowed) {
      result.textContent = `Allow access to ${serverHost(url)} to use this server.`;
      return;
    }
    result.textContent = 'Checking server…';
    timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(new URL('/v1/models', url), {
      signal: controller.signal, redirect: 'error', cache: 'no-store', credentials: 'omit'
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (controller !== modelCheck) return;
    const models = data.data.map((row) => row?.id).filter((id) => typeof id === 'string' && id.trim());
    if (!models.length) {
      result.textContent = 'Connected. No models were listed.';
      return;
    }
    const select = byId('local-models');
    select.add(new Option('Choose a model', ''));
    for (const model of new Set(models)) select.add(new Option(model, model));
    byId('model-choice').hidden = false;
    result.textContent = 'Connected. Choose a chat model, save and use the greeting test to verify translation.';
  } catch {
    if (controller === modelCheck) result.textContent = 'Could not read /v1/models. Check that the server is running' +
      (isNetworkServer(url) ? ' and accepts connections from your network.' : ' or enter a model identifier manually.');
  } finally {
    clearTimeout(timer);
    if (controller === modelCheck) byId('list-models').disabled = false;
  }
}

// The list tells the background worker which languages can stay on this device.
async function listPairs() {
  browserPairs = browserCapable ? Object.keys(localStorage)
    .filter((key) => key.startsWith('pair:') && localStorage.getItem(key) === 'ready').map((key) => key.slice(5)).sort() : [];
  const { browserPairs: saved } = await chrome.storage.local.get('browserPairs');
  if (String(saved) !== String(browserPairs)) await chrome.storage.local.set({ browserPairs });
}

// What someone types goes the other way, which the browser counts as another pair.
function packPairs() {
  const [from, to] = [byId('pack-source').value, byId('targetLanguage').value];
  return [[from, to], ...(byId('pack-typing').checked ? [[to, from]] : [])]
    .map(([sourceLanguage, targetLanguage]) => ({ sourceLanguage, targetLanguage }));
}
const pairKey = ({ sourceLanguage, targetLanguage }) => `pair:${sourceLanguage}:${targetLanguage}`;

async function packState(pairs) {
  const states = await Promise.all(pairs.map((pair) => Translator.availability(pair)));
  return states.includes('unavailable') ? 'unavailable' : states.find((state) => state !== 'available') || 'available';
}

async function checkPack() {
  const pairs = packPairs();
  const key = pairs.map(pairKey).join();
  const offline = savedOffline || byId('offlineOnly').checked;
  if (packDownload?.key === key && !offline) return;
  packDownload?.controller.abort();
  packDownload = undefined;
  byId('cancel-pack').hidden = true;
  const id = ++packCheck;
  const text = byId('pack-status');
  const btn = byId('prepare');
  btn.disabled = true;
  const state = byId('browser-state');
  state.textContent = browserCapable ? 'On this device' : 'Unavailable here';
  if (!browserCapable) {
    text.textContent = 'This browser does not provide on-device translation. Use a local model or choose another engine.';
    return;
  }
  try {
    const current = await packState(pairs);
    if (id !== packCheck) return;
    const ready = current === 'available' && pairs.every((pair) => localStorage.getItem(pairKey(pair)) === 'ready');
    const blocked = offline && current !== 'available';
    btn.textContent = current === 'available' && !ready ? 'Use installed pack' : 'Prepare pack';
    btn.disabled = ready || current === 'unavailable' || blocked;
    text.textContent = ready ? 'Ready on this device.' : current === 'unavailable' ? 'This language pair is unavailable.' :
      blocked ? 'Downloads are blocked by Local only.' : current === 'available' ? 'Confirm this installed pack to use it.' : 'A language pack may need to be downloaded.';
    const prepared = browserPairs.map((key) => key.split(':').map((code) => LANGUAGES[code]).join(' → '));
    byId('pack-list').textContent = prepared.length ? 'Prepared in this browser · ' + prepared.join(', ') : '';
  } catch {
    text.textContent = 'Could not check this language pair.';
  }
}

async function preparePack() {
  const btn = byId('prepare');
  const status = byId('pack-status');
  const pairs = packPairs();
  const id = ++packCheck;
  const controller = new AbortController();
  packDownload = { controller, key: pairs.map(pairKey).join() };
  btn.disabled = true;
  byId('cancel-pack').hidden = false;
  status.textContent = 'Preparing language pack…';
  try {
    if (savedOffline || byId('offlineOnly').checked) {
      if (await packState(pairs) !== 'available') throw new Error('Pack unavailable');
    } else {
      for (const pair of pairs) {
        const model = await Translator.create({
          ...pair,
          signal: controller.signal,
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', ({ loaded }) => {
              if (id === packCheck) status.textContent = `Preparing language pack · ${Math.round(loaded * 100)}%`;
            });
          }
        });
        model.destroy();
      }
    }
    if (id !== packCheck || controller.signal.aborted) return;
    for (const pair of pairs) localStorage.setItem(pairKey(pair), 'ready');
    await listPairs();
    preview();
    chrome.runtime.sendMessage({ type: 'pack_ready' }).catch(() => {});
    packDownload = undefined;
    await checkPack();
  } catch {
    if (id !== packCheck) return;
    btn.disabled = false;
    status.textContent = controller.signal.aborted ? 'Preparation cancelled.' :
      'Could not prepare the pack. Check browser support, disk space and connectivity, then retry.';
  } finally {
    if (packDownload?.controller === controller) {
      byId('cancel-pack').hidden = true;
      packDownload = undefined;
    }
  }
}

const offlineBlocked = () => savedOffline || byId('offlineOnly').checked;
const packRows = new Map();

// Keep the buttons in place during a download. Filtering must not steal focus
// or leave the user without a Cancel button.
function makePackList() {
  const list = byId('offline-packs');
  byId('offline-count').textContent = packSources.length;
  const aliases = { az: 'Azeri azəri azərbaycanca', hbs: 'srpski' };
  for (const code of packCodes) {
    const name = packNames[code];
    const row = element('div', undefined, 'row');
    const label = element('span');
    label.append(element('strong', name));
    if (BETA_PACKS.has(code)) label.append(element('span', 'Beta', 'pack-beta'));
    const terms = [name, aliases[code] || ''];
    for (const source of packSources.filter((source) => offlinePackFor(source) === code)) {
      const native = nativeName(source);
      const localName = element('bdi', native, 'muted');
      localName.lang = source === 'no' ? 'nb' : source;
      label.append(localName);
      terms.push(native);
    }
    if (BETA_PACKS.has(code)) terms.push('beta');
    const info = element('small');
    info.id = 'offline-info-' + code;
    label.append(info);
    const action = button('', '', () => {
      if (offlineDownload?.code === code) offlineDownload.controller.abort();
      else if (offlinePacks.includes(code)) removeOffline(code);
      else downloadOffline(code);
    });
    action.id = 'offline-' + code;
    action.setAttribute('aria-describedby', info.id);
    row.append(label, action);
    list.append(row);
    packRows.set(code, { row, info, action, keywords: searchKey(terms.join(' ')) });
  }
}

function filterPacks() {
  const query = searchKey(byId('offline-search').value);
  const exact = offlinePackFor(query === 'nb' ? 'no' : query);
  const installed = byId('offline-installed').checked;
  let found = 0;
  for (const [code, { row, keywords }] of packRows) {
    const matches = packRows.has(exact) ? code === exact : keywords.includes(query);
    row.hidden = offlineDownload?.code !== code && (!matches || (installed && !offlinePacks.includes(code)));
    if (!row.hidden) found++;
  }
  const empty = byId('offline-empty');
  empty.hidden = found > 0;
  empty.textContent = !found && installed ? 'No matching installed packs. Uncheck Installed only to see available languages.' :
    !found ? 'No matching languages. Try another name or clear the search.' : '';
}

function renderOffline() {
  const target = byId('targetLanguage').value;
  byId('offline-state').textContent = unavailable('offline') ? 'Unavailable here' :
    `${offlinePacks.length} of ${packCodes.length} packs installed`;
  for (const [code, { info, action }] of packRows) {
    const name = packNames[code];
    const ready = offlinePacks.includes(code);
    const active = offlineDownload?.code === code;
    const stored = OFFLINE_PACKS[code].reduce((sum, file) => sum + file.size, 0);
    info.className = ready ? 'good' : '';
    info.textContent = active ? offlineDownload.progress : ready ? `Installed · ${Math.round(stored / 1e6)} MB on disk` :
      `${Math.round(packSize(code) / 1e6)} MB download`;
    action.textContent = active ? 'Cancel' : ready ? 'Remove' : 'Download';
    const title = name + (BETA_PACKS.has(code) ? ' Beta' : '');
    action.setAttribute('aria-label', active ? `Cancel ${title} download` : `${action.textContent} ${title} pack`);
    action.disabled = !active && (Boolean(offlineDownload) || (!ready && (offlineBlocked() || unavailable('offline'))));
  }
  const note = byId('offline-note');
  note.textContent = [
    target !== 'en' && `These packs only translate into English. Your target is ${LANGUAGES[target]}.`,
    offlineBlocked() && 'Local only blocks new downloads. Installed packs still work.'
  ].filter(Boolean).join(' ');
  note.hidden = !note.textContent;
  if (!offlineDownload) byId('offline-status').textContent = '';
  filterPacks();
}

async function savePack(code, ready) {
  const { offlinePacks: saved } = await chrome.storage.local.get('offlinePacks');
  const next = packCodes.filter((key) => key === code ? ready : Array.isArray(saved) && saved.includes(key));
  await chrome.storage.local.set({ offlinePacks: next });
  offlinePacks = next;
}

// The browser can clear stored files to free space. Correct the list if so.
async function checkOffline() {
  const { offlinePacks: saved } = await chrome.storage.local.get('offlinePacks');
  offlinePacks = packCodes.filter((code) => Array.isArray(saved) && saved.includes(code));
  if (offlinePacks.length) {
    // Check keys once instead of opening every large cached response.
    const stored = await storedPacks().catch(() => null);
    if (stored && offlinePacks.some((code) => !stored.has(code))) {
      offlinePacks = offlinePacks.filter((code) => stored.has(code));
      await chrome.storage.local.set({ offlinePacks });
    }
  }
  renderOffline();
}

function finishOffline(code, message) {
  const focused = document.activeElement === packRows.get(code).action;
  renderOffline();
  preview();
  byId('offline-status').textContent = message;
  if (focused && packRows.get(code).row.hidden) byId('offline-search').focus();
}

async function downloadOffline(code) {
  if (offlineDownload || offlineBlocked()) return;
  // Ask first, while the browser still counts this as part of the click.
  const allowed = chrome.permissions.request(PACK_PERMISSION).catch(() => false);
  const name = packNames[code] + (code === 'hbs' ? ' shared pack' : '');
  const controller = new AbortController();
  const status = byId('offline-status');
  let message;
  let shown;
  offlineDownload = { code, controller, progress: 'Waiting for permission…' };
  renderOffline();
  status.textContent = 'If your browser asks, allow access to storage.googleapis.com.';
  byId('offline-' + code).focus();
  try {
    // The browser's question can stay open, so Cancel must work without an answer.
    const cancelled = new Promise((resolve) => { controller.signal.onabort = () => resolve(null); });
    const granted = await Promise.race([allowed, cancelled]);
    if (granted === null) {
      // The browser may grant access after Cancel. A newer download, if any,
      // takes responsibility for releasing it when that download ends.
      allowed.then((ok) => {
        if (ok && !offlineDownload) chrome.permissions.remove(PACK_PERMISSION).catch(() => {});
      });
    }
    if (!granted || controller.signal.aborted) throw new Error('Not allowed');
    offlineDownload.progress = 'Downloading · 0%';
    packRows.get(code).info.textContent = offlineDownload.progress;
    status.textContent = `Downloading ${name}. Keep this tab open.`;
    await downloadPack(code, controller.signal, (part) => {
      const percent = Math.floor(part * 100);
      if (percent === shown) return;
      shown = percent;
      offlineDownload.progress = `Downloading · ${percent}%`;
      packRows.get(code).info.textContent = offlineDownload.progress;
    });
    await savePack(code, true);
    message = order.includes('offline') ? `${name} is ready.` : `${name} is ready. Add Offline packs to your engine order and save to use it.`;
  } catch (error) {
    message = controller.signal.aborted ? 'Download cancelled. Finished files are kept.' :
      error.message === 'Not allowed' ? 'Allow access to storage.googleapis.com to download the pack.' :
      error.message === 'Unexpected file' ? 'The downloaded file did not match its checksum, so it was not used. Try again later.' :
        'Could not download the pack. Check your connection and disk space, then try again.';
  }
  // Nothing else needs this access.
  await chrome.permissions.remove(PACK_PERMISSION).catch(() => {});
  offlineDownload = undefined;
  finishOffline(code, message);
}

async function removeOffline(code) {
  try {
    await savePack(code, false);
    await deletePack(code);
    finishOffline(code, packNames[code] + ' was removed from this device.');
  } catch {
    byId('offline-status').textContent = 'Could not remove the pack. Try again.';
  }
}

async function azurePermission() {
  const permitted = await chrome.permissions.contains(AZURE_PERMISSION);
  byId('allow-azure').textContent = permitted ? 'Remove access' : 'Allow Azure';
  byId('allow-azure').dataset.granted = String(permitted);
  byId('azure-access').textContent = permitted ? 'Access allowed' : 'Access required before use';
}

async function toggleAzure() {
  try {
    if (byId('allow-azure').dataset.granted === 'true') await chrome.permissions.remove(AZURE_PERMISSION);
    else await chrome.permissions.request(AZURE_PERMISSION);
    await azurePermission();
  } catch {
    byId('azure-access').textContent = 'Permission change failed. Check the extension’s site access.';
  }
}

const METERS = [
  ['Free Google · Last hour', 'gtxTimestamps', 'gtxHourlyLimit'],
  ['Free Google · Today', 'gtxDaily', 'gtxDailyLimit'],
  ['Google Cloud · Today', 'officialDailyChars', 'officialDailyLimit'],
  ['Google Cloud · This month', 'officialMonthlyChars', 'officialMonthlyLimit'],
  ['Azure · Today', 'azureDailyChars', 'azureDailyLimit'],
  ['Azure · This month', 'azureMonthlyChars', 'azureMonthlyLimit'],
  ['DeepL · Total', 'deeplTotalChars', 'deeplTotalLimit']
];

async function updateUsage() {
  const settings = await chrome.storage.sync.get(DEFAULTS);
  const { usage, providerUsage } = await chrome.storage.local.get(['usage', 'providerUsage']);
  const counts = currentUsage({ ...usage, ...providerUsage });
  byId('meters').replaceChildren(...METERS.map(([name, key, cap]) => {
    const used = key === 'gtxTimestamps' ? counts[key].length : counts[key];
    const limit = settings[cap];
    const meter = element('div', undefined, 'meter');
    const value = element('div', undefined, 'value');
    const units = key.startsWith('gtx') ? 'requests' : 'characters';
    value.append(element('strong', name), element('span', limit ?
      `${used.toLocaleString()} / ${limit.toLocaleString()} ${units} · ${Math.max(0, limit - used).toLocaleString()} left` : 'Turned off', 'muted'));
    const bar = element('progress');
    bar.max = limit || 1;
    bar.value = used;
    if (used >= limit * 0.8) bar.className = 'high';
    bar.setAttribute('aria-label', name);
    meter.append(value, bar);
    return meter;
  }));
}

function makeDiagnostics() {
  const list = byId('diagnostics');
  list.replaceChildren();
  if (!order.length) list.append(element('p', 'Choose an engine and save before testing.', 'row'));
  for (const engine of order) {
    const name = ENGINE_NAMES[engine];
    const row = element('div', undefined, 'row');
    row.id = 'test-' + engine;
    const description = element('span');
    description.append(element('strong', name), element('small', 'Checking…', 'check'), element('small', '', 'history'), element('small', '', 'result'));
    const test = button('Test', 'Test ' + name, () => testEngine(engine));
    test.disabled = true;
    row.append(description, test);
    list.append(row);
  }
}

function updateTestButtons() {
  byId('save-first').hidden = !dirty;
  for (const btn of all('#diagnostics button')) {
    btn.disabled = dirty || btn.dataset.ready !== 'true' || btn.dataset.busy === 'true';
    btn.title = dirty ? 'Save changes before testing' : '';
  }
}

async function refreshDiagnostics() {
  try {
    const [status] = await Promise.all([chrome.runtime.sendMessage({ type: 'engine_status' }), updateUsage()]);
    if (!status || status.error) throw new Error();
    for (const row of all('#diagnostics .row[id]')) {
      const engine = row.id.slice(5);
      const { last, paused, problem } = status[engine];
      const error = engine === 'browser' && !browserCapable ? 'Not available in this browser' : problem;
      const summary = row.querySelector('.check');
      summary.textContent = error || (engine === 'browser' ? 'Requires a prepared pair' : 'Configured');
      summary.className = error ? 'check warning' : 'check good';
      row.querySelector('.history').textContent = !last ? '' :
        `${last.requests} ${last.requests === 1 ? 'attempt' : 'attempts'} · ${last.ms} ms last response · ${last.error || 'OK'}`;
      const btn = row.querySelector('button');
      btn.textContent = paused && engine !== 'gtx' ? 'Retry' : 'Test';
      btn.dataset.ready = String(!error || (paused && engine !== 'gtx' && error.startsWith('paused')));
    }
    updateTestButtons();
  } catch {
    showStatus('Could not load diagnostics. Reopen settings to try again.', 'error');
  }
}

async function testEngine(engine) {
  const row = byId('test-' + engine);
  const btn = row.querySelector('button');
  const result = row.querySelector('.result');
  const source = byId('test-source').value;
  btn.dataset.busy = 'true';
  btn.disabled = true;
  result.textContent = 'Testing…';
  try {
    const response = await chrome.runtime.sendMessage({ type: 'engine_test', engine, source, retry: btn.textContent === 'Retry' });
    result.textContent = response.success ? `${SAMPLES[source]} → ${response.translation || 'unchanged'} · ${response.ms} ms` :
      response.error || 'Test cancelled or queue full. Try again.';
    if (response.thinks) {
      result.textContent += ' · This model thinks before it answers, which is slow for chat. Choose one that doesn’t, such as Hy-MT3-7B.';
    }
  } catch {
    result.textContent = 'Test interrupted. Reopen settings to try again.';
  } finally {
    btn.dataset.busy = 'false';
    await refreshDiagnostics();
  }
}

async function saveOptions() {
  const save = byId('save');
  save.disabled = true;
  byId('options').disabled = true;
  try {
    const form = readForm(order);
    for (const [name, keys] of Object.entries(SHARED_FIELDS)) {
      const current = await chrome.storage.sync.get(Object.fromEntries(keys.map((key) => [key, CONTENT_DEFAULTS[key]])));
      if (keys.every((key) => (isSwitch(key) ? current[key] : current[key].trim()) === savedElsewhere[key])) continue;
      if (sharedEdited(keys)) throw new Error(`${name} changed elsewhere. Reopen settings to review the current list.`);
      Object.assign(form.settings, current);
    }
    // Do not wait for an answer here. Local only has to apply straight away.
    const url = form.settings.localUrl;
    const access = form.local.offlineOnly || !order.includes('local') ? Promise.resolve(true) : requestServer(url);
    await storeForm(form);
    for (const key of Object.values(SHARED_FIELDS).flat()) byId(key)[isSwitch(key) ? 'checked' : 'value'] = form.settings[key];
    rememberShared();
    savedOffline = form.local.offlineOnly;
    dirty = false;
    byId('local-url-warning').hidden = true;
    for (const id of Object.keys(NUMBER_FIELDS)) byId(id).value = form.settings[id];
    byId('localUrl').value = url;
    showStatus('Settings saved', 'good');
    makeDiagnostics();
    preview();
    checkPack();
    renderOffline();
    await forgetServers(url).catch(() => {});
    if (!await access) showStatus(`Saved. Local LLM still needs access to ${serverHost(url)}.`, 'error');
    if (activePage === 'usage') await refreshDiagnostics();
  } catch (error) {
    showStatus(error.message, 'error');
  } finally {
    save.disabled = false;
    byId('options').disabled = false;
  }
}

// The toolbar can ask for one page, once.
function showRequested(page) {
  if (!all('nav button').some((tab) => tab.dataset.page === page)) return;
  go(page);
  chrome.storage.session.remove('settingsPage').catch(() => {});
}

function closeSettings() {
  if (dirty && !confirm('Discard unsaved changes?')) return;
  dirty = false;
  window.close();
}

// Stays until the answer is yes, or there is nothing online left to ask about.
const COMPANIES = { gtx: 'Google', official: 'Google', azure: 'Microsoft', deepl: 'DeepL' };
function renderConsent() {
  const companies = [...new Set(order.filter(isOnline).map((engine) => COMPANIES[engine]))];
  byId('consent').hidden = onlineAllowed === true || !companies.length || byId('offlineOnly').checked;
  byId('consent-title').textContent = onlineAllowed === false ? 'Online translation is off on this computer' :
    'Can GGTranslate send chat online to translate it?';
  byId('consent-to').textContent = new Intl.ListFormat('en-GB').format(companies);
  byId('decline').hidden = onlineAllowed === false;
}

async function answerConsent(allowed) {
  try {
    await chrome.storage.local.set({ onlineAllowed: allowed });
  } catch {
    return showStatus('Could not save your answer. Try again.', 'error');
  }
  onlineAllowed = allowed;
  renderOrder();
  preview();
  showNextStep();
}

// After an answer, point to the packs that keep chat on this computer.
function showNextStep() {
  const onDevice = browserCapable && order.includes('browser');
  byId('welcome-title').textContent = onlineAllowed ? 'Online translation is on' : 'Chat stays off online services';
  byId('welcome-text').textContent = onDevice ?
    'Your browser can also translate on this computer. Pick a language you often see in chat and choose Prepare pack. ' +
      (onlineAllowed ? 'Until then, and for other languages, messages are sent online.' : 'Other languages are not translated.') :
    'To translate into English on this computer, download the languages you need under Offline packs. Add Offline packs to your engine order, move it to the top and save.' +
      (onlineAllowed ? '' : ' For other languages, set up a Local LLM.');
  byId('welcome-text').textContent += ' Refresh your Twitch tabs when you are done.';
  byId('welcome').hidden = false;
  byId('welcome-go').textContent = onDevice ? 'Choose a language' : 'Show offline packs';
  byId('welcome-go').focus();
}

async function restoreOptions() {
  try {
    byId('version').textContent = 'v' + chrome.runtime.getManifest().version;
    byId('extension-id').textContent = chrome.runtime.id;
    fillLanguages();
    makePackList();
    order = await loadForm();
    rememberShared();
    savedOffline = byId('offlineOnly').checked;
    const skipped = parseNames(byId('skippedLanguages').value);
    for (const input of all('.checks input')) input.checked = skipped.has(input.value);
    await Promise.all([channelHint(), azurePermission(), updateUsage()]);
    renderOrder(savedBackup);
    makeDiagnostics();
    byId('pack-typing').checked = byId('composeEnabled').checked;
    await listPairs();
    await Promise.all([checkPack(), checkOffline()]);
    preview();
    byId('save').disabled = false;
    byId('options').disabled = false;
    // Ask straight away, whichever way settings were opened.
    const { settingsPage } = await chrome.storage.session.get('settingsPage');
    if (onlineAllowed === undefined && !byId('consent').hidden) go('engines');
    else showRequested(settingsPage);
  } catch {
    showStatus('Could not load settings. Close this tab and try again.', 'error');
  }
}

for (const button of all('nav button, [data-go]')) {
  button.addEventListener('click', () => go(button.dataset.page || button.dataset.go));
}
byId('add-engine').addEventListener('click', () => {
  const engine = byId('add-choice').value;
  if (!ENGINE_NAMES[engine] || order.includes(engine)) return;
  order.push(engine);
  renderOrder();
  changed();
  const detail = byId('config-' + engine);
  detail.open = true;
  detail.scrollIntoView({ block: 'nearest' });
  detail.querySelector('summary').focus({ preventScroll: true });
});
byId('options').addEventListener('input', ({ target }) => {
  if (target.id === 'offline-search' || target.id === 'offline-installed') {
    if (!offlineDownload) byId('offline-status').textContent = '';
    filterPacks();
    byId('offline-packs').scrollTop = 0;
    return;
  }
  if (target.id === 'sample-text') {
    sampleRevision++;
    byId('sample-feedback').textContent = '';
    return;
  }
  if (target.id === 'localUrl') resetModels();
  if (['add-choice', 'pack-source', 'pack-typing', 'test-source', 'local-models'].includes(target.id)) return;
  if (target.closest('.checks')) byId('skippedLanguages').value = all('.checks input:checked').map((check) => check.value).join(',');
  if (target.id === 'channel-toggle') setCurrentChannel();
  if (['offlineOnly', 'localUrl'].includes(target.id)) renderOrder();
  changed();
  if (['offlineOnly', 'targetLanguage'].includes(target.id)) {
    if (byId('offlineOnly').checked) offlineDownload?.controller.abort();
    checkPack();
    renderOffline();
  }
});
byId('agree').addEventListener('click', () => answerConsent(true));
byId('decline').addEventListener('click', () => answerConsent(false));
byId('welcome-go').addEventListener('click', () => {
  const detail = byId(browserCapable && order.includes('browser') ? 'config-browser' : 'config-offline');
  detail.open = true;
  detail.scrollIntoView({ block: 'start' });
  detail.querySelector('summary').focus({ preventScroll: true });
});
byId('check-sample').addEventListener('click', () => checkSample().catch(() => {
  byId('sample-feedback').textContent = 'Could not check filters. Try again.';
}));
byId('lm-studio').addEventListener('click', () => useLocalServer(1234));
byId('ollama').addEventListener('click', () => useLocalServer(11434));
byId('list-models').addEventListener('click', listModels);
byId('restore-prompt').addEventListener('click', () => {
  byId('localPrompt').value = DEFAULT_PROMPT;
  changed();
});
byId('local-models').addEventListener('change', ({ target }) => {
  if (!target.value) return;
  byId('localModel').value = target.value;
  byId('localPreset').value = /^translategemma(?:[:/]|$)/i.test(target.value) ? 'translategemma' : 'chat';
  changed();
});
for (const id of ['pack-source', 'pack-typing']) {
  byId(id).addEventListener('change', () => {
    preview();
    checkPack();
  });
}
byId('prepare').addEventListener('click', preparePack);
byId('cancel-pack').addEventListener('click', () => packDownload?.controller.abort());
byId('allow-azure').addEventListener('click', toggleAzure);
byId('save').addEventListener('click', saveOptions);
byId('closeBtn').addEventListener('click', closeSettings);
document.addEventListener('keydown', (event) => {
  // Let the native search control clear itself before Escape closes settings.
  if (event.key === 'Escape' && event.target.id === 'offline-search' && event.target.value) return;
  if (event.key === 'Escape' && !event.defaultPrevented) closeSettings();
  if ((event.ctrlKey || event.metaKey) && event.key === 's') {
    event.preventDefault();
    if (!byId('save').disabled) saveOptions();
  }
});
window.addEventListener('beforeunload', (event) => {
  if (dirty) {
    event.preventDefault();
    event.returnValue = true;
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  for (const keys of area === 'sync' ? Object.values(SHARED_FIELDS) : []) {
    if (!keys.some((key) => changes[key]) || sharedEdited(keys)) continue;
    for (const key of keys) {
      if (changes[key]) byId(key)[isSwitch(key) ? 'checked' : 'value'] = changes[key].newValue ?? CONTENT_DEFAULTS[key];
    }
    rememberShared(keys);
    preview();
    if (changes.targetLanguage) {
      checkPack();
      renderOffline();
    }
  }
  if (area === 'session' && changes.currentChannel) channelHint();
  if (area === 'session' && changes.settingsPage?.newValue) showRequested(changes.settingsPage.newValue);
  if (area === 'local' && changes.offlinePacks) {
    const saved = changes.offlinePacks.newValue;
    const next = packCodes.filter((code) => Array.isArray(saved) && saved.includes(code));
    if (String(next) !== String(offlinePacks)) {
      offlinePacks = next;
      renderOffline();
      preview();
    }
  }
  if (area === 'local' && (changes.usage || changes.providerUsage) && activePage === 'usage') {
    updateUsage().catch(() => showStatus('Could not update usage.', 'error'));
  }
});
restoreOptions();
