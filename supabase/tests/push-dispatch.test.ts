import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PUSH_CATEGORY_OF } from '../../packages/core/src/index.ts';
import { CATEGORY_OF, wantsNotice, type PendingNotice, type PushDevice } from '../functions/push-dispatch/dispatch.ts';
import { fromBase64Url, toBase64Url, utf8, type Bytes } from '../functions/push-dispatch/encoding.ts';
import type { DispatchEnv } from '../functions/push-dispatch/env.ts';
import { handleRequest } from '../functions/push-dispatch/handler.ts';
import { parseAllowedOrigins } from '../functions/push-dispatch/origins.ts';
import { read } from './database.ts';
import { buildPushRequest, encryptPayload, isPushEndpoint, signVapidHeader, type VapidKeys } from '../functions/push-dispatch/web-push.ts';

const NOW = Date.parse('2026-12-22T20:00:00Z');
const URL_BASE = 'https://project.supabase.co';
const SECRET = 's'.repeat(40);
const P256 = { name: 'ECDH', namedCurve: 'P-256' };

const raw = async (key: CryptoKey) => new Uint8Array(await crypto.subtle.exportKey('raw', key));
const importPrivate = (publicKey: string, d: string) => {
  const point = fromBase64Url(publicKey);
  return crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: toBase64Url(point.subarray(1, 33)), y: toBase64Url(point.subarray(33)), d },
    P256, true, ['deriveBits']);
};
const hkdf = async (secret: Bytes, salt: Bytes, info: Bytes, length: number) =>
  new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info },
    await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), length * 8));
const join = (...parts: Uint8Array[]): Bytes => Uint8Array.from(parts.flatMap((part) => [...part]));

