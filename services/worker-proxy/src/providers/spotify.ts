import { spotifyUrlSchema, type MusicSearchQuery, type MusicSearchResult } from '@gamebox/core/music';
import * as z from 'zod/mini';
import type { Deps, Env } from '../env.ts';
import { logEvent, ProxyError } from '../errors.ts';
import { TtlCache } from '../ttl-cache.ts';
import { callProvider, providerFailure, readProviderJson } from '../upstream.ts';

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SEARCH_URL = 'https://api.spotify.com/v1/search';
const CACHE_TTL_MS = 60 * 60_000;

const tokenSchema = z.object({ access_token: z.string().check(z.minLength(1)), expires_in: z.number() });
/** Spotify leaves holes in the list where there is something it does not share. */
const resultSchema = z.object({ playlists: z.object({ items: z.array(z.unknown()) }) });
const playlistSchema = z.object({
  id: z.string(),
  name: z.string().check(z.trim(), z.minLength(1)),
  owner: z.optional(z.object({ display_name: z.nullish(z.string()) })),
});

type Suggestions = MusicSearchResult['playlists'];

/** Only a bonus: whatever fails here, the answer goes out without suggestions. */
export function createSpotify(deps: Deps) {
  const tokens = new TtlCache<string>(1, deps.now);
  const results = new TtlCache<Suggestions>(200, deps.now);

  async function getToken(id: string, secret: string): Promise<string> {
    const cached = tokens.get(id);
    if (cached) return cached;
    const response = await callProvider(deps, 'spotify', TOKEN_URL, {
      method: 'POST',
      headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}` },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    });
    if (!response.ok) throw providerFailure('spotify', response);
    const token = tokenSchema.safeParse(await readProviderJson('spotify', response)).data;
    if (!token) throw providerFailure('spotify', response);
    tokens.set(id, token.access_token, (token.expires_in - 60) * 1000);
    return token.access_token;
  }

  async function find(text: string, id: string, secret: string): Promise<Suggestions> {
    const token = await getToken(id, secret);
    const values = new URLSearchParams({ q: text, type: 'playlist', limit: '5' });
    const response = await callProvider(deps, 'spotify', `${SEARCH_URL}?${values.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401) tokens.delete(id);
    if (!response.ok) throw providerFailure('spotify', response);
    const items = resultSchema.safeParse(await readProviderJson('spotify', response)).data?.playlists.items ?? [];
    return items.flatMap((item) => {
      const playlist = playlistSchema.safeParse(item).data;
      const url = spotifyUrlSchema.safeParse(`https://open.spotify.com/playlist/${playlist?.id ?? ''}`).data;
      return playlist && url
        ? [{ title: playlist.name.slice(0, 200), owner: (playlist.owner?.display_name ?? '').slice(0, 100), url }]
        : [];
    });
  }

  return {
    async suggest({ q, kind }: MusicSearchQuery, env: Env): Promise<Suggestions> {
      const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret } = env;
      if (!id || !secret) return [];
      const text = kind === 'video' ? `${q} soundtrack` : q;
      const key = text.toLowerCase();
      const cached = results.get(key);
      if (cached) return cached;
      try {
        const found = await find(text, id, secret);
        results.set(key, found, CACHE_TTL_MS);
        return found;
      } catch (error) {
        if (!(error instanceof ProxyError)) logEvent('spotify_skipped', { reason: 'unexpected' });
        return [];
      }
    },
  };
}
