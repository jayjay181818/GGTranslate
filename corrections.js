// Click a translation to correct it. The panel belongs to the page body, because
// Twitch removes chat rows while someone may still be typing.
const corrections = new WeakMap();
let correctionPanel;
// Chrome can't translate this once it applies.
const UPDATED = t('GGTranslate was updated. Refresh this tab first.');

// Something typed into it stays, unless the person closes it.
const edited = () => correctionPanel?.querySelector('textarea').value !== correctionPanel?.dataset.translation;
function closeCorrection(keepEdited = false) {
  if (!correctionPanel || (keepEdited && edited())) return;
  correctionPanel.remove();
  correctionPanel = undefined;
}

function openCorrection(span) {
  const { text, translation } = corrections.get(span);
  closeCorrection();
  const make = (tag, className, content = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  };
  const panel = correctionPanel = make('div', 'ggtranslate-correction');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', t('Correct this translation'));
  const input = make('textarea', '');
  panel.dataset.translation = input.value = translation;
  input.dir = 'auto';
  input.rows = 2;
  input.maxLength = 500;
  input.setAttribute('aria-label', t('Correct translation'));
  const note = make('small', '', t('Used whenever this exact message appears. Saved in your chat dictionary.'));
  note.setAttribute('role', 'status');
  const save = make('button', 'gg-save', t('Save'));
  const cancel = make('button', '', t('Cancel'));
  save.type = cancel.type = 'button';
  const buttons = make('div', 'gg-buttons');
  buttons.append(cancel, save);
  const message = make('p', '', text);
  message.dir = 'auto';
  panel.append(message, input, note, buttons);

  const fail = (message) => {
    note.textContent = message;
    note.className = 'gg-error';
    save.disabled = false;
  };
  const submit = () => {
    if (save.disabled) return;
    if (!chrome.runtime?.id) return fail(UPDATED);
    save.disabled = true;
    // Read the saved copy again, since settings may have changed since this page loaded.
    chrome.storage.sync.get(CONTENT_DEFAULTS, (saved) => {
      if (chrome.runtime.lastError || !saved) return fail(t('Could not read your dictionary. Try again.'));
      const { error, changes } = correctDictionary(saved, text, input.value);
      if (error) return fail(error);
      chrome.storage.sync.set(changes, () => {
        const problem = chrome.runtime.lastError?.message;
        if (!problem) return panel === correctionPanel && closeCorrection();
        fail(/quota_?bytes/i.test(problem) ? t('Your chat dictionary is full. Remove some entries in settings.') : t('Could not save. Try again.'));
      });
    });
  };
  save.addEventListener('click', submit);
  cancel.addEventListener('click', () => closeCorrection());
  panel.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') closeCorrection();
    else if (event.key === 'Enter' && event.target === input && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  });
  // Keep typing and clicks away from Twitch's own shortcuts.
  for (const type of ['keydown', 'keypress', 'keyup', 'click', 'mousedown', 'paste']) {
    panel.addEventListener(type, (event) => event.stopPropagation());
  }

  document.body.appendChild(panel);
  const at = span.getBoundingClientRect();
  const { width, height } = panel.getBoundingClientRect();
  panel.style.left = Math.max(8, Math.min(at.left, innerWidth - width - 8)) + 'px';
  panel.style.top = Math.max(8, at.bottom + height + 14 > innerHeight ? at.top - height - 6 : at.bottom + 6) + 'px';
  input.focus();
  input.select();
}

document.addEventListener('pointerdown', (event) => {
  if (!correctionPanel?.contains(event.target)) closeCorrection(true);
}, true);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !correctionPanel?.contains(event.target)) closeCorrection(true);
}, true);

document.addEventListener('click', (event) => {
  const span = event.target?.closest?.('.pink-translation');
  // Someone selecting text to copy it does not want an editor.
  if (!corrections.has(span) || event.target.closest('.gg-google') || !getSelection().isCollapsed) return;
  event.preventDefault();
  event.stopPropagation();
  openCorrection(span);
}, true);
