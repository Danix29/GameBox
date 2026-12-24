import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { install } from './lib/install.svelte.ts';
import { runtime } from './lib/native/runtime.ts';
import { preferences } from './lib/preferences.svelte.ts';
import { registerServiceWorker } from './lib/service-worker.ts';

const target = document.getElementById('app');
if (!target) throw new Error('Missing #app root');

preferences.watchSystem();
mount(App, { target });

if (runtime === 'web') {
  registerServiceWorker();
  install.listen();
} else {
  import('./lib/native/shell.ts')
    .then(({ startNativeShell }) => startNativeShell(runtime))
    .catch((error: unknown) => console.warn('Part of the native app did not start', error));
}
