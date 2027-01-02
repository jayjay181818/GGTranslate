// Standalone settings page. No form data or control messages pass through Twitch.
const all = (selector) => [...document.querySelectorAll(selector)];
const browserCapable = !!globalThis.Translator && !!chrome.offscreen;
const unavailable = (engine) => engine === 'browser' ? !browserCapable : engine === 'offline' && !chrome.offscreen;
const packNames = { ...Object.fromEntries(languageChoices()), hbs: t('Bosnian, Croatian and Serbian'), zh: t('Chinese (Simplified)') };
const packCodes = Object.keys(OFFLINE_PACKS).sort((a, b) => packNames[a].localeCompare(packNames[b], UI_LANGUAGE));
const packSources = Object.keys(LANGUAGES).filter((code) => Object.hasOwn(OFFLINE_PACKS, offlinePackFor(code)));
const labels = {
  browser: t('Prepared language packs'), offline: t('$1 languages into English', packSources.length), gtx: t('Unofficial Google endpoint'), official: 'Cloud Translation v2',
  azure: 'Microsoft Translator', local: t('This computer'), deepl: t('Via a local helper')
};
const serverField = () => completeLocalUrl(byId('localUrl').value);
const blockedHere = (engine) => byId('offlineOnly').checked && !staysOnDevice(engine, serverField());
const notAgreed = (engine) => isOnline(engine) && onlineAllowed !== true;
let currentChannel = '';
let dirty = false;
let saving = false;
let loaded = false;
let activePage = 'translation';
let diagnosticTimer;
let packCheck = 0;
let packDownload;
let browserPairs = [];
let offlinePacks = [];
let offlineDownload;
let showAgreement = false;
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
  byId('status').textContent = kind === 'error' ? t('Check settings') : text;
  byId('notice').hidden = kind !== 'error';
  byId('notice').textContent = kind === 'error' ? text : '';
}

// There is something to save only while a field differs from what was saved.
function updateSave() {
  dirty = editedFields().length > 0;
  byId('save').disabled = !dirty || saving;
}

function changed() {
  updateSave();
  sampleRevision++;
  byId('sample-feedback').textContent = '';
  showStatus(dirty ? t('Unsaved changes') : '');
  preview();
  updateTestButtons();
}

// One button that changes a setting also saves it, unless other changes here still wait for Save.
async function applyNow(change) {
  const alone = !editedFields().length;
  change();
  changed();
  if (alone) await saveOptions();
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
  // Stay on the same arrow, so the engine can be moved again.
  const [up, down] = byId('ranks').children[focused].querySelectorAll('.move');
  const [same, other] = delta < 0 ? [up, down] : [down, up];
  (same.disabled ? other : same).focus();
}

function renderOrder(backup = byId('busyEngine').value) {
  const ranks = byId('ranks');
  renderConsent();
  ranks.replaceChildren();
  if (!order.length) ranks.append(element('div', t('Choose an engine below to start translating.'), 'row muted'));
  order.forEach((engine, index) => {
    const row = element('div', undefined, 'row');
    const name = element('div', undefined, 'name');
    const label = ENGINE_NAMES[engine];
    const blocked = blockedHere(engine);
    const place = engine === 'local' && isNetworkServer(serverField()) ? serverHost(serverField()) : labels[engine];
    const hint = blocked ? t('Blocked by Local only') : notAgreed(engine) ? (onlineAllowed === false ? t('Online translation is off') : t('Needs your agreement')) : unavailable(engine) ? t('Unavailable in this browser') : place;
    name.append(button(label, t('Configure $1', label), () => openEngine(engine)), element('small', hint));
    const controls = element('div', undefined, 'buttons');
    const up = button('↑', t('Move $1 up', label), () => moveEngine(index, -1), 'move');
    const down = button('↓', t('Move $1 down', label), () => moveEngine(index, 1), 'move');
    up.disabled = index === 0;
    down.disabled = index === order.length - 1;
    controls.append(up, down, button(t('Remove'), t('Remove $1', label), () => {
      order.splice(index, 1);
      renderOrder();
      changed();
      byId('add-choice').focus();
    }));
    row.append(element('span', String(index + 1), 'number'), name, controls);
    ranks.append(row);
  });
  const available = Object.keys(ENGINE_NAMES).filter((engine) => !order.includes(engine));
  // Moving a panel takes the cursor out of its fields, so only do it when the order changed.
  const providers = document.querySelector('.providers');
  const wanted = [...order, ...available].map((engine) => byId('config-' + engine));
  if (wanted.some((panel, index) => providers.children[index] !== panel)) providers.append(...wanted);
  const select = byId('add-choice');
  select.replaceChildren();
  for (const engine of available) {
    const missing = unavailable(engine);
    const option = new Option(missing ? t('$1 · unavailable', ENGINE_NAMES[engine]) : ENGINE_NAMES[engine], engine);
    option.disabled = missing;
    select.add(option);
  }
  if (!available.length) select.add(new Option(t('All engines selected'), ''));
  byId('add-engine').disabled = !select.value || select.selectedOptions[0]?.disabled;
  const busy = byId('busyEngine');
  busy.replaceChildren(new Option(t('Off'), ''));
  for (const engine of order) {
    if (backupFits(order, engine) && !unavailable(engine)) busy.add(new Option(ENGINE_NAMES[engine], engine));
  }
  busy.disabled = busy.options.length === 1;
  busy.value = [...busy.options].some((opt) => opt.value === backup) ? backup : '';
  byId('busy-help').textContent = busy.disabled ?
    t('To use this, add another engine after Free Google or after one that works on this device.') :
    t('In busy chat, messages that would wait too long for an earlier engine go to this one. If it’s an online service, they are sent online and can use paid quota. Local only and limits still apply. This choice stays on this device.');
}

