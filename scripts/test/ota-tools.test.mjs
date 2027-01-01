import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkManifestSignature } from '../../packages/core/src/ota-signature.ts';
import { publicKeyOf, toBase64 } from '../../packages/core/src/ota-signing.ts';
import { askSecret, confirmSigning, inspectRelease, openSeed, sealSeed, writeSignature } from '../ota-tools.mjs';

const VERSION = '1.2.0';
const PASSWORD = 'solo para probar ñ';
const [seed, newSeed] = [new Uint8Array(32).fill(7), new Uint8Array(32).fill(8)];
const [publicKey, newPublicKey] = [seed, newSeed].map((each) => toBase64(publicKeyOf(each)));
const sha256 = (content) => createHash('sha256').update(content).digest('hex');

let folder;
const write = (name, content) => writeFileSync(join(folder, name), content);
const read = (name) => readFileSync(join(folder, name), 'utf8');

function writeRelease(changes = {}) {
  const describeFile = (name) => {
    write(name, name);
    return { url: `https://github.com/Danix29/GameBox/releases/download/v${VERSION}/${name}`, sha256: sha256(name) };
  };
  const manifest = JSON.stringify({
    schemaVersion: 1,
    version: VERSION,
    publishedAt: '2026-12-29T10:00:00.000Z',
    web: describeFile('web-bundle.zip'),
    minNativeVersionCode: 10200,
    android: { versionCode: 10200, versionName: VERSION, ...describeFile(`GameBox-${VERSION}.apk`) },
    desktop: null,
    ...changes,
  });
  write('ota-manifest.json', manifest);
  write('SHA256SUMS.txt', ['web-bundle.zip', 'ota-manifest.json'].map((name) => `${sha256(read(name))}  ${name}\n`).join(''));
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'gamebox-test-'));
  writeRelease();
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('the private key', () => {
  const sealed = sealSeed(seed, PASSWORD);

  it('opens with its password, also when the keyboard writes the accents in another way', () => {
    expect(openSeed(sealed, PASSWORD.normalize('NFD'))).toEqual(seed);
  });
  it('is never written as it is, nor twice in the same way', () => {
    expect(sealed).not.toContain(toBase64(seed).slice(0, 12));
    expect(sealSeed(seed, PASSWORD)).not.toBe(sealed);
  });
  it('stays closed with another password or a damaged file', () => {
    expect(() => openSeed(sealed, 'otra contraseña')).toThrow('Contraseña incorrecta');
    const file = JSON.parse(sealed);
    const damaged = Buffer.from(file.data, 'base64');
    damaged[0] ^= 1;
    expect(() => openSeed(JSON.stringify({ ...file, data: damaged.toString('base64') }), PASSWORD)).toThrow('dañado');
    expect(() => openSeed(JSON.stringify({ ...file, data: file.data.slice(0, 20) }), PASSWORD)).toThrow('dañado');
    expect(() => openSeed('{}', PASSWORD)).toThrow('no es una clave');
  });
  it('needs a long password', () => {
    expect(() => sealSeed(seed, 'corta')).toThrow('12 caracteres');
  });
});

