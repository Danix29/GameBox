import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { cspPlugin } from './build/csp.ts';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  return {
    // 3000 is the default Site URL of a new Supabase project.
    server: { port: 3000, strictPort: true },
    preview: { port: 4173, strictPort: true },
    build: { target: 'es2022', manifest: true },
    plugins: [
      tailwindcss(),
      svelte({ compilerOptions: { runes: true } }),
      cspPlugin(env['VITE_SUPABASE_URL']),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'script-defer',
        manifest: {
          name: 'GameBox',
          short_name: 'GameBox',
          description: 'Organiza tus juegos y decidid a qué jugar.',
          lang: 'es',
          display: 'standalone',
          start_url: '/',
          background_color: '#e6eeff',
          theme_color: '#e6eeff',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], globIgnores: ['**/*hebrew*'] },
      }),
    ],
  };
});
