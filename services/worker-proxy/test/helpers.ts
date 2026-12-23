import type { Env } from '../src/env.ts';
import { createApp } from '../src/index.ts';

export const APP = 'https://gamebox.example';
export const USER = '3f0c5a52-6a53-4c39-9a7f-0d8f0f4b1a01';
const SUPABASE = 'https://project.supabase.co';
const START = Date.UTC(2026, 11, 21, 19);

const allow = { limit: () => Promise.resolve({ success: true }) };

export const baseEnv: Env = {
  ALLOWED_ORIGINS: `${APP}, http://localhost:3000`,
  API_LIMITER: allow,
  TRANSLATE_LIMITER: allow,
  MUSIC_LIMITER: allow,
  SCAN_LIMITER: allow,
  SUPABASE_URL: SUPABASE,
  SUPABASE_ANON_KEY: 'anon-key',
  BGG_BEARER_TOKEN: 'bgg-secret',
  STEAM_API_KEY: 'steam-secret',
  IGDB_CLIENT_ID: 'igdb-id',
  IGDB_CLIENT_SECRET: 'igdb-secret',
  DEEPL_API_KEY: 'deepl-secret',
  GEMINI_API_KEY: 'gemini-secret',
  YOUTUBE_API_KEY: 'youtube-secret',
};

export function makeToken(changes: Record<string, unknown> = {}): string {
  const encode = (value: unknown) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
  const claims = {
    sub: USER,
    aud: 'authenticated',
    iss: `${SUPABASE}/auth/v1`,
    exp: START / 1000 + 3600,
    name: 'Zoé ñ',
    ...changes,
  };
  return `${encode({ alg: 'ES256' })}.${encode(claims)}.c2lnbmF0dXJl`;
}

export interface Call {
  url: string;
  init: RequestInit;
}
type Answer = Response | Error;

/** An app with a fake clock and scripted provider answers. The last answer repeats. */
export function setup(answers: Answer[] = [], changes: Partial<Env> = {}, auth: () => Answer = () => Response.json({ id: USER }), quota: () => Answer = () => Response.json({ allowed: true, used: 1, limit: 15, can_bypass: false })) {
  const env: Env = { ...baseEnv, ...changes };
  const calls: Call[] = [];
  const authCalls: Call[] = [];
  const quotaCalls: Call[] = [];
  const sleeps: number[] = [];
  let now = START;
  let isFrozen = false;
  const nextAnswer = () => {
    const last = answers[0];
    if (answers.length > 1) return answers.shift();
    return last instanceof Response ? last.clone() : last;
  };
  const app = createApp({
    fetch: (url, init) => {
      const isAuth = url.startsWith(`${SUPABASE}/auth/`);
      const isQuota = url.startsWith(`${SUPABASE}/rest/`);
      (isAuth ? authCalls : isQuota ? quotaCalls : calls).push({ url, init });
      const answer = isAuth ? auth() : isQuota ? quota() : nextAnswer();
      if (!answer) throw new Error('unexpected call');
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
    sleep: (ms) => {
      sleeps.push(ms);
      if (!isFrozen) now += ms;
      return Promise.resolve();
    },
    now: () => now,
  });
  return {
    calls,
    authCalls,
    quotaCalls,
    sleeps,
    advance: (ms: number) => { now += ms; },
    freeze: () => { isFrozen = true; },
    call: async (path: string, init: RequestInit = {}) =>
      app.fetch(
        new Request(`https://proxy.example${path}`, {
          ...init,
          headers: { Authorization: `Bearer ${makeToken()}`, Origin: APP, ...init.headers },
        }),
        env,
      ),
  };
}

export const xml = (body: string, status = 200): Response => new Response(body, { status });
