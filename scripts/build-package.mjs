// Pack the last commit for the Chrome Web Store and for the release page on GitHub.
// node scripts/build-package.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });

// Everything the extension runs is at the top of the repository or in one of these folders.
export const EXTENSION = [':(glob)*.js', ':(glob)*.html', ':(glob)*.css', 'manifest.json', 'LICENSE', '_locales', 'icons', 'offline'];
const DOCUMENTS = ['CHANGELOG.md', 'PRIVACY.md', 'README.md', ':(glob)docs/*.md', 'docs/images/1-chat.png', 'docs/images/5-engines.png', 'tools/deepl-helper.cjs'];

function build() {
  if (git('status', '--porcelain').trim()) throw new Error('Commit your changes first. The packages are made from the last commit.');
  const { version } = JSON.parse(git('show', 'HEAD:manifest.json'));
  fs.mkdirSync(path.join(root, 'dist', 'store'), { recursive: true });
  const store = `dist/store/GGTranslate-${version}-store.zip`, release = `dist/GGTranslate-${version}.zip`;
  for (const file of [store, release]) if (fs.existsSync(path.join(root, file))) throw new Error(`${file} already exists.`);
  git('archive', '--format=zip', '-o', store, 'HEAD', ...EXTENSION);
  git('archive', '--format=zip', '--prefix=GGTranslate/', '-o', release, 'HEAD', ...EXTENSION, ...DOCUMENTS);
  console.log(`Made ${store} and ${release} from ${git('rev-parse', '--short', 'HEAD').trim()}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) build();
