import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { AUTH_STORAGE_KEY } from './auth-storage.ts';
import { UserError } from './errors.ts';
import { createPushNudge } from './push-nudge.ts';

// Zod compiles validators with `new Function`, which our CSP forbids.
z.config({ jitless: true });

const configSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(1),
});

function connect() {
  const config = configSchema.safeParse(import.meta.env);
  if (!config.success) {
    throw new UserError('Falta configurar Supabase. Copia .env.example a .env.local y complétalo.');
  }
  return createClient(config.data.VITE_SUPABASE_URL, config.data.VITE_SUPABASE_ANON_KEY, {
    // PKCE returns ?code=, which does not clash with the hash router.
    auth: { flowType: 'pkce', storageKey: AUTH_STORAGE_KEY },
    // Built-in retries wait several seconds; offline we want the local copy right away.
    db: { retry: false },
  });
}

let client: ReturnType<typeof connect> | undefined;
export const supabase = () => (client ??= connect());

interface Result {
  data: unknown;
  error: unknown;
}

export async function unwrap(request: PromiseLike<Result>): Promise<unknown> {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

/** Public half of the VAPID pair. Without it Web Push does not exist, and nothing calls it. */
export const PUSH_PUBLIC_KEY: string = import.meta.env['VITE_VAPID_PUBLIC_KEY'] ?? '';

const nudgePush = createPushNudge(() => supabase().functions.invoke('push-dispatch'));

export async function rpc(name: string, args?: Record<string, unknown>): Promise<unknown> {
  const data = await unwrap(supabase().rpc(name, args));
  if (PUSH_PUBLIC_KEY) nudgePush(name);
  return data;
}

export function check<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new UserError(message);
  return result.data;
}
