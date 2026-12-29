// Lists every piece of English text in the extension with its key in _locales, for translators and
// tests/text.test.js. Run it to print the list: node scripts/interface-text.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
export const textKey = vm.runInNewContext(`${read('text.js')}; textKey`);

// Names, examples and Google's own legal wording stay as they are.
const UNCHANGED = new Set(['GGTranslate', 'Azure Translator', 'Google Cloud', 'DeepL', 'MoonlitFox', 'RioPlays', 'gg wp', 'Hola amigos', '(Hello!)',
  'TranslateGemma · Ollama', 'channel_one, channel_two', 'Nightbot, StreamElements', 'http://localhost:1234/v1/chat/completions', 'Translated by Google',
  'This service may contain translations powered by Google. Google disclaims all warranties related to the translations, express or implied, including any warranties of accuracy, reliability, and any implied warranties of merchantability, fitness for a particular purpose and noninfringement.']);

const plain = (html) => html.replace(/\s+/g, ' ').replaceAll('&amp;', '&').trim();

function pageText(html) {
  const found = [];
  let rest = html.replace(/<script\b.*?<\/script>/gs, '');
  // The same numbered parts as translateSentence() in text.js.
  rest = rest.replace(/<(\w+)[^>]*\sdata-text\b[^>]*>(.*?)<\/\1>/gs, (_, tag, inner) => {
    let number = 0;
    found.push(plain(inner.replace(/<(\w+)[^>]*>(.*?)<\/\1>/gs, (whole, name, words) => `<${++number}>${words}</${number}>`)));
    return '';
  });
  for (const [, value] of rest.matchAll(/\s(?:aria-label|title|placeholder)="([^"]+)"/g)) found.push(plain(value));
  for (const text of rest.split(/<[^>]*>/)) found.push(plain(text));
  return found;
}

function scriptText(file) {
  const code = read(file);
  // Chrome's translations can't be reached from these, so browser-engine.js translates their errors.
  if (['models.js', 'offline-worker.js'].includes(file)) return [...code.matchAll(/\berror: '([^']+)'/g)].map((match) => match[1]);
  return [...code.matchAll(/(?<![\w.$])t\(\s*'((?:[^'\\]|\\.)*)'/g)].map((match) => match[1].replaceAll("\\'", "'"));
}

/** Every English text, as [key, English, the files it's in]. */
export function interfaceText() {
  const places = new Map();
  for (const file of readdirSync(ROOT).filter((name) => /\.(?:js|html)$/.test(name) && !['text.js', 'models.html'].includes(name))) {
    for (const text of file.endsWith('.js') ? scriptText(file) : pageText(read(file))) {
      if (!/[a-z]/i.test(text) || UNCHANGED.has(text)) continue;
      places.set(text, (places.get(text) || new Set()).add(file));
    }
  }
  return [...places].map(([english, files]) => [textKey(english), english, [...files]]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(Object.fromEntries(interfaceText().map(([key, english, files]) => [key, { english, files: files.join(', ') }])), null, 2));
}
