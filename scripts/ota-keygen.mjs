// Makes the key that signs the releases. Usage: node scripts/ota-keygen.mjs <file outside the repository>
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromBase64, keyIdOf } from '../packages/core/src/ota-signature.ts';
import { publicKeyOf, SEED_BYTES, toBase64 } from '../packages/core/src/ota-signing.ts';
import { askSecret, PUBLIC_KEYS, readPublicKeys, run, sealSeed } from './ota-tools.mjs';

await run(async ([target]) => {
  if (!target) throw new Error('Uso: node scripts/ota-keygen.mjs <archivo fuera del repositorio>');
  const file = resolve(target);
  const fromRepo = relative(fileURLToPath(new URL('..', import.meta.url)), file);
  if (!/^(\.\.|[A-Za-z]:|\/)/.test(fromRepo)) throw new Error('Guarda la clave fuera del repositorio, que es público.');

  const password = await askSecret('Contraseña nueva (12 caracteres o más): ');
  if ((await askSecret('Otra vez: ')) !== password) throw new Error('Las contraseñas no coinciden.');
  const seed = new Uint8Array(randomBytes(SEED_BYTES));
  // Never over an existing key: without it, the apps could not be updated again.
  writeFileSync(file, sealSeed(seed, password), { flag: 'wx', mode: 0o600 });

  const publicKey = toBase64(publicKeyOf(seed));
  const publicKeys = [...readPublicKeys(), publicKey];
  writeFileSync(PUBLIC_KEYS, `${JSON.stringify({ publicKeys }, null, 2)}\n`);
  console.log(`Clave ${keyIdOf(fromBase64(publicKey))} guardada en ${file}`);
  console.log('Su parte pública ya está en packages/core/src/ota-public-keys.json: esa sí va en Git.');
  console.log('Haz una copia del archivo y apunta la contraseña. Nadie puede recuperarlas.');
});
