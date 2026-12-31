// One searchable list of languages for the toolbar, the settings page and Twitch.
let languageList;

function closeLanguages(focus = true) {
  if (!languageList) return;
  const { panel, anchor, outside } = languageList;
  languageList = undefined;
  document.removeEventListener('pointerdown', outside, true);
  removeEventListener('resize', closeLanguages);
  panel.remove();
  anchor.setAttribute('aria-expanded', 'false');
  if (focus === true && anchor.isConnected) anchor.focus();
}

// Other words people search for.
const ALSO_KNOWN = { az: 'azeri', zh: 'mandarin zh-cn zh-hans', 'zh-Hant': 'mandarin cantonese taiwan hong kong zh-tw zh-hk' };

// Each choice is { code, name, disabled }. A choice without a code comes first,
// such as "Auto-detect" or "Channel’s language".
function openLanguages({ anchor, label, choices, value, pick }) {
  if (languageList?.anchor === anchor) return closeLanguages();
  closeLanguages(false);
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const panel = make('div', 'gg-languages');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', label);
  const search = make('input', 'gg-search');
  search.type = 'text';
  search.placeholder = t('Search languages');
  search.autocomplete = 'off';
  search.spellcheck = false;
  const list = make('div', 'gg-list');
  list.id = 'gg-language-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  for (const [name, text] of Object.entries({ role: 'combobox', 'aria-expanded': 'true', 'aria-controls': list.id, 'aria-autocomplete': 'list', 'aria-label': t('Search languages') })) {
    search.setAttribute(name, text);
  }
  const empty = make('p', 'gg-empty', t('No matching language.'));
  empty.setAttribute('role', 'status');
  empty.hidden = true;

  const rows = choices.map(({ code, name, note, disabled }) => {
    const row = make('div', code ? 'gg-choice' : 'gg-choice gg-auto');
    row.id = 'gg-language-' + (code || 'auto');
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(code === value));
    if (disabled) row.setAttribute('aria-disabled', 'true');
    const text = make('span', 'gg-names');
    text.append(make('span', 'gg-name', name));
    let native = note || '';
    if (code) {
      const local = nativeName(code);
      native = local.charAt(0).toLocaleUpperCase(code) + local.slice(1);
    }
    if (native && native !== name) {
      const second = make('bdi', 'gg-native', native);
      if (code) second.lang = code;
      text.append(second);
    }
    row.append(flagIcon(code), text);
    list.append(row);
    return { row, code, disabled, keys: searchKey(`${name} ${native} ${ALSO_KNOWN[code] || ''}`) };
  });

  let shown = rows, active;
  const activate = (entry) => {
    active?.row.classList.remove('gg-active');
    active = entry;
    if (!entry) return search.removeAttribute('aria-activedescendant');
    entry.row.classList.add('gg-active');
    search.setAttribute('aria-activedescendant', entry.row.id);
    entry.row.scrollIntoView({ block: 'nearest' });
  };
  const choose = (entry) => {
    if (!entry || entry.disabled) return;
    closeLanguages();
    if (entry.code !== value) pick(entry.code);
  };
  const filter = () => {
    const query = searchKey(search.value);
    const exact = rows.find((entry) => entry.code && entry.code === (query === 'nb' ? 'no' : query));
    shown = rows.filter((entry) => !query || entry === exact || entry.keys.includes(query));
    // Someone typing a code such as "de" wants German before Swedish.
    for (const entry of rows) {
      entry.row.hidden = !shown.includes(entry);
      entry.row.style.order = entry === exact ? '-1' : '';
    }
    if (exact) shown = [exact, ...shown.filter((entry) => entry !== exact)];
    empty.hidden = shown.length > 0;
    activate(query ? shown.find((entry) => !entry.disabled) : rows.find((entry) => entry.code === value) || rows[0]);
  };
  const step = (by) => {
    let index = shown.indexOf(active);
    do index += by; while (shown[index]?.disabled);
    if (shown[index]) activate(shown[index]);
  };
  // The nearest choice in the next line up or down. The first one can fill a line.
  const leap = (down) => {
    if (!active) return;
    const { offsetTop: top, offsetLeft: left } = active.row;
    const [next] = shown.filter(({ row, disabled }) => !disabled && (down ? row.offsetTop > top : row.offsetTop < top))
      .sort((a, b) => Math.abs(a.row.offsetTop - top) - Math.abs(b.row.offsetTop - top) ||
        Math.abs(a.row.offsetLeft - left) - Math.abs(b.row.offsetLeft - left));
    if (next) activate(next);
  };

  search.addEventListener('input', filter);
  panel.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.isComposing) return;
    // Search results go left to right and then down, so step through all of them.
    const searching = search.value.trim() !== '';
    if (event.key === 'Escape') closeLanguages();
    else if (event.key === 'Enter') choose(active);
    else if (event.key === 'Tab') closeLanguages();
    else if (['ArrowDown', 'ArrowUp'].includes(event.key)) searching ? step(event.key === 'ArrowDown' ? 1 : -1) : leap(event.key === 'ArrowDown');
    else if (!search.value && ['ArrowRight', 'ArrowLeft'].includes(event.key)) step(event.key === 'ArrowRight' ? 1 : -1);
    else return;
    event.preventDefault();
  });
  list.addEventListener('click', (event) => choose(rows.find(({ row }) => row.contains(event.target))));
  // Keep typing and clicks away from Twitch's own shortcuts.
  for (const type of ['keypress', 'keyup', 'click', 'mousedown', 'paste']) panel.addEventListener(type, (event) => event.stopPropagation());
  // Clicking a language must not take the caret out of the search box.
  list.addEventListener('mousedown', (event) => event.preventDefault());

  panel.append(search, list, empty);
  document.body.append(panel);
  const at = anchor.getBoundingClientRect();
  const { width, height } = panel.getBoundingClientRect();
  const below = at.bottom + height + 14 <= innerHeight;
  const above = at.top - height - 6;
  panel.style.left = Math.max(8, Math.min(at.right - width, innerWidth - width - 8)) + 'px';
  panel.style.top = (below ? at.bottom + 6 : above >= 8 ? above : Math.max(8, innerHeight - height - 8)) + 'px';
  anchor.setAttribute('aria-expanded', 'true');
  const outside = (event) => {
    if (!panel.contains(event.target) && !anchor.contains(event.target)) closeLanguages(false);
  };
  languageList = { panel, anchor, outside };
  document.addEventListener('pointerdown', outside, true);
  addEventListener('resize', closeLanguages);
  filter();
  search.focus({ preventScroll: true });
}

// The settings page and toolbar keep their <select>, which still holds the value.
// A button in front of it shows the flag and opens the list.
const pickers = new Map();
function addPicker(select, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'gg-pick';
  button.id = select.id + '-button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  select.before(button);
  select.classList.add('gg-value');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  pickers.set(select, { button, label });
  button.addEventListener('click', () => openLanguages({
    anchor: button, label, value: select.value,
    choices: [...select.options].map((option) => ({ code: option.value, name: option.text, note: option.dataset.note, disabled: option.disabled })),
    pick(code) {
      select.value = code;
      for (const type of ['input', 'change']) select.dispatchEvent(new Event(type, { bubbles: true }));
      showPicked();
    }
  }));
}

// Scripts also set these values directly, which raises no event.
function showPicked() {
  for (const [select, { button, label }] of pickers) {
    const option = select.selectedOptions[0];
    if (button.dataset.code === select.value && button.dataset.name === option?.text) continue;
    button.dataset.code = select.value;
    button.dataset.name = option?.text || '';
    const name = document.createElement('span');
    name.textContent = button.dataset.name;
    button.replaceChildren(flagIcon(select.value), name);
    button.setAttribute('aria-label', `${label}: ${button.dataset.name}`);
  }
}
