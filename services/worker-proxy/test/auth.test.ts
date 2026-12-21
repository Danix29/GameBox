import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeToken, setup, USER } from './helpers.ts';

const PATH = '/api/steam/owned?steamId=76561197960435530';
const steamGames = () => Response.json({ response: { game_count: 0 } });

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

describe('authentication', () => {
  it.each([
    ['/api/bgg/collection?username=ana', 'GET'],
    ['/api/bgg/thing?ids=13', 'GET'],
    [PATH, 'GET'],
    ['/api/igdb/search?q=portal', 'GET'],
    ['/api/igdb/game/72', 'GET'],
    ['/api/translate', 'POST'],
    ['/api/unknown', 'GET'],
  ])('%s needs a token', async (path, method) => {
    const app = setup();
    const response = await app.call(path, { method, headers: { Authorization: '' } });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: 'UNAUTHORIZED' });
    expect(app.calls).toHaveLength(0);
    expect(app.authCalls).toHaveLength(0);
  });

  it.each([
    ['garbage', 'x.y.z'],
    ['two parts', 'a.b'],
    ['a header injection', `${makeToken()} evil`],
    ['another issuer', makeToken({ iss: 'https://evil.supabase.co/auth/v1' })],
    ['another audience', makeToken({ aud: 'anon' })],
    ['an expired one', makeToken({ exp: 1 })],
    ['no subject', makeToken({ sub: 'me' })],
  ])('rejects %s without asking Supabase', async (_name, token) => {
    const app = setup();
    expect((await app.call(PATH, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(401);
    expect(app.authCalls).toHaveLength(0);
  });

  it('rejects a forged signature because Supabase does', async () => {
    const app = setup([steamGames()], {}, () => Response.json({ code: 403 }, { status: 403 }));
    expect((await app.call(PATH)).status).toBe(401);
    expect(app.calls).toHaveLength(0);
  });

  it('rejects an answer about someone else', async () => {
    const app = setup([steamGames()], {}, () => Response.json({ id: USER.replace('3', '4') }));
    expect((await app.call(PATH)).status).toBe(401);
  });

  it('asks Supabase once a minute per token', async () => {
    const app = setup([steamGames()]);
    expect((await app.call(PATH)).status).toBe(200);
    await app.call(PATH);
    expect(app.authCalls).toHaveLength(1);
    expect(app.authCalls[0]?.url).toBe('https://project.supabase.co/auth/v1/user');
    expect(app.authCalls[0]?.init.headers).toMatchObject({ apikey: 'anon-key' });
    await app.call(PATH, { headers: { Authorization: `Bearer ${makeToken({ jti: 'other' })}` } });
    expect(app.authCalls).toHaveLength(2);
    app.advance(60_001);
    await app.call(PATH);
    expect(app.authCalls).toHaveLength(3);
  });

  it('does not remember a token beyond its expiry', async () => {
    const app = setup([steamGames()]);
    const headers = { Authorization: `Bearer ${makeToken({ exp: Date.UTC(2026, 11, 21, 19) / 1000 + 10 })}` };
    expect((await app.call(PATH, { headers })).status).toBe(200);
    app.advance(11_000);
    expect((await app.call(PATH, { headers })).status).toBe(401);
  });

  it.each([
    ['is down', () => new Error('offline')],
    ['fails', () => new Response('', { status: 500 })],
    ['is rate limited', () => new Response('', { status: 429 })],
  ])('fails closed when Supabase %s', async (_name, auth) => {
    const app = setup([steamGames()], {}, auth);
    const response = await app.call(PATH);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'AUTH_UNAVAILABLE' });
  });

  it('fails closed on a malformed answer or without configuration', async () => {
    expect((await setup([], {}, () => Response.json({})).call(PATH)).status).toBe(502);
    expect((await setup([], {}, () => new Response('<html>')).call(PATH)).status).toBe(502);
    for (const missing of [{ SUPABASE_URL: '' }, { SUPABASE_ANON_KEY: '' }]) {
      const response = await setup([], missing).call(PATH);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ code: 'AUTH_NOT_CONFIGURED' });
    }
  });
});

describe('rate limits', () => {
  const limiter = (blocked: string) => {
    const keys: string[] = [];
    return { keys, limit: ({ key }: { key: string }) => { keys.push(key); return Promise.resolve({ success: !key.startsWith(blocked) }); } };
  };

  it('counts by address before looking at the token', async () => {
    const API_LIMITER = limiter('ip:');
    const app = setup([], { API_LIMITER });
    const response = await app.call(PATH, { headers: { 'CF-Connecting-IP': '203.0.113.7' } });
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('Access-Control-Expose-Headers')).toBe('Retry-After');
    expect(API_LIMITER.keys).toEqual(['ip:203.0.113.7']);
    expect(app.authCalls).toHaveLength(0);
  });
  it('then by person', async () => {
    const API_LIMITER = limiter('user:');
    const app = setup([], { API_LIMITER });
    expect((await app.call(PATH)).status).toBe(429);
    expect(API_LIMITER.keys).toEqual(['ip:unknown', `user:${USER}`]);
    expect(app.calls).toHaveLength(0);
  });
  it('is stricter with translations', async () => {
    const app = setup([], { TRANSLATE_LIMITER: limiter('user:') });
    const response = await app.call('/api/translate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"hi"}',
    });
    expect(response.status).toBe(429);
    expect(app.calls).toHaveLength(0);
  });
});

describe('routing', () => {
  it('rejects unknown paths and methods', async () => {
    expect((await setup().call('/api/unknown')).status).toBe(404);
    expect((await setup().call('/api/bgg/thing/13?ids=1')).status).toBe(404);
    const response = await setup().call('/api/translate');
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('POST');
  });
  it('hides unexpected errors and logs no secrets', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = setup([], { API_LIMITER: { limit: () => Promise.reject(new Error('boom')) } });
    const response = await app.call(PATH);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: 'INTERNAL_ERROR' });
    expect(log.mock.calls.flat().join()).toContain('boom');
    expect(log.mock.calls.flat().join()).not.toContain('steamId');
  });
});
