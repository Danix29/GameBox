import { identifyCaller } from './auth.ts';
import { dispatchPending } from './dispatch.ts';
import type { DispatchDeps, DispatchEnv } from './env.ts';

/** Any origin: there are no cookies, and without a session the answer is always 401. */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (status: number, body: object): Response =>
  Response.json(body, { status, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } });

export async function handleRequest(
  request: Request,
  env: DispatchEnv,
  deps: DispatchDeps,
): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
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
