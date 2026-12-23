const RELOADED_AT = 'gamebox:reloaded-at';
const RELOAD_PAUSE_MS = 60_000;

/** Not twice in a row: if the file is still missing, another reload will not bring it. */
function reloadOnce(): void {
  if (!navigator.onLine && !navigator.serviceWorker.controller) return;
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT)) < RELOAD_PAUSE_MS) return;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch {
    return;
  }
  location.reload();
}

/** A new version deletes the files of the old one, which an open page may still ask for. */
export function reloadWhenStale(): void {
  let hasWorker = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The first worker comes with the same version as the page.
    const isUpdate = hasWorker;
    hasWorker = true;
    if (isUpdate && navigator.userActivation?.hasBeenActive === false) reloadOnce();
  });
  addEventListener('vite:preloadError', reloadOnce);
}

/** Only for the web: a native app already carries its files and updates them in its own way. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  reloadWhenStale();
  addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error: unknown) => {
      console.warn('GameBox will not open offline', error);
    });
  });
}

/** A worker left behind would keep serving an old interface over the updated one. */
export async function removeServiceWorkers(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  if (registrations.length === 0) return;
  await Promise.all(registrations.map((registration) => registration.unregister()));
  await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
}
