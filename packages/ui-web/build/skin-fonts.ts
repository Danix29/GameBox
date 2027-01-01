import { readdirSync, readFileSync } from 'node:fs';

const FOLDER = new URL('../src/skins/fonts/', import.meta.url);

/** The letters of the skins, as patterns of their built files. Read from the sheets, so that none is forgotten. */
export const SKIN_FONTS: readonly string[] = [
  ...new Set(
    readdirSync(FOLDER).flatMap((sheet) =>
      [...readFileSync(new URL(sheet, FOLDER), 'utf8').matchAll(/\/files\/([\w-]+)\.woff2/g)].map(([, name]) => `**/${name}-*.woff2`),
    ),
  ),
];