describe('signing a release', () => {
  it('leaves a signature that the apps accept', () => {
    writeSignature(folder, inspectRelease(folder, VERSION), [seed], [publicKey]);
    expect(checkManifestSignature(read('ota-manifest.json'), read('ota-manifest.sig'), [publicKey])).toBe('valid');
    // Again, now with the signature in the folder.
    expect(inspectRelease(folder, VERSION).files).toHaveLength(2);
  });
  it('signs with the old key and the new one during a rotation', () => {
    writeSignature(folder, inspectRelease(folder, VERSION), [seed, newSeed], [publicKey, newPublicKey]);
    for (const key of [publicKey, newPublicKey]) {
      expect(checkManifestSignature(read('ota-manifest.json'), read('ota-manifest.sig'), [key])).toBe('valid');
    }
  });
  it('refuses a key that the apps do not carry, even next to a good one', () => {
    const release = inspectRelease(folder, VERSION);
    expect(() => writeSignature(folder, release, [seed, newSeed], [publicKey])).toThrow('no es de las que llevan');
    expect(() => read('ota-manifest.sig')).toThrow('ENOENT');
  });
  it('refuses the files of another version', () => {
    expect(() => inspectRelease(folder, '1.2.1')).toThrow('es de la 1.2.0, no de la 1.2.1');
  });
  it.each([
    ['a changed file', () => write('web-bundle.zip', 'other'), 'web-bundle.zip no coincide'],
    ['a missing file', () => rmSync(join(folder, 'web-bundle.zip')), 'ENOENT'],
    ['a file that nobody names', () => write('extra.exe', ''), 'extra.exe'],
    ['a wrong list of hashes', () => write('SHA256SUMS.txt', `${'0'.repeat(64)}  web-bundle.zip\n`), 'SHA256SUMS.txt'],
    ['an address outside our releases', () => writeRelease({ web: { url: 'https://evil.example/web-bundle.zip', sha256: '0'.repeat(64) } }), ''],
  ])('refuses %s', (_, damage, message) => {
    damage();
    expect(() => inspectRelease(folder, VERSION)).toThrow(message);
  });
});

describe('confirming a signature', () => {
  it('waits for Enter when no password was typed', async () => {
    const ask = vi.fn(async () => '');
    await confirmSigning([{ wasSaved: true }, { wasSaved: true }], ask);
    expect(ask).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Intro'));
  });
  it('takes a typed password as the confirmation', async () => {
    const ask = vi.fn();
    await confirmSigning([{ wasSaved: true }, { wasSaved: false }], ask);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('typing the password', () => {
  const original = Object.getOwnPropertyDescriptor(process, 'stdin');
  const written = vi.spyOn(process.stdout, 'write');
  let keyboard;
  beforeEach(() => {
    keyboard = new EventEmitter();
    for (const method of ['setRawMode', 'setEncoding', 'resume', 'pause']) keyboard[method] = vi.fn(() => keyboard);
    keyboard.isTTY = true;
    Object.defineProperty(process, 'stdin', { configurable: true, value: keyboard });
    written.mockReset().mockReturnValue(true);
  });
  afterEach(() => Object.defineProperty(process, 'stdin', original));

  it('reads until Enter, with corrections and pasted text, and shows nothing', async () => {
    const answer = askSecret('Contraseña: ');
    for (const keys of ['a', 'ñx', '\u007f', '🎲', '\b', 'pegada\r\n']) keyboard.emit('data', keys);
    expect(await answer).toBe('añpegada');
    expect(written.mock.calls.flat()).toEqual(['Contraseña: ', '\n']);
    expect(keyboard.setRawMode.mock.calls).toEqual([[true], [false]]);
    expect(keyboard.listenerCount('data')).toBe(0);
  });
  it('can be cancelled', async () => {
    const answer = askSecret('Contraseña: ');
    keyboard.emit('data', 'a\u0003');
    await expect(answer).rejects.toThrow('Cancelado');
    expect(keyboard.setRawMode).toHaveBeenLastCalledWith(false);
  });
});

describe('the commands', () => {
  const execute = (script, ...args) =>
    spawnSync(process.execPath, [fileURLToPath(new URL(`../${script}`, import.meta.url)), ...args], { encoding: 'utf8' });

  it('explain how to use them', () => {
    for (const script of ['ota-keygen.mjs', 'ota-sign.mjs', 'ota-release.mjs']) {
      expect(execute(script)).toMatchObject({ status: 1, stderr: expect.stringContaining(`Uso: node scripts/${script} `) });
    }
  });
  it('never leave a key inside the repository', () => {
    const file = fileURLToPath(new URL('../../my.key', import.meta.url));
    expect(execute('ota-keygen.mjs', file).stderr).toContain('fuera del repositorio');
  });
  it('only take the password from a terminal', () => {
    const file = join(folder, 'my.key');
    expect(execute('ota-keygen.mjs', file).stderr).toContain('en un terminal');
    expect(() => read('my.key')).toThrow('ENOENT');
  });
});
