import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sealSeed, unlockKey } from '../ota-tools.mjs';
import { createPasswordStore, windowsCipher } from '../saved-password.mjs';

const PASSWORD = 'solo para probar ñ 🎲';
const seed = new Uint8Array(32).fill(7);
/** Reversible and recognizable: what matters here is when it is used. */
const fakeCipher = {
  protect: (text) => `sealed:${Buffer.from(text).toString('base64')}`,
  unprotect: (text) => {
    if (!text.startsWith('sealed:')) throw new Error('made by someone else');
    return Buffer.from(text.slice(7), 'base64').toString();
  },
};

let folder;
let keyFile;
let messages;
const saved = () => `${keyFile}.password`;
const typing = (...answers) => vi.fn(async () => answers.shift());
const unlock = (ask, cipher = fakeCipher) =>
  unlockKey(keyFile, { ask, store: createPasswordStore(cipher), log: (line) => messages.push(line) });

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'gamebox-test-'));
  keyFile = join(folder, 'my.key');
  messages = [];
  writeFileSync(keyFile, sealSeed(seed, PASSWORD));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('remembering the password of the key', () => {
  it('asks once, and never again', async () => {
    expect(await unlock(typing(PASSWORD))).toEqual({ seed, wasSaved: false });
    const ask = typing();
    expect(await unlock(ask)).toEqual({ seed, wasSaved: true });
    expect(ask).not.toHaveBeenCalled();
  });
  it('says where it is kept, and never shows or writes the password itself', async () => {
    await unlock(typing(PASSWORD));
    expect(messages.join('\n')).toContain(saved());
    expect(messages.join('\n') + readFileSync(saved(), 'utf8')).not.toContain(PASSWORD);
  });
  it('does not keep a wrong password', async () => {
    await expect(unlock(typing('otra contraseña'))).rejects.toThrow('Contraseña incorrecta');
    expect(existsSync(saved())).toBe(false);
  });
  it.each([
    ['is for another key', () => writeFileSync(saved(), fakeCipher.protect('la de antes'))],
    ['comes from another account or computer', () => writeFileSync(saved(), 'garbage')],
  ])('asks again when what it kept %s, and keeps the good one', async (_, spoil) => {
    spoil();
    expect(await unlock(typing(PASSWORD))).toEqual({ seed, wasSaved: false });
    expect(await unlock(typing())).toEqual({ seed, wasSaved: true });
  });
  it('signs anyway when it cannot be kept', async () => {
    const broken = { ...fakeCipher, protect: () => { throw new Error('no PowerShell'); } };
    expect(await unlock(typing(PASSWORD), broken)).toEqual({ seed, wasSaved: false });
    expect(messages.join('\n')).toContain('no PowerShell');
    expect(existsSync(saved())).toBe(false);
  });
  it('always asks outside Windows, where nothing protects it', async () => {
    await unlock(typing(PASSWORD), null);
    expect(existsSync(saved())).toBe(false);
    expect(await unlock(typing(PASSWORD), null)).toEqual({ seed, wasSaved: false });
  });
  it('blames the file when the key is damaged', async () => {
    writeFileSync(keyFile, '{}');
    await expect(unlock(typing(PASSWORD))).rejects.toThrow('no es una clave');
  });
});

describe.runIf(process.platform === 'win32')('the Windows cipher', () => {
  it('gives back the same text, which cannot be read in the file', () => {
    const text = windowsCipher.protect(PASSWORD);
    expect(text).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(Buffer.from(text, 'base64').toString()).not.toContain(PASSWORD);
    expect(windowsCipher.unprotect(text)).toBe(PASSWORD);
  });
  it('refuses a damaged text', () => {
    expect(() => windowsCipher.unprotect('AAAA')).toThrow();
  });
});