// What an engine still needs before it can translate, or nothing.
function engineNote(engine) {
  const name = ENGINE_NAMES[engine];
  const key = { official: 'apiKey', azure: 'azureApiKey' }[engine];
  if (notAgreed(engine)) return onlineAllowed === false ? t('$1 (off)', name) : t('$1 (needs your agreement)', name);
  if (key && !byId(key).value.trim()) return t('$1 (needs key)', name);
  if (engine === 'deepl' && !byId('relayEnabled').checked) return t('$1 (off)', name);
  if (engine === 'offline' && !offlinePacks.length) return t('$1 (needs download)', name);
  return engine === 'browser' && !preparedFor(byId('targetLanguage').value) ? t('$1 (needs a language)', name) : '';
}
const preparedFor = (target) => browserPairs.some((pair) => pair.endsWith(':' + target));

// Getting a language ready doesn't change which engine goes first. Offer that beside it.
const PACK_ENGINES = ['browser', 'offline'];
function renderFirst() {
  const target = byId('targetLanguage').value;
  const ready = { browser: preparedFor(target), offline: target === 'en' && offlinePacks.length > 0 };
  for (const engine of PACK_ENGINES) {
    const place = order.indexOf(engine);
    // Another engine with packs in front of it only takes the languages it has.
    const early = place >= 0 && order.slice(0, place).every((other) => PACK_ENGINES.includes(other));
    byId(engine + '-first').hidden = !ready[engine] || unavailable(engine) || early;
  }
}

function useFirst(engine) {
  return applyNow(() => {
    order = [engine, ...order.filter((other) => other !== engine)];
    renderOrder();
    openEngine(engine, 'nearest');
  });
}

function preview() {
  const target = byId('targetLanguage').value;
  const read = baseLanguage(target);
  const offline = byId('offlineOnly').checked;
  const route = order.filter((e) => !blockedHere(e) && !unavailable(e) &&
    (e !== 'offline' || target === 'en'));
  const notes = route.map(engineNote);
  byId('route').textContent = route.map((e, index) => notes[index] || ENGINE_NAMES[e]).join(' → ') || t('No available engine selected');
  const missing = byId('offline-warning');
  missing.hidden = notes.includes('') || !byId('enabled').checked;
  missing.textContent = route.length ? t('No engine can translate yet. The notes above say what each one needs.') : offline ? t('Local only will block every selected engine here. Add Offline packs, a supported on-device translator or a Local LLM on this computer.') : t('Add a supported engine to translate messages.');
  byId('color-value').textContent = byId('color').value.toUpperCase();
  const result = byId('preview-result');
  const below = byId('layout').value === 'below', original = byId('showOriginal').checked;
  result.style.color = byId('color').value;
  result.className = 'pink-translation' + (below ? ' gg-below' : '');
  byId('preview-line').className = original ? '' : 'gg-only-line';
  result.textContent = (below || !original ? SAMPLES[read] : `(${SAMPLES[read]})`) +
    (byId('showEngine').checked && route.length ? ' · ' + ENGINE_NAMES[route[0]] : '');
  if (byId('languageBadge').checked) {
    const badge = element('span', undefined, 'gg-language');
    const source = target === 'ja' ? 'en' : 'ja';
    badge.append(flagIcon(source), languageCode(source));
    result.prepend(badge);
  }
  byId('target-note').hidden = target !== 'nn';
  byId('compose-note').hidden = !byId('composeEnabled').checked;
  result.hidden = !byId('enabled').checked || !route.length;
  document.querySelector('.sample p span').textContent = target === 'ja' ? 'Hello everyone' : 'こんにちは！';
  byId('latin-help').textContent = target === 'en' ? t('Include phrases like “hola amigos”. Likely English and single words are skipped on this device. An unclear message can still be sent to your engine.') :
    t('Latin text is also checked for English when your target is not English.');
  byId('detectLatin').disabled = target !== 'en';
  byId('cost-warning').hidden = Number(byId('officialMonthlyLimit').value) <= FREE_TIER_CHARS;
  byId('prompt-field').hidden = byId('localPreset').value !== 'chat';
  byId('gemma-help').hidden = !byId('prompt-field').hidden;
  byId('restore-prompt').disabled = byId('localPrompt').value.trim() === DEFAULT_PROMPT;
  byId('dictionary-help').textContent = byId('slangTarget').value === target ? t('Write one phrase = translation per line. You can also click a translation in chat to correct it.') :
    t('The dictionary is paused because its language differs from your target.');
  byId('channel-toggle').checked = allowedChannel({ channelMode: byId('channelMode').value, channels: byId('channels').value }, currentChannel);
  const skipped = parseNames(byId('skippedLanguages').value);
  const list = [...skipped].map(languageName).filter(Boolean);
  byId('skip-summary').textContent = list.length > 2 ? t('$1 selected', list.length) : list.join(', ') || t('None selected');
  for (const source of [byId('pack-source'), byId('test-source')]) {
    for (const opt of source.options) opt.disabled = opt.value === read;
    if (source.value === read) source.value = target === 'ja' ? 'en' : 'ja';
  }
  renderFirst();
  document.querySelector('.pair-target').textContent = '→ ' + targetName(target);
  byId('pack-typing-text').textContent = t('Also prepare $1 → $2, for what I type', targetName(target), languageName(byId('pack-source').value));
  showPicked();
}

