import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { runtime } from './lib/native/runtime.ts';
import { registerServiceWorker } from './lib/service-worker.ts';

const target = document.getElementById('app');
if (!target) throw new Error('Missing #app root');

mount(App, { target });

if (runtime === 'web') {
  registerServiceWorker();
} else {
  import('./lib/native/shell.ts')
    .then(({ startNativeShell }) => startNativeShell(runtime))
    .catch((error: unknown) => console.warn('Part of the native app did not start', error));
}
