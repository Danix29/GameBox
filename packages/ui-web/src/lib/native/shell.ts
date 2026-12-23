import { mount } from 'svelte';
import { THEME_COLORS } from '../preferences-storage.ts';
import { matchRoute } from '../routes.ts';
import { removeServiceWorkers } from '../service-worker.ts';
import { confirmHealthyStart, setSystemBars } from './android.ts';
import { listenToBackButton } from './back.ts';
import type { Runtime } from './runtime.ts';
import { updates } from './updates.svelte.ts';
import UpdateNotice from './UpdateNotice.svelte';

/** Paints what Android draws around the page with the theme of the page. */
function followTheme(): void {
  const root = document.documentElement;
  const paint = () => {
    const theme = root.dataset['theme'];
    if (theme !== 'light' && theme !== 'oled') return;
    setSystemBars(THEME_COLORS[theme], theme !== 'light').catch((error: unknown) => {
      console.warn('The system bars keep their color', error);
    });
  };
  paint();
  new MutationObserver(paint).observe(root, { attributeFilter: ['data-theme'] });
}

async function offerUpdate(): Promise<void> {
  if (!navigator.onLine) return;
  await updates.check();
  const action = updates.decision?.action;
  if (action === 'ota' || action === 'native' || action === 'installer') {
    mount(UpdateNotice, { target: document.body });
  }
}

/** What only happens inside the native apps, once the page is on the screen. */
export async function startNativeShell(runtime: Runtime): Promise<void> {
  if (runtime === 'android') {
    followTheme();
    listenToBackButton();
    // An update that cannot open its first screen must not be confirmed.
    await matchRoute(location.hash).load();
    await confirmHealthyStart();
  }
  await removeServiceWorkers();
  await offerUpdate();
}