function fillLanguages() {
  for (const [code, name] of languageChoices()) {
    for (const id of ['test-source', 'pack-source']) byId(id).add(new Option(name, code));
    const check = element('input');
    check.type = 'checkbox';
    check.value = code;
    const label = element('label');
    label.append(check, flagIcon(code), name);
    byId('language-list').append(label);
  }
  for (const [code, name] of targetChoices()) {
    for (const id of ['targetLanguage', 'composeLanguage', 'slangTarget']) byId(id).add(new Option(name, code));
  }
  byId('test-source').value = 'ja';
  byId('pack-source').value = 'ja';
  for (const [id, label] of [['targetLanguage', t('Translate into')], ['composeLanguage', t('Translate what I type into')],
    ['slangTarget', t('Dictionary language')], ['pack-source', t('Translate from')], ['test-source', t('Test language')]]) addPicker(byId(id), label);
}

async function channelHint() {
  const { currentChannel: current } = await chrome.storage.session.get('currentChannel');
  currentChannel = current || '';
  byId('current-channel').hidden = !currentChannel;
  byId('current-login').textContent = t('Translate #$1', currentChannel);
  preview();
}

function setCurrentChannel() {
  byId('channels').value = channelRule({ channelMode: byId('channelMode').value, channels: byId('channels').value },
    currentChannel, byId('channel-toggle').checked);
}

async function checkSample() {
  const id = ++sampleRevision;
  const show = (text) => {
    if (id === sampleRevision) byId('sample-feedback').textContent = text;
  };
  const text = byId('sample-text').value.trim().normalize('NFC').replace(/\s+/g, ' ');
  if (!text) return show(t('Enter a message first.'));
  const prefs = Object.fromEntries(Object.entries(CONTENT_DEFAULTS).filter(([key]) => byId(key)).map(([key, value]) =>
    [key, typeof value === 'boolean' ? byId(key).checked : byId(key).value]));
  if (!prefs.enabled) return show(t('Translation is switched off.'));
  if (currentChannel && !allowedChannel(prefs, currentChannel)) return show(t('This channel is excluded.'));
  const entry = dictionaryEntries(prefs).get(text.toLowerCase());
  const { sourceHints } = await chrome.storage.sync.get('sourceHints');
  const hint = channelSource(sourceHints, currentChannel);
  const plan = entry ? languageHint(text) : planLanguage(text, prefs, hint);
  if (plan === null) {
    if (!chatSample(text)) return show(t('Skipped as a command, link, mention, face or line without words.'));
    if (prefs.targetLanguage === 'en' && !prefs.detectLatin && !FOREIGN_LETTER.test(chatSample(text))) {
      return show(t('Skipped because Detect plain Latin text is off.'));
    }
    return show(t('Skipped because a single plain word is usually a name, an emote or slang.'));
  }
  const source = await resolveLanguage(plan, detectLocally);
  if (source === null) return show(t('Skipped because the language is uncertain.'));
  const label = packNames[source] || source || t('Unknown source');
  if (source === baseLanguage(prefs.targetLanguage)) return show(t('$1 is the target language.', label));
  if (skipLanguage(prefs, source)) return show(t('$1 is in Languages I read.', label));
  if (entry) return show(t('Local dictionary → $1', entry));
  const engines = order.filter((key) => !blockedHere(key) && !notAgreed(key) &&
    !unavailable(key) && (key !== 'browser' || source) &&
    (key !== 'offline' || (prefs.targetLanguage === 'en' && offlinePacks.includes(offlinePackFor(source)))) &&
    (key !== 'local' || byId('localPreset').value !== 'translategemma' || LANGUAGES[source]));
  show(engines.length ? t('$1 · Passes filters. Engine availability and limits still apply.', label) :
    t('$1 · Passes filters, but no selected engine can handle this source here.', label));
}

let modelCheck;
function resetModels() {
  modelCheck?.abort();
  modelCheck = undefined;
  byId('list-models').disabled = false;
  byId('model-choice').hidden = true;
  byId('local-models').replaceChildren();
  byId('model-result').textContent = t('Checks the local model list without sending a message.');
}

