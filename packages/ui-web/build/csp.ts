import type { Plugin } from 'vite';
import { COVER_ORIGINS } from './cover-hosts.ts';

export interface CspSources {
  supabaseUrl: string | undefined;
  proxyUrl: string | undefined;
  /** The window of the desktop app talks to Rust through an address of its own. */
  isDesktop?: boolean;
}

/** The two players. Nothing else may show a page inside of ours. */
export const FRAME_ORIGINS = ['https://www.youtube-nocookie.com', 'https://open.spotify.com'];
/** Says which is the latest version to download. */
const RELEASES_API = 'https://api.github.com/repos/Danix29/GameBox/releases/latest';
const TAURI_IPC = ['ipc:', 'http://ipc.localhost', 'https://ipc.localhost'];

export function buildCsp({ supabaseUrl, proxyUrl, isDesktop = false }: CspSources): string {
  const connect = ["'self'"];
  const url = URL.parse(supabaseUrl ?? '');
  if (url) connect.push(url.origin, url.origin.replace(/^http/, 'ws'));
  const proxy = URL.parse(proxyUrl ?? '');
  if (proxy) connect.push(proxy.origin);
  // The desktop app asks through Rust.
  if (isDesktop) connect.push(...TAURI_IPC);
  else connect.push(RELEASES_API);
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    // blob: shows covers kept on the device.
    `img-src 'self' data: blob: ${COVER_ORIGINS.join(' ')}`,
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    `frame-src ${FRAME_ORIGINS.join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}

/** Only for builds: the dev server needs inline scripts for hot reload. */
export function cspPlugin(sources: CspSources): Plugin {
  return {
    name: 'gamebox-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: buildCsp(sources) },
        injectTo: 'head-prepend',
      },
    ],
  };
}
