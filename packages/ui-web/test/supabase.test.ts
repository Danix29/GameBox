import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const SESSION = { access_token: 'my-token', user: { id: 'me' }, expires_at: 9e9, expires_in: 9e9, refresh_token: 'r' };
const server = vi.fn((..._request: Parameters<typeof fetch>) => Promise.resolve(Response.json([])));
let load: () => Promise<typeof import('../src/lib/supabase.ts')>;

beforeEach(() => {
  vi.resetModules();
  server.mockClear();
  vi.stubGlobal('fetch', server);
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
  load = () => import('../src/lib/supabase.ts');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const sent = (index = 0) => {
  const [url, init] = server.mock.calls[index] ?? [];
  return { url: String(url), method: init?.method, headers: new Headers(init?.headers) };
};
const signIn = (client: ReturnType<Awaited<ReturnType<typeof load>>['supabase']>) =>
  vi.spyOn(client.auth, 'getSession').mockResolvedValue({ data: { session: SESSION as never }, error: null });

it('signs what it asks with the session, or with the public key before signing in', async () => {
  const { rpc, supabase } = await load();
  await rpc('hello', { a: 1 });
  expect(sent().url).toBe('https://example.test/rest/v1/rpc/hello');
  expect(sent().headers.get('Authorization')).toBe('Bearer public-key');
  signIn(supabase());
  await rpc('hello');
  expect(sent(1).headers.get('Authorization')).toBe('Bearer my-token');
  expect(sent(1).headers.get('apikey')).toBe('public-key');
});

it('signs the covers too', async () => {
  const { supabase } = await load();
  signIn(supabase());
  const storage = await supabase().storage();
  await storage.from('manual-covers').download('a/b.webp');
  expect(sent().url).toBe('https://example.test/storage/v1/object/manual-covers/a/b.webp');
  expect(sent().headers.get('Authorization')).toBe('Bearer my-token');
  expect(await supabase().storage()).toBe(storage);
});

it('gives the channels every new token, and takes it away when leaving', async () => {
  const { supabase } = await load();
  const listen = vi.spyOn(supabase().auth, 'onAuthStateChange');
  const realtime = await supabase().realtime();
  expect(realtime.endpointURL()).toMatch(/^wss:\/\/example\.test\/realtime\/v1\/websocket\?.*apikey=public-key/);
  const setAuth = vi.spyOn(realtime, 'setAuth').mockResolvedValue();
  const tell = listen.mock.calls[0]?.[0];
  await tell?.('TOKEN_REFRESHED', { ...SESSION, access_token: 'new-token' } as never);
  expect(setAuth).toHaveBeenLastCalledWith('new-token');
  await tell?.('SIGNED_OUT', null);
  expect(setAuth).toHaveBeenLastCalledWith('public-key');
  await tell?.('USER_UPDATED', SESSION as never);
  expect(setAuth).toHaveBeenCalledTimes(2);
});

it('asks again for a piece that did not arrive', async () => {
  vi.doMock('@supabase/storage-js', () => {
    throw new Error('offline');
  });
  const { supabase } = await load();
  await expect(supabase().storage()).rejects.toThrow();
  vi.doUnmock('@supabase/storage-js');
  await expect(supabase().storage()).resolves.toBeDefined();
});
