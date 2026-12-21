import { createApi } from './api.ts';
import { withCors, type Handler } from './cors.ts';
import type { Deps } from './env.ts';
import { logEvent, ProxyError } from './errors.ts';

const health: Handler = (request) => {
  if (request.method !== 'GET') {
    throw new ProxyError(405, 'METHOD_NOT_ALLOWED', { headers: { Allow: 'GET' } });
  }
  return Response.json(
    { status: 'ok', service: 'gamebox-proxy' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
};

/** Logs unexpected failures and hides their details from the caller. */
const withErrorBoundary =
  (handler: Handler): Handler =>
  async (request, env) => {
    try {
      return await handler(request, env);
    } catch (error) {
      if (error instanceof ProxyError) return error.toResponse();
      logEvent('unhandled_error', {
        path: new URL(request.url).pathname,
        message: error instanceof Error ? error.message : String(error),
      });
      return Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
    }
  };

export function createApp(deps: Deps): { fetch: Handler } {
  const api = createApi(deps);
  const route: Handler = (request, env) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') return health(request, env);
    if (pathname.startsWith('/api/')) return api(request, env);
    throw new ProxyError(404, 'NOT_FOUND');
  };
  return { fetch: withCors(withErrorBoundary(route)) };
}

export default createApp({
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
});
