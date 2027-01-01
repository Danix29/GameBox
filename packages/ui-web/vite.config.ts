import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { CORS_COVER_ORIGINS, OPAQUE_COVER_ORIGIN } from './build/cover-hosts.ts';
import { cspPlugin } from './build/csp.ts';
import { preloadFontPlugin } from './build/preload-font.ts';
import { slimAuthPlugin } from './build/slim-auth.ts';
import { SKIN_FONTS } from './build/skin-fonts.ts';
import { chunkFolder, NATIVE_FOLDER, SHARED_CODE } from './build/native-chunks.ts';

const { version } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string };
const DAY = 24 * 60 * 60;
/** Workbox only matches other origins when the pattern covers the start of the address. */
const startsWith = (origins: readonly string[]) =>
  new RegExp(`^(${origins.map((origin) => origin.replaceAll('.', '\\.')).join('|')})/`);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  const isDesktop = mode === 'desktop';
  return {
    define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
    // Its usual entry is the one for old browsers, bigger and slower.
    resolve: { alias: { dexie: 'dexie/dist/modern/dexie.mjs' } },
    // 3000 is the default Site URL of a new Supabase project.
    server: { port: 3000, strictPort: true },
    preview: { port: 4173, strictPort: true },
    build: {
      target: 'es2022',
      manifest: true,
      // Small fonts would become data: addresses, which the content policy blocks.
      assetsInlineLimit: 0,
      rolldownOptions: {
        output: {
          chunkFileNames: (chunk) => `${chunkFolder(chunk.moduleIds)}/${chunk.name}-[hash].js`,
          codeSplitting: { groups: [SHARED_CODE] },
        },
      },
    },
    plugins: [
      slimAuthPlugin(),
      preloadFontPlugin(),
      tailwindcss(),
      svelte({ compilerOptions: { runes: true } }),
      cspPlugin({ supabaseUrl: env['VITE_SUPABASE_URL'], proxyUrl: env['VITE_PROXY_URL'], isDesktop }),
      VitePWA({
        // The desktop app has its files at hand and does not need a worker.
        disable: isDesktop,
        registerType: 'autoUpdate',
        includeManifestIcons: false,
        // main.ts registers it, and only on the web.
        injectRegister: null,
        manifest: {
          name: 'GameBox',
          short_name: 'GameBox',
          description: 'Organiza tus juegos y decidid a qué jugar.',
          lang: 'es',
          display: 'standalone',
          // Relative to the manifest: the web may live in a folder, as in GitHub Pages.
          start_url: './',
          scope: './',
          background_color: '#ffffff',
          theme_color: '#ffffff',
          categories: ['games', 'entertainment', 'utilities'],
          // Holding the icon on the phone, or the right button on a computer.
          shortcuts: [
            { name: 'Apuntar partida', short_name: 'Partida', url: './#/partidas?ver=nueva' },
            { name: '¿A qué jugamos?', short_name: 'Elegir', url: './#/recomendador' },
            { name: 'Dados', url: './#/utilitarios?util=dados' },
            { name: 'Marcador', url: './#/utilitarios?util=marcador' },
          ].map((shortcut) => ({ ...shortcut, icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] })),
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Web Push: the generated worker knows nothing about it.
          importScripts: ['push-sw.js'],
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // Letters of other languages, and the big icon that only the system asks for, once.
          // And those that only one skin wears: whoever chooses it keeps them.
          globIgnores: ['**/*latin-ext*', ...SKIN_FONTS, '**/icon-512.png', `${NATIVE_FOLDER}/**`],
          runtimeCaching: [
            {
              // A name in Polish or Turkish still works offline after the first time, and so does the
              // skin of this device, with its letters and its wood.
              urlPattern: ({ sameOrigin, request, url }) =>
                sameOrigin && (request.destination === 'font' || url.pathname.endsWith('.webp')),
              handler: 'CacheFirst',
              options: { cacheName: 'fonts', expiration: { maxEntries: 32 } },
            },
            {
              urlPattern: startsWith(CORS_COVER_ORIGINS),
              handler: 'CacheFirst',
              options: {
                cacheName: 'covers',
                cacheableResponse: { statuses: [200] },
                expiration: { maxEntries: 800, maxAgeSeconds: 60 * DAY, purgeOnQuotaError: true },
              },
            },
            {
              urlPattern: startsWith([OPAQUE_COVER_ORIGIN]),
              handler: 'CacheFirst',
              options: {
                cacheName: 'covers-opaque',
                cacheableResponse: { statuses: [0, 200] },
                expiration: { maxEntries: 60, maxAgeSeconds: 30 * DAY, purgeOnQuotaError: true },
              },
            },
          ],
        },
      }),
    ],
  };
});
