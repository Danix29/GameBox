import { readFileSync } from 'node:fs';
import { coverUrlSchema } from '@gamebox/core';
import { describe, expect, it } from 'vitest';
import { buildCsp, FRAME_ORIGINS } from '../build/csp.ts';
import { AUTH_STORAGE_KEY, mayHaveSession } from '../src/lib/auth-storage.ts';
import { isNetworkError, toUserMessage, UserError } from '../src/lib/errors.ts';
import { ACCOUNT, HOME, matchRoute, SECTIONS } from '../src/lib/routes.ts';

describe('matchRoute', () => {
  it('finds every section and the account page', () => {
    for (const route of [...SECTIONS, ACCOUNT]) expect(matchRoute(`#${route.path}`)).toBe(route);
  });
  it('tolerates trailing slashes and queries', () => {
    expect(matchRoute('#/grupos/?x=1').path).toBe('/grupos');
  });
  it.each(['', '#', '#/', '#/nope', '#contenido'])('sends %j home', (hash) => {
    expect(matchRoute(hash)).toBe(HOME);
  });
  it('protects only pages that need an account', () => {
    const paths = [...SECTIONS, ACCOUNT].filter((r) => r.requiresAccount).map((r) => r.path);
    expect(paths).toEqual(['/grupos', '/perfil']);
  });
});

describe('toUserMessage', () => {
  it('prefers the RPC exception over the generic Postgres code', () => {
    const message = toUserMessage({ message: 'invalid_invite_code', code: 'P0001' });
    expect(message).toContain('Ningún grupo usa ese código');
    expect(toUserMessage({ message: 'not_authenticated', code: '42501' })).toContain('caducado');
    expect(toUserMessage({ message: 'birth_year_locked', code: '42501' })).toContain('administrador');
  });
  it('maps codes, network failures and user errors', () => {
    expect(toUserMessage({ message: 'duplicate key on profiles_username_key', code: '23505' })).toContain('ocupado');
    expect(toUserMessage({ message: 'duplicate key', code: '23505' })).toContain('ya existe');
    expect(toUserMessage(new TypeError('Failed to fetch'))).toContain('conexión');
    expect(toUserMessage(new UserError('Tal cual'))).toBe('Tal cual');
  });
  it('never leaks unknown details', () => {
    expect(toUserMessage(new Error('relation "x" does not exist'))).toMatch(/^Algo ha fallado/);
    expect(toUserMessage(undefined)).toMatch(/^Algo ha fallado/);
  });
  it('recognizes only real network errors', () => {
    expect(isNetworkError({ name: 'AuthRetryableFetchError', message: '' })).toBe(true);
    expect(isNetworkError({ message: 'permission denied', code: '42501' })).toBe(false);
  });
});

describe('mayHaveSession', () => {
  const storage = (value: string | null) => ({
    getItem: (key: string) => (key === AUTH_STORAGE_KEY ? value : null),
  });
  it('detects a stored session or an email callback', () => {
    expect(mayHaveSession(storage('{}'), '')).toBe(true);
    expect(mayHaveSession(storage(null), '?code=abc')).toBe(true);
    expect(mayHaveSession(storage(null), '')).toBe(false);
  });
  it('survives blocked storage', () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error('blocked');
      },
    };
    expect(mayHaveSession(blocked, '')).toBe(false);
  });
});

describe('buildCsp', () => {
  it('allows only the app and its Supabase project', () => {
    const csp = buildCsp({ supabaseUrl: 'https://ref.supabase.co', proxyUrl: 'https://proxy.example/x' });
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("connect-src 'self' https://ref.supabase.co wss://ref.supabase.co https://proxy.example https://api.github.com/repos/Danix29/GameBox/releases/latest;");
  });
  it('shows covers from the hosts the database accepts, and no others', () => {
    const sources = /img-src ([^;]+);/.exec(buildCsp({ supabaseUrl: undefined, proxyUrl: undefined }))?.[1];
    const hosts = sources?.split(' ').filter((source) => source.startsWith('https://')) ?? [];
    expect(hosts).toHaveLength(7);
    for (const host of hosts) expect(coverUrlSchema.safeParse(`${host}/a.jpg`).success, host).toBe(true);
  });
  it('lets in the two players and no other page', () => {
    const csp = buildCsp({ supabaseUrl: undefined, proxyUrl: undefined });
    expect(csp).toContain('frame-src https://www.youtube-nocookie.com https://open.spotify.com;');
    expect(csp).toContain("script-src 'self';");
    const desktop = readFileSync(new URL('../../../apps/desktop-agent/src-tauri/tauri.conf.json', import.meta.url), 'utf8');
    expect(desktop).toContain(`"frame-src": "${FRAME_ORIGINS.join(' ')}"`);
    expect(desktop).toContain(`"script-src": "'self'"`);
  });
  it('stays closed without configuration', () => {
    const csp = buildCsp({ supabaseUrl: undefined, proxyUrl: '' });
    expect(csp).toContain("connect-src 'self' https://api.github.com/repos/Danix29/GameBox/releases/latest;");
    expect(csp).not.toContain('*');
  });
});
