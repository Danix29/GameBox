import { AuthClient } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';
import type { RealtimeClient } from '@supabase/realtime-js';
import type { StorageClient } from '@supabase/storage-js';
import * as z from 'zod/mini';
import { AUTH_STORAGE_KEY } from './auth-storage.ts';
import { UserError } from './errors.ts';
import { createPushNudge } from './push-nudge.ts';

// Zod compiles validators with `new Function`, which our CSP forbids.
z.config({ jitless: true });

const configSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_ANON_KEY: z.string().check(z.minLength(1)),
});

/**
 * The pieces of supabase-js, put together here so that the first screen does not wait for the ones
 * it does not use: realtime and storage are more than a third of it.
 */
function connect() {
  const config = configSchema.safeParse(import.meta.env);
  if (!config.success) {
    throw new UserError('Falta configurar Supabase. Copia .env.example a .env.local y complétalo.');
  }
  const { VITE_SUPABASE_ANON_KEY: key } = config.data;
  const urlOf = (service: string) => new URL(`${service}/v1`, config.data.VITE_SUPABASE_URL).href;

  const auth = new AuthClient({
    url: urlOf('auth'),
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    // PKCE returns ?code=, which does not clash with the hash router.
    flowType: 'pkce',
    storageKey: AUTH_STORAGE_KEY,
  });
  const getToken = async () => (await auth.getSession()).data.session?.access_token ?? key;
  /** Signs every request with the session of the moment. */
  const signedFetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('apikey', key);
    headers.set('Authorization', `Bearer ${await getToken()}`);
    return fetch(input, { ...init, headers });
  };

  let realtime: Promise<RealtimeClient> | undefined;
  let storage: Promise<StorageClient> | undefined;
  return {
    auth,
    signedFetch,
    urlOf,
    // Built-in retries wait several seconds; offline we want the local copy right away.
    rest: new PostgrestClient(urlOf('rest'), { fetch: signedFetch, retry: false }),
    realtime: () =>
      (realtime ??= import('@supabase/realtime-js').then(({ RealtimeClient }) => {
        const client = new RealtimeClient(urlOf('realtime').replace(/^http/, 'ws'), {
          params: { apikey: key },
          accessToken: getToken,
        });
        // The server closes a channel whose token expires. The token goes along because asking
        // for it from here would wait for the lock that this same notice holds.
        auth.onAuthStateChange((event, session) => {
          if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') void client.setAuth(session?.access_token);
          if (event === 'SIGNED_OUT') void client.setAuth(key);
        });
        return client;
      }).catch(forget(() => (realtime = undefined)))),
    storage: () =>
      (storage ??= import('@supabase/storage-js')
        .then(({ StorageClient }) => new StorageClient(urlOf('storage'), {}, signedFetch))
        .catch(forget(() => (storage = undefined)))),
  };
}

/** Without a connection the piece did not arrive: the next one who needs it asks again. */
const forget = (clear: () => void) => (error: unknown) => {
  clear();
  throw error;
};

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

const nudgePush = createPushNudge(() => {
  const { signedFetch, urlOf } = supabase();
  return signedFetch(`${urlOf('functions')}/push-dispatch`, { method: 'POST' });
});

export async function rpc(name: string, args?: Record<string, unknown>): Promise<unknown> {
  const data = await unwrap(supabase().rest.rpc(name, args));
  if (PUSH_PUBLIC_KEY) nudgePush(name);
  return data;
}

export function check<T>(schema: z.ZodMiniType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new UserError(message);
  return result.data;
}
