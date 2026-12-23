import { z } from 'zod';
import type { Deps, Env } from './env.ts';
import { ProxyError } from './errors.ts';
import { callProvider, readProviderJson } from './upstream.ts';

export const scanQuerySchema = z
  .strictObject({ bypassSoftLimit: z.enum(['true', 'false']).default('false') })
  .transform(({ bypassSoftLimit }) => ({ bypassSoftLimit: bypassSoftLimit === 'true' }));

/** Result of register_shelf_scan(). */
const countSchema = z.object({
  allowed: z.boolean(),
  used: z.number().int(),
  limit: z.number().int(),
  can_bypass: z.boolean(),
});

/**
 * Counts the scan in the database, as the person who asks for it: the Worker has no key of its
 * own there. Without an answer there is no scan.
 */
export async function registerScan(
  deps: Deps,
  env: Env,
  authorization: string,
  bypassSoftLimit: boolean,
): Promise<{ used: number; limit: number }> {
  const unavailable = () => new ProxyError(503, 'AUTH_UNAVAILABLE');
  const response = await callProvider(deps, 'supabase', `${env.SUPABASE_URL ?? ''}/rest/v1/rpc/register_shelf_scan`, {
    method: 'POST',
    headers: { Authorization: authorization, apikey: env.SUPABASE_ANON_KEY ?? '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ bypass_soft_limit: bypassSoftLimit }),
  }).catch(() => {
    throw unavailable();
  });
  const body = await readProviderJson('supabase', response);
  if (!response.ok) {
    const isMinor = z.object({ message: z.literal('adults_only') }).safeParse(body).success;
    throw isMinor ? new ProxyError(403, 'ADULTS_ONLY') : unavailable();
  }
  const count = countSchema.safeParse(body).data;
  if (!count) throw unavailable();
  const { allowed, used, limit, can_bypass: canBypass } = count;
  if (!allowed) {
    throw new ProxyError(429, canBypass ? 'SOFT_LIMIT_REACHED' : 'HARD_LIMIT_REACHED', {
      details: { canBypass, used, limit },
    });
  }
  return { used, limit };
}
