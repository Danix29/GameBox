import { describe, expect, it } from 'vitest';
import { parseAllowedOrigins } from '../src/cors.ts';
import type { Env } from '../src/env.ts';
import worker from '../src/index.ts';

const APP = 'https://gamebox.example';
const env: Env = { ALLOWED_ORIGINS: `${APP}, http://localhost:3000` };

const call = (path: string, init: RequestInit = {}, workerEnv: Env = env) =>
  Promise.resolve(worker.fetch(new Request(`https://proxy.example${path}`, init), workerEnv));

describe('GET /health', () => {
  it('answers without Origin and without CORS headers', async () => {
    const response = await call('/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', service: 'gamebox-proxy' });
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
  it('reflects an allowed origin exactly', async () => {
    const response = await call('/health', { headers: { Origin: APP } });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP);
    expect(response.headers.get('Vary')).toBe('Origin');
  });
  it('rejects other methods', async () => {
    const response = await call('/health', { method: 'POST' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
  });
});

describe('CORS', () => {
  it.each([
    'https://evil.example',
    `${APP}.evil.example`,
    'http://gamebox.example',
    `${APP}:8443`,
    'null',
  ])('blocks %s', async (origin) => {
    const response = await call('/health', { headers: { Origin: origin } });
    expect(response.status).toBe(403);
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
  });
  it('answers an allowed preflight and blocks the rest', async () => {
    const allowed = await call('/health', { method: 'OPTIONS', headers: { Origin: APP } });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('Access-Control-Allow-Methods')).toBe('GET, OPTIONS');
    const blocked = await call('/health', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    });
    expect(blocked.status).toBe(403);
  });
  it('fails closed when nothing is configured', async () => {
    const response = await call('/health', { headers: { Origin: APP } }, { ALLOWED_ORIGINS: '' });
    expect(response.status).toBe(403);
  });
  it('ignores wildcards and malformed entries', () => {
    expect([...parseAllowedOrigins(`*, ${APP}/, null, ftp://x.example, ${APP}`)]).toEqual([APP]);
    expect(parseAllowedOrigins(undefined).size).toBe(0);
  });
});

it('returns 404 for unknown routes', async () => {
  expect((await call('/bgg/collection')).status).toBe(404);
});
