// Fails when the JavaScript needed for the first paint exceeds the budget in docs/CONTRACT.md.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 60;
const DIST = new URL('../packages/ui-web/dist/', import.meta.url);

const manifest = JSON.parse(readFileSync(new URL('.vite/manifest.json', DIST), 'utf8'));
const html = readFileSync(new URL('index.html', DIST), 'utf8');

/** Follows static imports only: `dynamicImports` load on demand. */
function collect(key, files, visited = new Set()) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Chunk missing from the manifest: ${key}`);
  if (chunk.file.endsWith('.js')) files.add(chunk.file);
  for (const imported of chunk.imports ?? []) collect(imported, files, visited);
  return files;
}

const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
if (entries.length === 0) throw new Error('The manifest has no entry');
const files = new Set();
for (const entry of entries) collect(entry, files);

// Plain scripts and preloads written directly in the HTML count too.
const scripts = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map(([, path]) => path);
// The folder the web is published in: "/", or "/GameBox/" in GitHub Pages.
const entryFile = manifest[entries[0]].file;
const base = scripts.find((path) => path.endsWith(`/${entryFile}`))?.slice(0, -entryFile.length);
const outside = scripts.filter((path) => !base || !path.startsWith(base));
if (outside.length > 0) throw new Error(`Scripts outside the folder of the web: ${outside.join(', ')}`);
for (const path of scripts) files.add(path.slice(base.length));

// The web must neither need native code nor keep it for offline use.
const NATIVE = 'assets/native/';
const sizeOf = (file) => gzipSync(readFileSync(new URL(file, DIST)), { level: 9 }).length;
const toKb = (bytes) => `${(bytes / 1024).toFixed(2).padStart(8)} KB`;
const isNative = (chunk) => chunk.file.startsWith(NATIVE);
const leaks = Object.values(manifest)
  .filter((chunk) => !isNative(chunk) && chunk.imports?.some((key) => isNative(manifest[key])))
  .map((chunk) => chunk.file);
if (!Object.values(manifest).some(isNative)) leaks.push('no native chunk was found');
// A page of the web in that folder would not open without connection.
for (const key of Object.keys(manifest)) {
  if (/modules\/.*(Page|WebDevices)\.svelte$/.test(key) && isNative(manifest[key])) leaks.push(key);
}
if (readFileSync(new URL('sw.js', DIST), 'utf8').includes(NATIVE)) leaks.push('sw.js');
if (leaks.length > 0) {
  console.error(`The web loads code of the native apps: ${leaks.join(', ')}`);
  process.exit(1);
}

// The post-quantum signature of the updates: big, and only the apps check it.
const SIGNATURE = Object.keys(manifest).find((key) => key.endsWith('core/src/ota-signature.ts'));
const signature = SIGNATURE && manifest[SIGNATURE];
if (!signature?.isDynamicEntry || !isNative(signature) || files.has(signature.file)) {
  console.error('The check of the signatures must load on demand, and only in the apps');
  process.exit(1);
}
// By its content, in case the bundler moves it: the header that every signature file starts with.
const carriers = readdirSync(new URL('assets/', DIST), { recursive: true })
  .map((file) => `assets/${file.replaceAll('\\', '/')}`)
  .filter((file) => file.endsWith('.js') && readFileSync(new URL(file, DIST), 'utf8').includes('gamebox-ota-v1'));
if (carriers.length !== 1 || carriers[0] !== signature.file) {
  console.error(`The check of the signatures is where it should not be: ${carriers.join(', ') || 'nowhere'}`);
  process.exit(1);
}

let total = 0;
for (const file of files) {
  const size = sizeOf(file);
  total += size;
  console.log(`${toKb(size)}  ${file}`);
}
console.log(`${toKb(total)}  total gzip (budget ${BUDGET_KB} KB)`);

if (total > BUDGET_KB * 1024) {
  console.error('Initial JavaScript is over budget');
  process.exit(1);
}

// The toolbox: opening the app or its menu must not bring any tool, party game or dictionary.
const TOOLBOX = /(modules\/(utilities|party|hangouts)\/|core\/src\/party\/packs\/)/;
const MENU = 'src/modules/utilities/UtilitiesPage.svelte';
const PACKS = 8;
const lazy = Object.keys(manifest).filter((key) => TOOLBOX.test(key) && key !== MENU);
const eager = collect(MENU, new Set(files));
const early = lazy.filter((key) => eager.has(manifest[key].file));
const packs = lazy.filter((key) => key.includes('party/packs/'));
// Two in the same file would arrive together.
const isShared = new Set(lazy.map((key) => manifest[key].file)).size < lazy.length;
if (early.length > 0 || isShared || packs.length !== PACKS) {
  console.error(`The toolbox is not split: ${early.join(', ') || `${packs.length} dictionaries, shared: ${isShared}`}`);
  process.exit(1);
}
// The photo scanner and the music: nobody pays for them until they are opened.
const EXTRAS = [
  'src/modules/catalog/ShelfScanner.svelte',
  'src/lib/music/MiniPlayer.svelte',
  'src/lib/music/Soundtrack.svelte',
  'src/lib/music/PlaylistEditor.svelte',
];
const notSplit = EXTRAS.filter((key) => !manifest[key]?.isDynamicEntry || files.has(manifest[key].file));
if (notSplit.length > 0) {
  console.error(`These must load on demand: ${notSplit.join(', ')}`);
  process.exit(1);
}
// The skins: opening the app brings only the one this device wears.
const LOOKS = /^src\/(skins\/[a-z]+\.css|modules\/catalog\/looks\/|modules\/account\/SkinPicker)/;
const SKINS = 10;
const skins = Object.keys(manifest).filter((key) => /^src\/skins\/[a-z]+\.css$/.test(key));
const worn = Object.keys(manifest).filter((key) => LOOKS.test(key) && files.has(manifest[key].file));
const initialCss = entries.flatMap((key) => manifest[key].css ?? []);
const dressed = initialCss.filter((file) => readFileSync(new URL(file, DIST), 'utf8').includes('[data-skin='));
if (skins.length !== SKINS || worn.length > 0 || dressed.length > 0) {
  console.error(`The skins must load on demand: ${[...worn, ...dressed].join(', ') || `${skins.length} found`}`);
  process.exit(1);
}
// Their letters and their wood weigh much more than the sheets: only who wears them keeps them.
const sheets = readdirSync(new URL('../packages/ui-web/src/skins/fonts/', import.meta.url))
  .map((file) => readFileSync(new URL(`../packages/ui-web/src/skins/fonts/${file}`, import.meta.url), 'utf8'))
  .join('');
const heavy = [...new Set([...sheets.matchAll(/\/files\/([\w-]+)\.woff2/g)].map(([, name]) => name)), '.webp'];
const worker = readFileSync(new URL('sw.js', DIST), 'utf8');
const kept = heavy.filter((name) => new RegExp(`url:"[^"]*${name.replace('.', '\\.')}[^"]*"`).test(worker));
if (kept.length > 0) {
  console.error(`The service worker must not keep these for everyone: ${kept.join(', ')}`);
  process.exit(1);
}
// The minifier joins `font` and a `font-stretch` in percentage, and browsers then drop the whole rule.
const broken = readdirSync(new URL('assets/', DIST))
  .filter((file) => file.endsWith('.css') && /[;{]font:[^;}]*\d%/.test(readFileSync(new URL(`assets/${file}`, DIST), 'utf8')));
if (broken.length > 0) {
  console.error(`A \`font\` with a percentage is not valid: ${broken.join(', ')}`);
  process.exit(1);
}
console.log('\nOn demand, each with import():');
for (const key of [MENU, ...EXTRAS, SIGNATURE, ...lazy]) console.log(`${toKb(sizeOf(manifest[key].file))}  ${key.replace(/^.*src\//, '')}`);
