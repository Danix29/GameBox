// What ota-keygen.mjs, ota-sign.mjs and ota-release.mjs share. See docs/NATIVE_RELEASES.md.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { checkManifestSignature } from '../packages/core/src/ota-signature.ts';
import { SEED_BYTES, signManifest } from '../packages/core/src/ota-signing.ts';
import { releaseManifestSchema } from '../packages/core/src/updates.ts';

export const PUBLIC_KEYS = new URL('../packages/core/src/ota-public-keys.json', import.meta.url);
export const readPublicKeys = () => JSON.parse(readFileSync(PUBLIC_KEYS, 'utf8')).publicKeys;

const KEY_FORMAT = 'gamebox-ota-key-v1';
const MIN_PASSWORD = 12;
/** 128 MB and about half a second for each guess. */
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

/** The private key as text, useless without the password. */
export function sealSeed(seed, password) {
  if (password.length < MIN_PASSWORD) throw new Error(`La contraseña necesita al menos ${MIN_PASSWORD} caracteres.`);
  const [salt, iv] = [randomBytes(16), randomBytes(12)];
  const cipher = createCipheriv('aes-256-gcm', scryptSync(password.normalize(), salt, 32, SCRYPT), iv);
  cipher.setAAD(Buffer.from(KEY_FORMAT));
  const data = Buffer.concat([cipher.update(seed), cipher.final(), cipher.getAuthTag()]);
  const toText = (bytes) => bytes.toString('base64');
  return `${JSON.stringify({ format: KEY_FORMAT, salt: toText(salt), iv: toText(iv), data: toText(data) }, null, 2)}\n`;
}

export function openSeed(text, password) {
  const { format, ...file } = JSON.parse(text);
  if (format !== KEY_FORMAT) throw new Error('Ese archivo no es una clave de GameBox.');
  const [salt, iv, data] = ['salt', 'iv', 'data'].map((name) => Buffer.from(file[name], 'base64'));
  if (data.length !== SEED_BYTES + 16) throw new Error('El archivo de la clave está dañado.');
  const decipher = createDecipheriv('aes-256-gcm', scryptSync(password.normalize(), salt, 32, SCRYPT), iv, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(KEY_FORMAT));
  decipher.setAuthTag(data.subarray(SEED_BYTES));
  try {
    return new Uint8Array(Buffer.concat([decipher.update(data.subarray(0, SEED_BYTES)), decipher.final()]));
  } catch {
    throw new Error('Contraseña incorrecta, o el archivo de la clave está dañado.');
  }
}

const NOT_IN_MANIFEST = ['ota-manifest.json', 'ota-manifest.sig', 'SHA256SUMS.txt'];

/** Everything that must be true before signing. Returns the manifest, as text and as an object. */
export function inspectRelease(folder, version) {
  const text = readFileSync(join(folder, 'ota-manifest.json'), 'utf8');
  const manifest = releaseManifestSchema.parse(JSON.parse(text));
  if (manifest.version !== version) throw new Error(`El manifiesto es de la ${manifest.version}, no de la ${version}.`);

  const sha256 = (name) => createHash('sha256').update(readFileSync(join(folder, name))).digest('hex');
  const files = [manifest.web, manifest.android, manifest.desktop]
    .filter(Boolean)
    .map((file) => ({ name: basename(new URL(file.url).pathname), sha256: file.sha256 }));
  for (const file of files) {
    if (sha256(file.name) !== file.sha256) throw new Error(`${file.name} no coincide con el manifiesto.`);
  }
  const expected = new Set([...NOT_IN_MANIFEST, ...files.map(({ name }) => name)]);
  const strangers = readdirSync(folder).filter((name) => !expected.has(name));
  if (strangers.length > 0) throw new Error(`Hay archivos que el manifiesto no nombra: ${strangers.join(', ')}`);
  // People check their download with this list.
  for (const line of readFileSync(join(folder, 'SHA256SUMS.txt'), 'utf8').trim().split('\n')) {
    const [hash, name] = line.trim().split(/ +/);
    if (!expected.has(name) || sha256(name) !== hash) throw new Error(`SHA256SUMS.txt no es correcto: ${name}`);
  }
  return { text, manifest, files };
}

/** Writes ota-manifest.sig, but only if every app is going to accept it. */
export function writeSignature(folder, { text, manifest }, seeds, publicKeys = readPublicKeys()) {
  // With each key apart: during a rotation, both have to work.
  for (const seed of seeds) {
    const verdict = checkManifestSignature(text, signManifest(text, manifest.version, [seed]), publicKeys);
    if (verdict !== 'valid') throw new Error('Esa clave no es de las que llevan las aplicaciones (ota-public-keys.json).');
  }
  const path = join(folder, 'ota-manifest.sig');
  writeFileSync(path, signManifest(text, manifest.version, seeds));
  return path;
}

/** Reads without showing what is typed. */
export function askSecret(question) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error('Ejecútalo en un terminal: la contraseña se escribe a mano.');
  return new Promise((resolve, reject) => {
    let secret = '';
    const finish = (settle) => {
      stdin.setRawMode(false).pause().off('data', onData);
      stdout.write('\n');
      settle();
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish(() => resolve(secret));
        if (char === '\u0003') return finish(() => reject(new Error('Cancelado.')));
        if (char === '\u007f' || char === '\b') secret = Array.from(secret).slice(0, -1).join('');
        else if (char >= ' ') secret += char;
      }
    };
    stdout.write(question);
    stdin.setRawMode(true).setEncoding('utf8').resume().on('data', onData);
  });
}

/** Shows what is about to be signed, asks for the password of each key and signs. */
export async function signFolder(folder, version, keyFiles) {
  if (keyFiles.length === 0) throw new Error('Falta el archivo de la clave.');
  const release = inspectRelease(folder, version);
  console.log(`GameBox ${version}, preparada el ${release.manifest.publishedAt}`);
  for (const { name, sha256 } of release.files) console.log(`  ${sha256}  ${name}`);
  const seeds = [];
  for (const file of keyFiles) seeds.push(openSeed(readFileSync(file, 'utf8'), await askSecret(`Contraseña de ${basename(file)}: `)));
  return writeSignature(folder, release, seeds);
}

/** Errors are for the person who runs the script: one line, without the stack. */
export async function run(main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`\n${error.message}`);
    process.exitCode = 1;
  }
}