/** What a browser does with a message. Written apart from the code under test. */
async function decrypt(body: Bytes, privateKey: CryptoKey, publicKey: Bytes, auth: Bytes): Promise<string> {
  const salt = body.slice(0, 16);
  const sender = body.slice(21, 21 + (body[20] ?? 0));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', sender, P256, false, []) }, privateKey, 256));
  const material = await hkdf(shared, auth, join(utf8('WebPush: info\0'), publicKey, sender), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(material, salt, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  const iv = await hkdf(material, salt, utf8('Content-Encoding: nonce\0'), 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body.slice(21 + sender.length)));
  expect(plain.at(-1)).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

let vapid: VapidKeys;
let browser: { keys: CryptoKeyPair; publicKey: Bytes; auth: Bytes; device: PushDevice };
let env: DispatchEnv;

beforeAll(async () => {
  const signing = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { d } = await crypto.subtle.exportKey('jwk', signing.privateKey);
  vapid = { publicKey: toBase64Url(await raw(signing.publicKey)), privateKey: d ?? '', subject: URL_BASE };
  const keys = await crypto.subtle.generateKey(P256, true, ['deriveBits']);
  const publicKey = await raw(keys.publicKey);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  browser = { keys, publicKey, auth, device: {
    id: 'device-1', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: toBase64Url(publicKey),
    auth: toBase64Url(auth), prefs: { tinder: true, borrows: true, friends: true, achievements: true } } };
  env = {
    SUPABASE_URL: URL_BASE, SUPABASE_ANON_KEY: 'anon.public.key', SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, PUSH_DISPATCH_SECRET: SECRET,
    ALLOWED_ORIGINS: 'https://gamebox.test, https://localhost',
  };
});

describe('encryptPayload', () => {
  it('gives the bytes of the example in RFC 8291', async () => {
    const publicKey = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
    const body = await encryptPayload(
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      'When I grow up, I want to be a watermelon',
      {
        salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'),
        keys: {
          publicKey: await crypto.subtle.importKey('raw', fromBase64Url(publicKey), P256, true, []),
          privateKey: await importPrivate(publicKey, 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
        },
      },
    );
    expect(toBase64Url(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });

  it('can be read by the browser, and never repeats itself', async () => {
    const text = '¡Match! 🎲 Catan';
    const [one, two] = await Promise.all([encryptPayload(browser.device, text), encryptPayload(browser.device, text)]);
    expect(await decrypt(one, browser.keys.privateKey, browser.publicKey, browser.auth)).toBe(text);
    expect(toBase64Url(one)).not.toBe(toBase64Url(two));
    const stranger = await crypto.subtle.generateKey(P256, true, ['deriveBits']);
    await expect(decrypt(one, stranger.privateKey, browser.publicKey, browser.auth)).rejects.toThrow();
  });

  it('refuses broken keys and messages that do not fit', async () => {
    await expect(encryptPayload({ ...browser.device, p256dh: 'AAAA' }, 'x')).rejects.toThrow('invalid_public_key');
    await expect(encryptPayload(browser.device, 'x'.repeat(4000))).rejects.toThrow('payload_too_large');
    await expect(encryptPayload(browser.device, 'x'.repeat(3993))).resolves.toHaveLength(4096);
  });
});

describe('signVapidHeader', () => {
  it('signs with ES256 a token for that service alone', async () => {
    const header = await signVapidHeader(vapid, 'https://web.push.apple.com/some/device?x=1', NOW);
    const [, token = '', key] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(header) ?? [];
    const [head = '', claims = '', signature = ''] = token.split('.');
    const read = (part: string): unknown => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
    expect(key).toBe(vapid.publicKey);
    expect(read(head)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(read(claims)).toEqual({ aud: 'https://web.push.apple.com', exp: NOW / 1000 + 12 * 3600, sub: URL_BASE });
    const publicKey = await crypto.subtle.importKey('raw', fromBase64Url(vapid.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const verify = (text: string) =>
      crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, fromBase64Url(signature), utf8(text));
    expect(await verify(`${head}.${claims}`)).toBe(true);
    expect(await verify(`${head}.${claims}x`)).toBe(false);
  });

  it('writes the request as the services expect it', async () => {
    const request = await buildPushRequest(browser.device, '{}', vapid, NOW);
    expect([request.method, request.url, request.redirect]).toEqual(['POST', browser.device.endpoint, 'manual']);
    expect(Object.fromEntries(request.headers)).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: '86400' });
  });
});

describe('isPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc', 'https://jmt17.google.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://web.push.apple.com/abc?x=1',
    'https://db5p.notify.windows.com/w/?token=a%2fb',
  ])('knows %s', (endpoint) => expect(isPushEndpoint(endpoint)).toBe(true));

  it.each([
    '', 'not an address', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x',
    'https://fcm.googleapis.com:443/x', 'https://user:pass@fcm.googleapis.com/x', 'https://fcm.googleapis.com@evil.test/x',
    'https://evil.test/https://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evilpush.apple.com/x',
    'https://127.0.0.1/x', 'https://169.254.169.254/latest/meta-data/', 'https://[::1]/x', 'https://10.0.0.1/x', 'https://localhost/x',
    'https://project.supabase.co/rest/v1/profiles', 'https://fcm.googleapis.com\\@evil.test/x', ' https://fcm.googleapis.com/x',
    'file:///etc/passwd', `https://fcm.googleapis.com/${'x'.repeat(1000)}`,
  ])('refuses %j', async (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
    await expect(buildPushRequest({ ...browser.device, endpoint }, '{}', vapid, NOW)).rejects.toThrow('invalid_endpoint');
  });

  it('is the list of the database', () => {
    const migration = read('../migrations/0008_phase4_history_elo_loans_achievements.sql');
    for (const host of ['fcm.googleapis.com', 'jmt17.google.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']) {
      expect(migration).toContain(host.replaceAll('.', '\\.'));
    }
  });
});

describe('preferences', () => {
  it('uses the same categories as the app', () => {
    expect(CATEGORY_OF).toEqual(PUSH_CATEGORY_OF);
  });
  it('only stops at an explicit no', () => {
    expect(wantsNotice({ prefs: { tinder: false } }, 'tinder_match')).toBe(false);
    expect(wantsNotice({ prefs: { tinder: false } }, 'achievement')).toBe(true);
    expect(wantsNotice({ prefs: {} }, 'unknown')).toBe(false);
  });
});

describe('handleRequest', () => {
  const notice = (changes: Partial<PendingNotice> = {}): PendingNotice => ({
    id: 'notice-1', kind: 'tinder_match', title: '¡Match!', body: 'Toca Catan', payload: { game_id: 'g', actor_id: 'secret-person' },
    subscriptions: [browser.device], ...changes });
  const device = (id: string, prefs: Record<string, boolean> = {}): PushDevice => ({
    ...browser.device, id, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, prefs: { ...browser.device.prefs, ...prefs } });

  /** Stands for Supabase and the push services. */
  function setUp(notices: PendingNotice[], statusOf: (id: string) => number | Error = () => 201, changes: Partial<DispatchEnv> = {}) {
    const pushed: { id: string; body: Bytes }[] = [];
    const settled: unknown[] = [];
    const calls: string[] = [];
    const log = vi.fn();
    const fakeFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init);
      const { host, pathname } = new URL(request.url);
      calls.push(pathname);
      if (pathname === '/auth/v1/user') {
        return request.headers.get('authorization') === 'Bearer good.user.token' ? Response.json({ id: 'user' }) : new Response(null, { status: 403 });
      }
      if (host === new URL(URL_BASE).host) {
        expect(request.headers.get('authorization')).toBe('Bearer service-key');
        if (pathname.endsWith('/claim_push_notifications')) return Response.json(notices);
        settled.push(await request.json());
        return new Response(null, { status: 204 });
      }
      const id = pathname.split('/').at(-1) ?? '';
      const status = statusOf(id);
      if (status instanceof Error) throw status;
      pushed.push({ id, body: new Uint8Array(await request.arrayBuffer()) });
      return new Response(null, { status });
    });
    const run = (init: RequestInit = { method: 'POST', headers: { Authorization: `Bearer ${SECRET}` } }) =>
      handleRequest(new Request('https://f.test/push-dispatch', init), { ...env, ...changes }, { fetch: fakeFetch as typeof fetch, now: () => NOW, log });
    return { run, pushed, settled, calls, log };
  }

  it('sends what is pending and says how it went', async () => {
    const { run, pushed, settled } = setUp([notice({ subscriptions: [device('a'), device('b')] })]);
    const response = await run();
    expect([response.status, await response.json()]).toEqual([200, { skipped: false, sent: 2, expired: 0, retried: 0 }]);
    const message = await decrypt(pushed[0]?.body as Bytes, browser.keys.privateKey, browser.publicKey, browser.auth);
    expect(JSON.parse(message)).toEqual({ id: 'notice-1', kind: 'tinder_match', title: '¡Match!', body: 'Toca Catan', payload: { game_id: 'g' } });
    expect(settled).toEqual([]);
  });

  it('respects what each device wants to hear', async () => {
    const { run, pushed } = setUp([
      notice({ subscriptions: [device('a', { tinder: false }), device('b')] }),
      notice({ id: 'notice-2', kind: 'achievement', subscriptions: [device('a', { tinder: false })] }),
    ]);
    await run();
    expect(pushed.map(({ id }) => id).sort()).toEqual(['a', 'b']);
  });

  it.each([404, 410])('forgets a device that answers %i', async (status) => {
    const { run, settled } = setUp([notice({ subscriptions: [device('old'), device('new')] })], (id) => (id === 'old' ? status : 201));
    expect(await (await run()).json()).toMatchObject({ sent: 1, expired: 1, retried: 0 });
    expect(settled).toEqual([{ expired_subscription_ids: ['old'], retry_ids: [] }]);
  });

  it.each<[string, number | Error]>([['429', 429], ['500', 503], ['no network', new TypeError('failed')]])(
    'leaves for later what failed with %s', async (_, failure) => {
      const { run, settled, log } = setUp([notice()], () => failure);
      expect(await (await run()).json()).toMatchObject({ sent: 0, retried: 1 });
      expect(settled).toEqual([{ expired_subscription_ids: [], retry_ids: ['notice-1'] }]);
      expect(JSON.stringify(log.mock.calls)).not.toContain('fcm/send');
    });

  it('does not repeat a notice that reached another device, nor insist when it is refused', async () => {
    const one = setUp([notice({ subscriptions: [device('a'), device('b')] })], (id) => (id === 'a' ? 201 : 500));
    expect(await (await one.run()).json()).toMatchObject({ sent: 1, retried: 0 });
    const two = setUp([notice()], () => 400);
    expect(await (await two.run()).json()).toMatchObject({ sent: 0, retried: 0 });
    expect([...one.settled, ...two.settled]).toEqual([]);
  });

  it('survives a device with broken keys', async () => {
    const { run, pushed } = setUp([notice({ subscriptions: [{ ...device('a'), p256dh: 'AA' }, device('b')] })]);
    expect((await run()).status).toBe(200);
    expect(pushed.map(({ id }) => id)).toEqual(['b']);
  });

  it('writes to nobody but the push services, and does not insist', async () => {
    const { run, pushed, settled, calls, log } = setUp([
      notice({ subscriptions: [{ ...device('a'), endpoint: 'https://169.254.169.254/latest/a' }, device('b')] }),
      notice({ id: 'notice-2', subscriptions: [{ ...device('c'), endpoint: 'https://evil.test/c' }] }),
    ]);
    expect(await (await run()).json()).toEqual({ skipped: false, sent: 1, expired: 0, retried: 0 });
    expect([pushed.map(({ id }) => id), settled]).toEqual([['b'], []]);
    expect(calls).toEqual(['/rest/v1/rpc/claim_push_notifications', '/fcm/send/b']);
    expect(log).toHaveBeenCalledWith('push_failed', { error: 'invalid_endpoint' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('evil.test');
  });

  it('lets a person with a session ask for it, without telling them about the rest', async () => {
    const { run, pushed } = setUp([notice()]);
    const response = await run({ method: 'POST', headers: { Authorization: 'Bearer good.user.token' } });
    expect([response.status, await response.json()]).toEqual([200, { skipped: false }]);
    expect(pushed).toHaveLength(1);
  });

  it.each<[string, Record<string, string>]>([
    ['nothing', {}], ['a wrong secret', { Authorization: `Bearer ${'x'.repeat(40)}` }],
    ['the public key', { Authorization: 'Bearer anon.public.key' }], ['another scheme', { Authorization: `Basic ${SECRET}` }],
  ])('refuses a call with %s', async (_, headers) => {
    const { run, calls } = setUp([notice()]);
    expect((await run({ method: 'POST', headers })).status).toBe(401);
    expect(calls.filter((path) => path !== '/auth/v1/user')).toEqual([]);
  });

  it('does not take a short or missing secret as valid', async () => {
    for (const secret of ['', 'short']) {
      const { run } = setUp([notice()], undefined, { PUSH_DISPATCH_SECRET: secret });
      expect((await run({ method: 'POST', headers: { Authorization: `Bearer ${secret || 'undefined'}` } })).status).toBe(401);
    }
  });

  it.each(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'] as const)('does nothing without %s, and touches nothing', async (name) => {
    const { run, calls } = setUp([notice()], undefined, { [name]: '' });
    const response = await run();
    expect([response.status, await response.json()]).toEqual([200, { skipped: true, reason: 'VAPID_NOT_CONFIGURED' }]);
    expect(calls).toEqual([]);
  });

  it('says when the database key is missing or the database fails', async () => {
    const missing = await setUp([], undefined, { SUPABASE_SERVICE_ROLE_KEY: undefined }).run();
    expect(await missing.json()).toEqual({ skipped: true, reason: 'DATABASE_NOT_CONFIGURED' });
    const failing = await handleRequest(new Request('https://f.test/', { method: 'POST', headers: { Authorization: `Bearer ${SECRET}` } }), env,
      { fetch: () => Promise.resolve(new Response(null, { status: 500 })), now: () => NOW, log: () => undefined });
    expect([failing.status, await failing.json()]).toEqual([502, { code: 'DISPATCH_FAILED' }]);
  });

  it('answers only the browsers of the app, and refuses other methods', async () => {
    const { run } = setUp([]);
    const origin = 'https://gamebox.test';
    const preflight = await run({ method: 'OPTIONS', headers: { Origin: origin } });
    expect([preflight.status, preflight.headers.get('Access-Control-Allow-Origin'), preflight.headers.get('Vary')]).toEqual([204, origin, 'Origin']);
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('authorization');
    const call = await run({ method: 'POST', headers: { Origin: 'https://localhost', Authorization: 'Bearer good.user.token' } });
    expect([call.status, call.headers.get('Access-Control-Allow-Origin')]).toEqual([200, 'https://localhost']);
    const scheduled = await run();
    expect([scheduled.status, scheduled.headers.get('Access-Control-Allow-Origin')]).toEqual([200, null]);
    expect((await run({ method: 'GET' })).status).toBe(405);
  });

  it('expects the public web and the native apps, like the Worker', () => {
    const originsIn = (path: string) =>
      parseAllowedOrigins(/^ALLOWED_ORIGINS ?= ?"?([^"\r\n]*)/m.exec(readFileSync(new URL(path, import.meta.url), 'utf8'))?.[1]);
    const published = ['https://danix29.github.io', 'https://localhost', 'https://tauri.localhost'];
    expect([...originsIn('../functions/push-dispatch/.env.example')]).toEqual(published);
    expect([...originsIn('../../services/worker-proxy/wrangler.toml')].sort()).toEqual(
      [...published, 'http://localhost:3000', 'http://localhost:4173'].sort(),
    );
  });

  it.each<[string, string, string | undefined]>([
    ['another website', 'https://evil.test', undefined], ['a sandboxed page', 'null', undefined],
    ['anyone while there is no list', 'https://gamebox.test', ''], ['anyone with a wildcard', 'https://evil.test', '*'],
    ['anyone with a wrong entry', 'https://gamebox.test', 'https://gamebox.test/app'],
  ])('refuses %s, even with a session', async (_, origin, allowed) => {
    const { run, calls } = setUp([notice()], undefined, allowed === undefined ? {} : { ALLOWED_ORIGINS: allowed });
    for (const method of ['POST', 'OPTIONS']) {
      const response = await run({ method, headers: { Origin: origin, Authorization: 'Bearer good.user.token' } });
      expect([response.status, response.headers.get('Access-Control-Allow-Origin')]).toEqual([403, null]);
    }
    expect(calls).toEqual([]);
  });
});
