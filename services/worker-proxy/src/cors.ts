import type { Env } from './env.ts';
import { ProxyError } from './errors.ts';

export type Handler = (request: Request, env: Env) => Response | Promise<Response>;

const ALLOWED_METHODS = 'GET, POST, OPTIONS';
const ALLOWED_HEADERS = 'Authorization, Content-Type';
const PREFLIGHT_MAX_AGE_SECONDS = '86400';

/** Ignores wildcards and malformed entries, so a configuration typo never opens the proxy. */
export function parseAllowedOrigins(raw: string | undefined): ReadonlySet<string> {
  const origins = (raw ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => {
      const url = URL.parse(entry);
      return url !== null && /^https?:$/.test(url.protocol) && url.origin === entry;
    });
  return new Set(origins);
}

/** Every answer is made here, so its headers can still change: no copy is needed. */
function withHeaders(response: Response, headers: Record<string, string>): Response {
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

/**
 * Requests with an Origin outside the allowlist get a 403 before the handler runs.
 * Requests without Origin (health checks, curl) pass, but get no CORS headers.
 */
export function withCors(handler: Handler): Handler {
  // The configuration is the same text in every request.
  let raw: string | undefined;
  let allowed = parseAllowedOrigins(raw);
  const isAllowed = (origin: string, configured: string | undefined) => {
    if (configured !== raw) allowed = parseAllowedOrigins((raw = configured));
    return allowed.has(origin);
  };

  return async (request, env) => {
    const origin = request.headers.get('Origin');
    if (origin === null) return withHeaders(await handler(request, env), { Vary: 'Origin' });

    if (!isAllowed(origin, env.ALLOWED_ORIGINS)) {
      return new ProxyError(403, 'FORBIDDEN_ORIGIN', { headers: { Vary: 'Origin' } }).toResponse();
    }

    const corsHeaders = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders,
          'Access-Control-Allow-Methods': ALLOWED_METHODS,
          'Access-Control-Allow-Headers': ALLOWED_HEADERS,
          'Access-Control-Max-Age': PREFLIGHT_MAX_AGE_SECONDS,
        },
      });
    }
    return withHeaders(await handler(request, env), {
      ...corsHeaders,
      'Access-Control-Expose-Headers': 'Retry-After',
    });
  };
}
