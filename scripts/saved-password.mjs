// Remembers the password of a signing key, encrypted by Windows (DPAPI) for this account on this computer.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The text goes through stdin: other programs can read the arguments of a command. */
function dataProtection(method, base64) {
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${method}($bytes, $null, 'CurrentUser')))`;
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    return execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      input: base64,
      encoding: 'utf8',
      stdio: 'pipe',
      windowsHide: true,
      timeout: 30_000,
    });
  } catch {
    throw new Error('Windows no ha podido cifrar o descifrar la contraseña.');
  }
}

export const windowsCipher = {
  protect: (text) => dataProtection('Protect', Buffer.from(text).toString('base64')),
  unprotect: (text) => Buffer.from(dataProtection('Unprotect', text), 'base64').toString(),
};

/** Without a cipher it keeps nothing: the password is never written in the clear. */
export function createPasswordStore(cipher = process.platform === 'win32' ? windowsCipher : null) {
  const fileOf = (keyFile) => `${keyFile}.password`;
  return {
    read(keyFile) {
      const file = fileOf(keyFile);
      return cipher && existsSync(file) ? cipher.unprotect(readFileSync(file, 'utf8')) : null;
    },
    /** Returns the file where it is, or null if there is no way to protect it. */
    save(keyFile, password) {
      if (!cipher) return null;
      const file = fileOf(keyFile);
      writeFileSync(file, cipher.protect(password), { mode: 0o600 });
      return file;
    },
  };
}
