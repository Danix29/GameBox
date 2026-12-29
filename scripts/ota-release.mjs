// Downloads the draft that release.yml leaves, signs it here and publishes it.
// Usage: node scripts/ota-release.mjs <version> <key file>...   With two keys during a rotation.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, signFolder } from './ota-tools.mjs';

const gh = (...args) => execFileSync('gh', ['release', ...args, '--repo', 'Danix29/GameBox'], { encoding: 'utf8' });

await run(async ([version, ...keyFiles]) => {
  if (keyFiles.length === 0) throw new Error('Uso: node scripts/ota-release.mjs <versión> <archivo de la clave>...');
  const tag = `v${version}`;
  if (!JSON.parse(gh('view', tag, '--json', 'isDraft')).isDraft) throw new Error(`La ${version} ya está publicada.`);

  const folder = mkdtempSync(join(tmpdir(), 'gamebox-release-'));
  try {
    gh('download', tag, '--dir', folder);
    const signature = await signFolder(folder, version, keyFiles);
    // Published last, so that no device ever sees a release without its signature.
    gh('upload', tag, signature, '--clobber');
    gh('edit', tag, '--draft=false', '--latest');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  console.log(`GameBox ${version} está firmada y publicada.`);
});
