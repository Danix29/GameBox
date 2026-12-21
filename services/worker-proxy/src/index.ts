import { withCors, type Handler } from './cors.ts';

const route: Handler = (request) => {
  const { pathname } = new URL(request.url);
  if (pathname !== '/health') return Response.json({ error: 'not_found' }, { status: 404 });
  if (request.method !== 'GET') {
    return Response.json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { Allow: 'GET' } },
    );
  }
  return Response.json(
    { status: 'ok', service: 'gamebox-proxy' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
};

/** Logs the failure and hides its details from the caller. */
const withErrorBoundary =
  (handler: Handler): Handler =>
  async (request, env) => {
    try {
      return await handler(request, env);
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'unhandled_error',
          path: new URL(request.url).pathname,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
      return Response.json({ error: 'internal_error' }, { status: 500 });
    }
  };

export default { fetch: withCors(withErrorBoundary(route)) };
