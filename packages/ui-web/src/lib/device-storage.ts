/** Pictures that can be downloaded again. The names are those of `vite.config.ts`. */
const COVER_CACHES = ['covers', 'covers-opaque'];

/** Bytes that GameBox takes up here. Null where the browser does not tell. */
export async function usedStorage(): Promise<number | null> {
  try {
    return (await navigator.storage.estimate()).usage ?? null;
  } catch {
    return null;
  }
}

/** Only the covers of the internet: they come back as they are seen. Nobody loses data. */
export async function dropCovers(): Promise<void> {
  if (!('caches' in globalThis)) return;
  await Promise.all(COVER_CACHES.map((name) => caches.delete(name)));
}
