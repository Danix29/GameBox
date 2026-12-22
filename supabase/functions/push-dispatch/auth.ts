import { utf8 } from './encoding.ts';
import { REQUEST_TIMEOUT_MS, type DispatchDeps, type DispatchEnv } from './env.ts';

/** A shorter secret could be guessed. */
const SECRET_MIN_LENGTH = 32;

export type Caller = 'server' | 'person';

/** Compares digests, so the time it takes says nothing about the secret. */
async function isSameText(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all(
    [a, b].map(async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text)))),
  );
  return left?.reduce((diff, byte, index) => diff | (byte ^ (right?.[index] ?? 0)), 0) === 0;
}

/** Who is calling, or null. Supabase Auth checks the session of a person. */
export async function identifyCaller(
  request: Request,
  env: DispatchEnv,
  deps: DispatchDeps,
): Promise<Caller | null> {
  const token = /^Bearer ([\w.-]{1,4096})$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return null;
  const secret = env.PUSH_DISPATCH_SECRET ?? '';
  if (secret.length >= SECRET_MIN_LENGTH && (await isSameText(token, secret))) return 'server';
  // The public key is also a token, but it is nobody's session.
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || token === env.SUPABASE_ANON_KEY) return null;
  const response = await deps
    .fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    .catch(() => null);
  if (!response?.ok) return null;
  const user: unknown = await response.json().catch(() => null);
  return typeof user === 'object' && user !== null && 'id' in user && typeof user.id === 'string'
    ? 'person'
    : null;
}