function useLocalServer(port) {
  resetModels();
  byId('localUrl').value = `http://127.0.0.1:${port}/v1/chat/completions`;
  byId('localModel').value = '';
  byId('localPreset').value = 'chat';
  byId('model-result').textContent = t('Check the server to choose a model or enter its identifier above.');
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
    result.textContent = t('Enter an http:// address on this computer or your own network first.');
    return;
  }
  if (blockedHere('local')) {
    result.textContent = t('Local only allows a server on this computer only.');
    return;
  }
  const access = requestServer(url);
  const controller = modelCheck = new AbortController();
  let timer;
  result.textContent = isNetworkServer(url) ? t('If your browser asks, allow access to $1.', serverHost(url)) : t('Checking local server…');
  byId('list-models').disabled = true;
  try {
    const allowed = await access;
    if (controller !== modelCheck) return;
    if (!allowed) {
      result.textContent = t('Allow access to $1 to use this server.', serverHost(url));
      return;
    }
    result.textContent = t('Checking server…');
    timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(new URL('/v1/models', url), {
      signal: controller.signal, redirect: 'error', cache: 'no-store', credentials: 'omit'
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    // Reading the list doesn't tell a server that an extension is asking, but translating does,
    // and Ollama refuses extensions unless it was set up for them. An empty request finds out
    // without sending any chat.
    const answer = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      signal: controller.signal, redirect: 'manual', cache: 'no-store', credentials: 'omit'
    }).catch(() => null);
    if (controller !== modelCheck) return;
    if (answer?.status === 403) {
      result.replaceChildren(t('Connected, but this server refuses browser extensions. If it is Ollama, add this environment variable and start Ollama again:'),
        element('code', `OLLAMA_ORIGINS=chrome-extension://${chrome.runtime.id}`));
      return;
    }
    const models = data.data.map((row) => row?.id).filter((id) => typeof id === 'string' && id.trim());
    if (!models.length) {
      result.textContent = t('Connected. No models were listed.');
      return;
    }
    const select = byId('local-models');
    select.add(new Option(t('Choose a model'), ''));
    for (const model of new Set(models)) select.add(new Option(model, model));
    byId('model-choice').hidden = false;
    result.textContent = t('Connected. Choose a chat model, save and use the greeting test to verify translation.');
  } catch {
    if (controller === modelCheck) result.textContent = isNetworkServer(url) ?
      t('Could not read /v1/models. Check that the server is running and accepts connections from your network.') :
      t('Could not read /v1/models. Check that the server is running or enter a model identifier manually.');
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

// What someone types goes the other way, which the browser counts as another pair. A Chinese
// channel can write in either of two ways, and each is a pair of its own.
function packPairs() {
  const [from, to] = [byId('pack-source').value, byId('targetLanguage').value];
  const back = from === 'zh' ? ['zh', 'zh-Hant'] : [from];
  return [[from, to], ...(byId('pack-typing').checked ? back.map((written) => [baseLanguage(to), written]) : [])]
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
  const offline = offlineBlocked();
  if (packDownload?.key === key && !offline) return;
  packDownload?.controller.abort();
  packDownload = undefined;
  byId('cancel-pack').hidden = true;
  const id = ++packCheck;
  const text = byId('pack-status');
  const btn = byId('prepare');
  btn.disabled = true;
  const state = byId('browser-state');
  state.textContent = browserCapable ? t('On this device') : t('Unavailable here');
  if (!browserCapable) {
    text.textContent = t('This browser does not provide on-device translation. Use a local model or choose another engine.');
    return;
  }
  try {
    const current = await packState(pairs);
    if (id !== packCheck) return;
    const ready = current === 'available' && pairs.every((pair) => localStorage.getItem(pairKey(pair)) === 'ready');
    const blocked = offline && current !== 'available';
    btn.textContent = current === 'available' && !ready ? t('Use installed pack') : t('Prepare pack');
    btn.disabled = ready || current === 'unavailable' || blocked;
    text.textContent = ready ? t('Ready on this device.') : current === 'unavailable' ? t('This language pair is unavailable.') :
      blocked ? t('Downloads are blocked by Local only.') : current === 'available' ? t('Confirm this installed pack to use it.') : t('A language pack may need to be downloaded.');
    const prepared = browserPairs.map((key) => key.split(':').map(targetName).join(' → '));
    byId('pack-list').textContent = prepared.length ? t('Prepared in this browser · $1', prepared.join(', ')) : '';
  } catch {
    text.textContent = t('Could not check this language pair.');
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
  status.textContent = t('Preparing language pack…');
  try {
    if (offlineBlocked()) {
      if (await packState(pairs) !== 'available') throw new Error('Pack unavailable');
    } else {
      for (const pair of pairs) {
        const model = await Translator.create({
          ...pair,
          signal: controller.signal,
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', ({ loaded }) => {
              if (id === packCheck) status.textContent = t('Preparing language pack · $1%', Math.round(loaded * 100));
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
    status.textContent = controller.signal.aborted ? t('Preparation cancelled.') :
      t('Could not prepare the pack. Check browser support, disk space and connectivity, then retry.');
  } finally {
    if (packDownload?.controller === controller) {
      byId('cancel-pack').hidden = true;
      packDownload = undefined;
    }
  }
}

const offlineBlocked = () => saved.offlineOnly || byId('offlineOnly').checked;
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
    if (BETA_PACKS.has(code)) label.append(element('span', t('Beta'), 'pack-beta'));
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
  empty.textContent = !found && installed ? t('No matching installed packs. Uncheck Installed only to see available languages.') :
    !found ? t('No matching languages. Try another name or clear the search.') : '';
}

function renderOffline() {
  const target = byId('targetLanguage').value;
  byId('offline-state').textContent = unavailable('offline') ? t('Unavailable here') :
    t('$1 of $2 packs installed', offlinePacks.length, packCodes.length);
  for (const [code, { info, action }] of packRows) {
    const name = packNames[code];
    const ready = offlinePacks.includes(code);
    const active = offlineDownload?.code === code;
    const stored = OFFLINE_PACKS[code].reduce((sum, file) => sum + file.size, 0);
    info.className = ready ? 'good' : '';
    info.textContent = active ? offlineDownload.progress : ready ? t('Installed · $1 MB on disk', Math.round(stored / 1e6)) :
      t('$1 MB download', Math.round(packSize(code) / 1e6));
    action.textContent = active ? t('Cancel') : ready ? t('Remove') : t('Download');
    const title = name + (BETA_PACKS.has(code) ? ' ' + t('Beta') : '');
    action.setAttribute('aria-label', active ? t('Cancel $1 download', title) : ready ? t('Remove $1 pack', title) : t('Download $1 pack', title));
    action.disabled = !active && (Boolean(offlineDownload) || (!ready && (offlineBlocked() || unavailable('offline'))));
  }
  const note = byId('offline-note');
  note.textContent = [
    target !== 'en' && t('These packs only translate into English. Your target is $1.', targetName(target)),
    offlineBlocked() && t('Local only blocks new downloads. Installed packs still work.')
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
  // The lock ends with this tab, so access can be given back even if someone closes it.
  await navigator.locks.request(PACK_LOCK, { signal: AbortSignal.timeout(2000) }, () => downloadWith(allowed, code)).catch(() => {
    byId('offline-status').textContent = t('Another settings tab is downloading a pack. Try again when it has finished.');
  });
}

async function downloadWith(allowed, code) {
  const name = code === 'hbs' ? t('$1 shared pack', packNames[code]) : packNames[code];
  const controller = new AbortController();
  const status = byId('offline-status');
  let message;
  let shown;
  offlineDownload = { code, controller, progress: t('Waiting for permission…') };
  renderOffline();
  status.textContent = t('If your browser asks, allow access to storage.googleapis.com.');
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
    // Local only may have been turned on meanwhile, and another tab may have given access back.
    if (offlineBlocked()) controller.abort();
    if (!granted || controller.signal.aborted || !await chrome.permissions.contains(PACK_PERMISSION)) throw new Error('Not allowed');
    offlineDownload.progress = t('Downloading · $1%', 0);
    packRows.get(code).info.textContent = offlineDownload.progress;
    status.textContent = t('Downloading $1. Keep this tab open.', name);
    await downloadPack(code, controller.signal, (part) => {
      const percent = Math.floor(part * 100);
      if (percent === shown) return;
      shown = percent;
      offlineDownload.progress = t('Downloading · $1%', percent);
      packRows.get(code).info.textContent = offlineDownload.progress;
    });
    await savePack(code, true);
    message = order.includes('offline') ? t('$1 is ready.', name) : t('$1 is ready. Add Offline packs to your engine order and save to use it.', name);
  } catch (error) {
    message = controller.signal.aborted ? t('Download cancelled. Finished files are kept.') :
      error.message === 'Not allowed' ? t('Allow access to storage.googleapis.com to download the pack.') :
      error.message === 'Unexpected file' ? t('The downloaded file did not match its checksum, so it was not used. Try again later.') :
        t('Could not download the pack. Check your connection and disk space, then try again.');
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
    finishOffline(code, t('$1 was removed from this device.', packNames[code]));
  } catch {
    byId('offline-status').textContent = t('Could not remove the pack. Try again.');
  }
}

async function azurePermission() {
  const permitted = await chrome.permissions.contains(AZURE_PERMISSION);
  byId('allow-azure').textContent = permitted ? t('Remove access') : t('Allow Azure');
  byId('allow-azure').dataset.granted = String(permitted);
  byId('azure-access').textContent = permitted ? t('Access allowed') : t('Access required before use');
}

async function toggleAzure() {
  try {
    if (byId('allow-azure').dataset.granted === 'true') await chrome.permissions.remove(AZURE_PERMISSION);
    else await chrome.permissions.request(AZURE_PERMISSION);
    await azurePermission();
  } catch {
    byId('azure-access').textContent = t('Permission change failed. Check the extension’s site access.');
  }
}

const METERS = [
  ['gtx', t('Free Google · Last hour'), 'gtxTimestamps', 'gtxHourlyLimit'],
  ['gtx', t('Free Google · Today'), 'gtxDaily', 'gtxDailyLimit'],
  ['official', t('Google Cloud · Today'), 'officialDailyChars', 'officialDailyLimit'],
  ['official', t('Google Cloud · This month'), 'officialMonthlyChars', 'officialMonthlyLimit'],
  ['azure', t('Azure · Today'), 'azureDailyChars', 'azureDailyLimit'],
  ['azure', t('Azure · This month'), 'azureMonthlyChars', 'azureMonthlyLimit'],
  ['deepl', t('DeepL · Total'), 'deeplTotalChars', 'deeplTotalLimit']
];

async function updateUsage() {
  const { usage, providerUsage } = await chrome.storage.local.get(['usage', 'providerUsage']);
  const counts = currentUsage({ ...usage, ...providerUsage });
  const amount = (key) => key === 'gtxTimestamps' ? counts[key].length : counts[key];
  const inUse = METERS.filter(([engine, , key]) => saved.order.split(',').includes(engine) || amount(key) > 0);
  byId('meters').replaceChildren(...inUse.map(([, name, key, cap]) => {
    const used = amount(key);
    const limit = saved[cap];
    const meter = element('div', undefined, 'meter');
    const value = element('div', undefined, 'value');
    const amounts = [used, limit, Math.max(0, limit - used)].map((amount) => amount.toLocaleString());
    value.append(element('strong', name), element('span', !limit ? t('Off') : key.startsWith('gtx') ?
      t('$1 / $2 requests · $3 left', ...amounts) : t('$1 / $2 characters · $3 left', ...amounts), 'muted'));
    const bar = element('progress');
    bar.max = limit || 1;
    bar.value = limit ? used : 0;
    if (limit && used >= limit * 0.8) bar.className = 'high';
    bar.setAttribute('aria-label', name);
    meter.append(value, bar);
    return meter;
  }));
  if (!inUse.length) byId('meters').append(element('p', t('None of your engines has a limit.'), 'row'));
}

function makeDiagnostics() {
  const list = byId('diagnostics');
  list.replaceChildren();
  if (!order.length) list.append(element('p', t('Choose an engine and save before testing.'), 'row'));
  for (const engine of order) {
    const name = ENGINE_NAMES[engine];
    const row = element('div', undefined, 'row');
    row.id = 'test-' + engine;
    const description = element('span');
    description.append(element('strong', name), element('small', t('Checking…'), 'check'), element('small', '', 'history'), element('small', '', 'result'));
    const test = button(t('Test'), t('Test $1', name), () => testEngine(engine));
    test.disabled = true;
    row.append(description, test);
    list.append(row);
  }
}

function updateTestButtons() {
  byId('save-first').hidden = !dirty;
  for (const btn of all('#diagnostics button')) {
    btn.disabled = dirty || btn.dataset.ready !== 'true' || btn.dataset.busy === 'true';
    btn.title = dirty ? t('Save changes before testing') : '';
  }
}

async function refreshDiagnostics() {
  try {
    const [status] = await Promise.all([chrome.runtime.sendMessage({ type: 'engine_status' }), updateUsage()]);
    if (!status || status.error) throw new Error();
    for (const row of all('#diagnostics .row[id]')) {
      const engine = row.id.slice(5);
      const { last, paused, resting, problem } = status[engine];
      const error = engine === 'browser' && !browserCapable ? t('not available in this browser') : problem;
      const summary = row.querySelector('.check');
      const unprepared = engine === 'browser' && !preparedFor(saved.targetLanguage);
      summary.textContent = error || (unprepared ? t('Requires a prepared pair') : t('Configured'));
      summary.className = error || unprepared ? 'check warning' : 'check good';
      row.querySelector('.history').textContent = !last ? '' : last.requests === 1 ?
        t('1 attempt · $1 ms last response · $2', last.ms, last.error || 'OK') :
        t('$1 attempts · $2 ms last response · $3', last.requests, last.ms, last.error || 'OK');
      const btn = row.querySelector('button');
      const retry = paused && engine !== 'gtx';
      btn.textContent = retry ? t('Retry') : t('Test');
      btn.dataset.retry = String(retry);
      btn.dataset.ready = String(!error || (retry && Boolean(resting)));
    }
    updateTestButtons();
  } catch {
    showStatus(t('Could not load diagnostics. Reopen settings to try again.'), 'error');
  }
}

async function testEngine(engine) {
  const row = byId('test-' + engine);
  const btn = row.querySelector('button');
  const result = row.querySelector('.result');
  const source = byId('test-source').value;
  btn.dataset.busy = 'true';
  btn.disabled = true;
  result.textContent = t('Testing…');
  try {
    const response = await chrome.runtime.sendMessage({ type: 'engine_test', engine, source, retry: btn.dataset.retry === 'true' });
    result.textContent = response.success ? `${SAMPLES[source]} → ${response.translation || t('unchanged')} · ${response.ms} ms` :
      response.error || t('Test cancelled or queue full. Try again.');
    if (response.thinks) {
      result.textContent += ' · ' + t('This model thinks before it answers, which is slow for chat. Choose one that doesn’t, such as Hy-MT3-7B.');
    }
  } catch {
    result.textContent = t('Test interrupted. Reopen settings to try again.');
  } finally {
    btn.dataset.busy = 'false';
    await refreshDiagnostics();
  }
}

async function saveOptions() {
  // Locking the form takes the cursor out of it.
  const focused = document.activeElement;
  saving = true;
  updateSave();
  byId('options').disabled = true;
  try {
    const form = readForm();
    await checkElsewhere(form.edited);
    const url = form.settings.localUrl ?? saved.localUrl;
    // Do not wait for an answer here. Local only has to apply straight away.
    const access = (form.local.offlineOnly ?? saved.offlineOnly) || !order.includes('local') ? Promise.resolve(true) : requestServer(url);
    await storeForm(form);
    showStatus(t('Settings saved'), 'good');
    renderConsent();
    makeDiagnostics();
    preview();
    checkPack();
    renderOffline();
    await forgetServers(url).catch(() => {});
    if (!await access) showStatus(t('Saved. Local LLM still needs access to $1.', serverHost(url)), 'error');
    if (activePage === 'usage') await refreshDiagnostics();
  } catch (error) {
    showStatus(error.message, 'error');
  } finally {
    saving = false;
    byId('options').disabled = false;
    updateSave();
    updateTestButtons();
    if (document.activeElement === document.body && focused?.isConnected) focused.focus({ preventScroll: true });
    refreshPage();
  }
}

// The toolbar, a correction in chat, another tab or another computer changed a setting.
async function refreshPage() {
  if (!loaded || saving) return;
  const updated = await refreshForm().catch(() => []);
  if (!updated.length) return;
  const has = (...keys) => keys.some((key) => updated.includes(key));
  if (has('skippedLanguages')) tickSkipped();
  if (has('savedOrder')) renderConsent();
  if (has('order', 'busyEngine', 'onlineAllowed', 'offlineOnly', 'localUrl')) {
    // A backup that didn't fit the last order can fit this one, and is in use again.
    renderOrder(has('order', 'busyEngine') ? saved.busyEngine : undefined);
    if (has('order', 'busyEngine')) rememberShown(['order', 'busyEngine']);
  }
  if (has('order')) {
    makeDiagnostics();
    if (activePage === 'usage') refreshDiagnostics();
  }
  if (has('offlineOnly', 'targetLanguage')) {
    if (offlineBlocked()) offlineDownload?.controller.abort();
    checkPack();
    renderOffline();
  }
  preview();
  updateSave();
  updateTestButtons();
}

function readSkipped() {
  byId('skippedLanguages').value = all('.checks input:checked').map((check) => check.value).join(',');
}

function tickSkipped() {
  const skipped = parseNames(byId('skippedLanguages').value);
  for (const input of all('.checks input, #read-list input')) input.checked = skipped.has(input.value);
}

// The toolbar can ask for one page, once, and for one engine on it.
function showRequested(request = '') {
  const [page, engine] = request.split('/');
  if (!all('nav button').some((tab) => tab.dataset.page === page)) return;
  go(page);
  if (Object.hasOwn(ENGINE_NAMES, engine || '')) openEngine(engine);
  chrome.storage.session.remove('settingsPage').catch(() => {});
}

function openEngine(engine, block = 'start') {
  const detail = byId('config-' + engine);
  detail.open = true;
  detail.scrollIntoView({ block });
  detail.querySelector('summary').focus({ preventScroll: true });
}

function closeSettings() {
  if (dirty && !confirm(t('Discard unsaved changes?'))) return;
  dirty = false;
  window.close();
}

// Stays until the answer is yes, or there is nothing online left to ask about.
const COMPANIES = { gtx: 'Google', official: 'Google', azure: 'Microsoft', deepl: 'DeepL' };
function renderConsent() {
  // An answer counts at once, for the engines already saved as well as the ones being added.
  const companies = [...new Set([...savedOrder.split(','), ...order].map((engine) => COMPANIES[engine]).filter(Boolean))];
  const compact = onlineAllowed === false && !showAgreement;
  byId('consent').hidden = onlineAllowed === true || !companies.length || byId('offlineOnly').checked;
  byId('consent').classList.toggle('compact', compact);
  byId('consent-details').hidden = compact;
  byId('consent-open').hidden = !compact;
  byId('consent-title').textContent = onlineAllowed === false ? t('Online translation is off on this computer') :
    t('Can GGTranslate send chat online to translate it?');
  byId('consent-to').textContent = new Intl.ListFormat(UI_LANGUAGE === 'en' ? 'en-GB' : UI_LANGUAGE).format(companies);
  byId('decline').hidden = onlineAllowed === false;
}

async function answerConsent(allowed) {
  if (allowed) {
    // Another tab may have added a service since this page named them.
    const named = byId('consent-to').textContent;
    await refreshPage();
    renderConsent();
    if (byId('consent-to').textContent !== named) return showStatus(t('The list of services has changed. Read it again before you answer.'), 'error');
  }
  try {
    await chrome.storage.local.set({ onlineAllowed: allowed });
  } catch {
    return showStatus(t('Could not save your answer. Try again.'), 'error');
  }
  onlineAllowed = allowed;
  showAgreement = false;
  showStatus('');
  renderOrder();
  preview();
  showNextStep();
}

// After an answer, point to the packs that keep chat on this computer.
const onDevice = () => browserCapable && order.includes('browser');
// Offline packs only translate into English.
const nextEngine = () => onDevice() ? 'browser' : byId('targetLanguage').value === 'en' ? 'offline' : 'local';
function showNextStep() {
  const next = nextEngine();
  byId('welcome-title').textContent = onlineAllowed ? t('Online translation is on') : t('Chat stays off online services');
  byId('welcome-text').textContent = [
    ...(next === 'browser' ? [
      t('Your browser can also translate on this computer. Pick a language you often see in chat and choose Prepare pack.'),
      onlineAllowed ? t('Until then, and for other languages, messages are sent online.') : t('Other languages are not translated.')
    ] : next === 'local' ? [
      t('Offline packs only translate into English. To translate into $1 on this computer, set up a Local LLM.', targetName(byId('targetLanguage').value))
    ] : [
      t('To translate into English on this computer, download the languages you need under Offline packs. Then choose “$1”.', t('Use $1 first', ENGINE_NAMES.offline)),
      !onlineAllowed && t('For other languages, set up a Local LLM.')
    ]),
    t('Refresh your Twitch tabs when you are done.'),
    t('To keep the GGTranslate button in view, pin it from your browser’s extensions menu.')
  ].filter(Boolean).join(' ');
  byId('welcome').hidden = false;
  byId('welcome-go').textContent = { browser: t('Choose a language'), offline: t('Show offline packs'), local: t('Set up Local LLM') }[next];
  byId('welcome-go').focus();
  // The browser's own languages are a good guess. Nothing is ticked until someone does it.
  const target = baseLanguage(byId('targetLanguage').value);
  const own = [...new Set((navigator.languages || []).map(baseLanguage))].filter((code) => code !== target && Object.hasOwn(LANGUAGES, code));
  byId('read-list').replaceChildren(...own.map((code) => {
    const label = element('label');
    const check = Object.assign(element('input'), { type: 'checkbox', value: code });
    label.append(check, flagIcon(code), languageName(code));
    return label;
  }));
  tickSkipped();
}

// Only the browser's own page can change the keys.
async function showShortcut() {
  const commands = await chrome.commands?.getAll().catch(() => null);
  const command = commands?.find(({ name }) => name === 'toggle-translation');
  byId('shortcut-row').hidden = !command;
  byId('shortcut').textContent = command?.shortcut || t('Not set');
}

async function saveFile() {
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const link = element('a');
  link.href = URL.createObjectURL(new Blob([await settingsFile(chrome.runtime.getManifest().version)], { type: 'application/json' }));
  link.download = `GGTranslate-settings-${day}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

async function loadFile(file) {
  const result = byId('file-result');
  try {
    // Every list at its limit still makes a much smaller file.
    showFile(readSettingsFile(file.size < 1e6 ? await file.text() : ''));
  } catch {
    result.textContent = t('That isn’t a GGTranslate settings file.');
    return;
  }
  tickSkipped();
  renderOrder();
  changed();
  checkPack();
  renderOffline();
  result.textContent = dirty ? t('Loaded. Look through your settings, then choose Save changes.') : t('This file matches the settings you have.');
}

function chooseReadable() {
  go('translation');
  const list = byId('skip-details');
  list.open = true;
  list.scrollIntoView({ block: 'start' });
  list.querySelector('summary').focus({ preventScroll: true });
}

async function restoreOptions() {
  try {
    translatePage();
    byId('version').textContent = 'v' + chrome.runtime.getManifest().version;
    byId('extension-id').textContent = chrome.runtime.id;
    for (const engine of PACK_ENGINES) byId(engine + '-first').textContent = t('Use $1 first', ENGINE_NAMES[engine]);
    fillLanguages();
    makePackList();
    showShortcut();
    await loadForm();
    tickSkipped();
    releasePackAccess();
    await Promise.all([channelHint(), azurePermission(), updateUsage()]);
    renderOrder(saved.busyEngine);
    rememberShown(['busyEngine']);
    makeDiagnostics();
    byId('pack-typing').checked = byId('composeEnabled').checked;
    await listPairs();
    await Promise.all([checkPack(), checkOffline()]);
    preview();
    byId('options').disabled = false;
    loaded = true;
    refreshPage();
    // Ask straight away, whichever way settings were opened.
    const { settingsPage } = await chrome.storage.session.get('settingsPage');
    if (onlineAllowed === undefined && !byId('consent').hidden) go('engines');
    else showRequested(settingsPage);
  } catch {
    showStatus(t('Could not load settings. Close this tab and try again.'), 'error');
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
  openEngine(engine, 'nearest');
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
  if (target.closest('#read-list')) {
    applyNow(() => {
      all('.checks input').find((check) => check.value === target.value).checked = target.checked;
      readSkipped();
    });
    return;
  }
  if (target.id === 'localUrl') resetModels();
  if (['add-choice', 'pack-source', 'pack-typing', 'test-source', 'local-models', 'settings-file'].includes(target.id)) return;
  if (target.closest('.checks')) readSkipped();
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
byId('consent-open').addEventListener('click', () => {
  showAgreement = true;
  renderConsent();
  byId('agree').focus();
});
byId('welcome-go').addEventListener('click', () => openEngine(nextEngine()));
byId('read-more').addEventListener('click', chooseReadable);
byId('change-shortcut').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
window.addEventListener('focus', showShortcut);
byId('save-file').addEventListener('click', saveFile);
byId('load-file').addEventListener('click', () => byId('settings-file').click());
byId('settings-file').addEventListener('change', async ({ target }) => {
  const [file] = target.files;
  if (file) await loadFile(file);
  // Choosing the same file again should load it again.
  target.value = '';
});
for (const engine of PACK_ENGINES) byId(engine + '-first').addEventListener('click', () => useFirst(engine));
byId('check-sample').addEventListener('click', () => checkSample().catch(() => {
  byId('sample-feedback').textContent = t('Could not check filters. Try again.');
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
  if ((event.ctrlKey || event.metaKey) && event.key === 's') {
    event.preventDefault();
    if (!byId('save').disabled) saveOptions();
  }
});
window.addEventListener('beforeunload', (event) => {
  if (dirty || offlineDownload) {
    event.preventDefault();
    event.returnValue = true;
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  const fields = area === 'sync' ? [...Object.keys(DEFAULTS), 'sourceHints'] : area === 'local' ? LOCAL_FIELDS : [];
  if (fields.some((key) => changes[key])) refreshPage();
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
    updateUsage().catch(() => showStatus(t('Could not update usage.'), 'error'));
  }
});
restoreOptions();
