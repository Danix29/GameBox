// Writes ota-manifest.json and SHA256SUMS.txt next to the files of a release.
// Usage: node scripts/release-manifest.mjs <folder>
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASES_URL, releaseManifestSchema, toVersionCode } from '../packages/core/src/updates.ts';

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/release-manifest.mjs <folder>');

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const { version } = readJson('../package.json');
const { minNativeVersion } = readJson('../apps/android/package.json');

const GENERATED = ['ota-manifest.json', 'SHA256SUMS.txt'];
const files = readdirSync(folder).filter((name) => !GENERATED.includes(name)).sort();
const sha256 = (name) => createHash('sha256').update(readFileSync(join(folder, name))).digest('hex');
const hashes = new Map(files.map((name) => [name, sha256(name)]));

/** The device downloads by these names, so an unexpected set of files is an error. */
function describe(extension) {
  const [name, ...others] = files.filter((file) => file.endsWith(extension));
  if (others.length > 0) throw new Error(`More than one ${extension} file: ${[name, ...others].join(', ')}`);
  return name ? { url: `${RELEASES_URL}/download/v${version}/${name}`, sha256: hashes.get(name) } : null;
}

const web = describe('.zip');
if (!web) throw new Error('web-bundle.zip is missing');
const apk = describe('.apk');

// The same check that every device makes before trusting it.
const manifest = releaseManifestSchema.parse({
  schemaVersion: 1,
  version,
  publishedAt: new Date().toISOString(),
  web,
  minNativeVersionCode: toVersionCode(minNativeVersion),
  android: apk && { versionCode: toVersionCode(version), versionName: version, ...apk },
  desktop: describe('.exe'),
});

const text = `${JSON.stringify(manifest, null, 2)}\n`;
writeFileSync(join(folder, 'ota-manifest.json'), text);
hashes.set('ota-manifest.json', sha256('ota-manifest.json'));
writeFileSync(join(folder, 'SHA256SUMS.txt'), [...hashes].map(([name, hash]) => `${hash}  ${name}\n`).join(''));
console.log(text);
