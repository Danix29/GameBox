// Signs the files of a release without any network. Usage: node scripts/ota-sign.mjs <version> <folder> <key file>...
import { run, signFolder } from './ota-tools.mjs';

await run(async ([version, folder, ...keyFiles]) => {
  if (!folder) throw new Error('Uso: node scripts/ota-sign.mjs <versión> <carpeta> <archivo de la clave>...');
  console.log(`Firmado: ${await signFolder(folder, version, keyFiles)}`);
});
