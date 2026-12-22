// Fails when the JavaScript needed for the first paint exceeds the budget in docs/CONTRACT.md.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 60;
const DIST = new URL('../packages/ui-web/dist/', import.meta.url);

const manifest = JSON.parse(readFileSync(new URL('.vite/manifest.json', DIST), 'utf8'));
const html = readFileSync(new URL('index.html', DIST), 'utf8');

const files = new Set();
const visited = new Set();

/** Follows static imports only: `dynamicImports` load on demand. */
function collect(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Chunk missing from the manifest: ${key}`);
  if (chunk.file.endsWith('.js')) files.add(chunk.file);
  for (const imported of chunk.imports ?? []) collect(imported);
}

const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
if (entries.length === 0) throw new Error('The manifest has no entry');
entries.forEach(collect);

// Plain scripts and preloads written directly in the HTML count too.
for (const [, path] of html.matchAll(/(?:src|href)="\/([^"]+\.js)"/g)) files.add(path);

// The web must neither need native code nor keep it for offline use.
const NATIVE = 'assets/native/';
const isNative = (chunk) => chunk.file.startsWith(NATIVE);
const leaks = Object.values(manifest)
  .filter((chunk) => !isNative(chunk) && chunk.imports?.some((key) => isNative(manifest[key])))
  .map((chunk) => chunk.file);
if (!Object.values(manifest).some(isNative)) leaks.push('no native chunk was found');
if (readFileSync(new URL('sw.js', DIST), 'utf8').includes(NATIVE)) leaks.push('sw.js');
if (leaks.length > 0) {
  console.error(`The web loads code of the native apps: ${leaks.join(', ')}`);
  process.exit(1);
}

let total = 0;
for (const file of files) {
  const size = gzipSync(readFileSync(new URL(file, DIST)), { level: 9 }).length;
  total += size;
  console.log(`${(size / 1024).toFixed(2).padStart(8)} KB  ${file}`);
}
console.log(`${(total / 1024).toFixed(2).padStart(8)} KB  total gzip (budget ${BUDGET_KB} KB)`);

if (total > BUDGET_KB * 1024) {
  console.error('Initial JavaScript is over budget');
  process.exit(1);
}
