import { identifyCaller } from './auth.ts';
import { dispatchPending } from './dispatch.ts';
import { parseAllowedOrigins } from './origins.ts';
import type { DispatchDeps, DispatchEnv } from './env.ts';

const PREFLIGHT_HEADERS = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (status: number, body: object): Response =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function dispatch(
  request: Request,
  env: DispatchEnv,
  deps: DispatchDeps,
): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { code: 'METHOD_NOT_ALLOWED' });
  const caller = await identifyCaller(request, env, deps);
  if (!caller) return reply(401, { code: 'UNAUTHORIZED' });

  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
  if (!publicKey || !privateKey) {
    // Notices stay in the inbox of the app: nothing else depends on this.
    return reply(200, { skipped: true, reason: 'VAPID_NOT_CONFIGURED' });
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return reply(200, { skipped: true, reason: 'DATABASE_NOT_CONFIGURED' });
  }
  try {
    const keys = { publicKey, privateKey, subject: env.VAPID_SUBJECT || env.SUPABASE_URL };
    const summary = await dispatchPending(env, keys, deps);
    deps.log('push_dispatched', { ...summary });
    // How much everybody is told is nobody's business.
    return reply(200, caller === 'server' ? { skipped: false, ...summary } : { skipped: false });
  } catch (error) {
    deps.log('dispatch_failed', { error: error instanceof Error ? error.message : 'unknown' });
    return reply(502, { code: 'DISPATCH_FAILED' });
  }
}

/** As in services/worker-proxy: other websites get a 403, and calls without Origin (the schedule) pass. */
export async function handleRequest(
  request: Request,
  env: DispatchEnv,
  deps: DispatchDeps,
): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (origin !== null && !parseAllowedOrigins(env.ALLOWED_ORIGINS).has(origin)) {
    const refusal = reply(403, { code: 'FORBIDDEN_ORIGIN' });
    refusal.headers.set('Vary', 'Origin');
    return refusal;
  }
  const response =
    request.method === 'OPTIONS'
      ? new Response(null, { status: 204, headers: PREFLIGHT_HEADERS })
      : await dispatch(request, env, deps);
  if (origin !== null) response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Vary', 'Origin');
  return response;
}
