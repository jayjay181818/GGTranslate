// The stream's chat, and the demonstrations under it. The first lines are in the page itself.

// Everyone who can join, from the page's list of languages.
const PEOPLE = [...$('names').children].map((item) => {
  const said = item.querySelector('bdi');
  return { code: said.lang, language: item.querySelector('b').textContent, name: item.dataset.name, text: said.textContent, meaning: item.querySelector('i').textContent };
});
const CHEERS = {
  ja: ['ナイス！', 'Nice!'], ko: ['대박!', 'Awesome!'], zh: ['厉害！', 'Impressive!'], es: ['¡Vamos!', 'Let’s go!'], pt: ['Boa!', 'Nice one!'],
  fr: ['Trop fort !', 'So good!'], de: ['Stark!', 'Great!'], it: ['Grande!', 'Great!'], ru: ['Круто!', 'Cool!'], uk: ['Круто!', 'Cool!'],
  pl: ['Brawo!', 'Well done!'], tr: ['Harika!', 'Great!'], th: ['สุดยอด!', 'Awesome!'], vi: ['Đỉnh!', 'Awesome!'], id: ['Mantap!', 'Awesome!'],
  sv: ['Snyggt!', 'Nice!'], fi: ['Hienoa!', 'Great!'], el: ['Μπράβο!', 'Well done!'], nl: ['Lekker!', 'Nice!'], en: ['POG', '']
};
const LAUGHS = {
  es: ['jajajaja', 'hahaha'], ko: ['ㅋㅋㅋㅋ', 'lol'], th: ['5555', 'hahaha'], ja: ['草', 'lol'],
  pt: ['kkkkk', 'hahaha'], fr: ['mdr', 'lol'], ru: ['хахаха', 'hahaha'], en: ['oof', '']
};
const NAME_COLOURS = ['#ff9d5c', '#5cd6a9', '#7fb2ff', '#f7d154', '#c2a5ff', '#6fd3e8', '#ff8f8f'];

const isOn = (button) => button.getAttribute('aria-pressed') === 'true';
const setOn = (button, on) => button.setAttribute('aria-pressed', on);
// Buttons where one choice is on at a time.
const choices = (selector, change) => all(selector).forEach((button) => button.addEventListener('click', () => {
  all(selector).forEach((other) => setOn(other, other === button));
  change(button.dataset);
}));

// Lets a line of chat show its translation the way the extension does.
function ready(line) {
  const name = line.querySelector('b');
  const said = line.querySelector('bdi');
  name.style.color = NAME_COLOURS[[...name.textContent].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % NAME_COLOURS.length];
  line.meaning ??= line.dataset.meaning ?? line.querySelector('em')?.textContent ?? '';
  line.show = (words, pop) => {
    line.querySelector('.tr')?.remove();
    line.classList.toggle('done', !!words);
    if (!words) return;
    const translation = make('span', '', pop && !calm ? 'tr pop' : 'tr');
    const badge = make('span', '', 'badge');
    badge.append(flagIcon(said.lang), said.lang.toUpperCase());
    translation.append(badge, make('em', words));
    line.append(' ', translation);
  };
  if (line.querySelector('em')) line.show(line.meaning);
  return line;
}
function newLine(code, text, meaning, name) {
  const line = make('li');
  const said = make('bdi', text);
  said.lang = code;
  line.append(make('b', name), ': ', said);
  line.meaning = meaning;
  return ready(line);
}
const waitThenShow = (line, wait) => setTimeout(() => line.show(line.meaning, true), wait);

all('.lines li').forEach(ready);
const met = new Set(all('#lines bdi').map((said) => said.lang));

// The message comes first, and its translation pops in a moment later.
function post(person, text, meaning, wait = 620) {
  const line = newLine(person.code, text, meaning, person.name);
  $('lines').append(line);
  if ($('lines').children.length > 40) $('lines').firstElementChild.remove();
  waitThenShow(line, wait);
}
function join(person) {
  met.add(person.code);
  $('met').textContent = `${met.size} of ${PEOPLE.length} languages`;
  post(person, person.text, person.meaning);
}
// Only people who have joined can cheer or laugh, so the crowd grows with every flag.
function crowd(words, count) {
  const here = PEOPLE.filter(({ code }) => met.has(code) && words[code]).sort(() => Math.random() - .5).slice(0, count);
  here.forEach((person, i) => setTimeout(() => post(person, ...words[person.code], 420 + Math.random() * 400), i * 105));
}

choices('[data-layout]', ({ layout }) => $('chat').classList.toggle('below', layout === 'below'));
all('[data-off]').forEach((button) => button.addEventListener('click', () => {
  setOn(button, !isOn(button));
  $('chat').classList.toggle(button.dataset.off, !isOn(button));
}));

// Skips what you can read.
all('[data-know]').forEach((button) => button.addEventListener('click', () => {
  setOn(button, !isOn(button));
  const line = $('skip').querySelector(`[lang=${button.dataset.know}]`).closest('li');
  line.show(isOn(button) ? '' : line.meaning, true);
}));

// Click to correct. Afterwards someone else says the same thing, and gets the new version.
{
  const editor = $('editor');
  const input = $('better');
  const first = $('fix').firstElementChild;
  const message = first.querySelector('bdi').textContent;
  let version = first.meaning;
  let second;
  const edit = () => {
    editor.hidden = false;
    input.value = version;
    input.focus();
    input.select();
  };
  const close = () => {
    editor.hidden = true;
    first.querySelector('em').focus({ preventScroll: true });
  };
  const showVersion = (line, pop) => {
    line.show(version, pop);
    const words = Object.assign(line.querySelector('em'), { tabIndex: 0, title: 'Click to correct' });
    words.setAttribute('role', 'button');
    words.addEventListener('click', edit);
    words.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      edit();
    });
  };
  showVersion(first);
  $('cancel').addEventListener('click', close);
  editor.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    if (event.key !== 'Enter' || event.shiftKey || event.target !== input || event.isComposing) return;
    event.preventDefault();
    editor.requestSubmit();
  });
  editor.addEventListener('submit', (event) => {
    event.preventDefault();
    version = input.value.trim() || version;
    showVersion(first, true);
    close();
    second?.remove();
    const line = second = newLine('ko', message, version, 'minjun_s');
    setTimeout(() => { if (line === second) $('fix').append(line); }, 700);
    setTimeout(() => showVersion(line, true), 1200);
  });
}

// Write back.
{
  const MINE = $('typed').textContent;
  const THEIRS = { ja: $('typed-out').textContent, es: '¡Hola a todos, qué buen directo el de hoy!', ko: '여러분 안녕하세요, 오늘 방송 최고예요!' };
  let to = 'ja';
  let used = false;
  const say = (element, code) => Object.assign(element, { lang: code, textContent: THEIRS[code] ?? MINE });
  const show = () => {
    say($('typed-out'), to);
    say($('typed'), used ? to : 'en');
    $('preview').classList.toggle('used', used);
  };
  const use = () => {
    used = true;
    show();
    $('send').focus({ preventScroll: true });
  };
  choices('[data-to]', (chosen) => { to = chosen.to; show(); });
  $('use').addEventListener('click', use);
  $('send').addEventListener('click', () => {
    const line = newLine($('typed').lang, $('typed').textContent, '', 'you');
    if (!calm) line.classList.add('pop');
    $('sent').append(line);
    if ($('sent').children.length > 3) $('sent').firstElementChild.remove();
    used = false;
    show();
  });
}
