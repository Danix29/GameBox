import type { Plugin } from 'vite';

export function buildCsp(supabaseUrl: string | undefined): string {
  const connect = ["'self'"];
  const url = URL.parse(supabaseUrl ?? '');
  if (url) connect.push(url.origin, url.origin.replace(/^http/, 'ws'));
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}

/** Only for builds: the dev server needs inline scripts for hot reload. */
export function cspPlugin(supabaseUrl: string | undefined): Plugin {
  return {
    name: 'gamebox-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: buildCsp(supabaseUrl) },
        injectTo: 'head-prepend',
      },
    ],
  };
}
