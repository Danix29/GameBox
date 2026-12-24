import * as z from 'zod/mini';
import type { Deps, Env } from './env.ts';
import { ProxyError } from './errors.ts';
import { TtlCache } from './ttl-cache.ts';
import { callProvider, providerFailure, readProviderJson } from './upstream.ts';

const CACHE_TTL_MS = 60_000;

const claimsSchema = z.object({
  sub: z.uuid(),
  exp: z.number(),
  aud: z.union([z.string(), z.array(z.string())]),
  iss: z.string(),
});
const userSchema = z.object({ id: z.uuid() });

const unauthorized = () => new ProxyError(401, 'UNAUTHORIZED');

function decodeClaims(token: string): z.infer<typeof claimsSchema> | null {
  const payload = /^[\w-]+\.([\w-]+)\.[\w-]+$/.exec(token)?.[1];
  if (!payload) return null;
  try {
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), (char) =>
      char.charCodeAt(0),
    );
    return claimsSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data ?? null;
  } catch {
    return null;
  }
}

async function fingerprint(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Returns the user id behind a Supabase access token.
 * The claims are only read to discard hopeless tokens; Supabase Auth checks the signature
 * and that the account still exists. Valid answers are remembered for a minute.
 */
export function createAuthenticator(deps: Deps): (request: Request, env: Env) => Promise<string> {
  const verified = new TtlCache<string>(1000, deps.now);

  return async (request, env) => {
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) throw new ProxyError(503, 'AUTH_NOT_CONFIGURED');
    const token = /^Bearer ([\w.-]{1,4096})$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
    const claims = token ? decodeClaims(token) : null;
    if (
      !token ||
      !claims ||
      claims.exp * 1000 <= deps.now() ||
      claims.iss !== `${env.SUPABASE_URL}/auth/v1` ||
      ![claims.aud].flat().includes('authenticated')
    ) {
      throw unauthorized();
    }

    const key = await fingerprint(token);
    const known = verified.get(key);
    if (known) return known;

    const response = await callProvider(deps, 'supabase', `${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
    }).catch(() => null);
    if (response && response.status >= 400 && response.status < 500 && response.status !== 429) {
      throw unauthorized();
    }
    if (!response?.ok) throw new ProxyError(503, 'AUTH_UNAVAILABLE');
    const user = userSchema.safeParse(await readProviderJson('supabase', response));
    if (!user.success) throw providerFailure('supabase', response);
    if (user.data.id !== claims.sub) throw unauthorized();

    verified.set(key, claims.sub, Math.min(CACHE_TTL_MS, claims.exp * 1000 - deps.now()));
    return claims.sub;
  };
}
