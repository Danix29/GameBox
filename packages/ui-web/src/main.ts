import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { install } from './lib/install.svelte.ts';
import { runtime } from './lib/native/runtime.ts';
import { preferences } from './lib/preferences.svelte.ts';
import { registerServiceWorker } from './lib/service-worker.ts';
import { DEFAULT_SKIN } from './lib/skins.ts';

const target = document.getElementById('app');
if (!target) throw new Error('Missing #app root');

preferences.watchSystem();
const open = (): void => void mount(App, { target });
// The page already has its color: it waits for its clothes instead of changing them in sight.
// Not with `await`: in the entry, it makes the bundler split everything that it shares.
if (preferences.skin === DEFAULT_SKIN) open();
else void preferences.dress().then(open);

if (runtime === 'web') {
  registerServiceWorker();
  install.listen();
} else {
  import('./lib/native/shell.ts')
    .then(({ startNativeShell }) => startNativeShell(runtime))
    .catch((error: unknown) => console.warn('Part of the native app did not start', error));
}
