import { translateRequestSchema } from '@gamebox/core';
import { musicSearchQuerySchema, musicVideoQuerySchema } from '@gamebox/core/music';
import type * as z from 'zod/mini';
import { createAuthenticator } from './auth.ts';
import type { Handler } from './cors.ts';
import type { Deps, Env } from './env.ts';
import { ProxyError } from './errors.ts';
import { collectionQuerySchema, createBgg, thingQuerySchema } from './providers/bgg.ts';
import { createDeepl } from './providers/deepl.ts';
import { createGemini, readPhoto } from './providers/gemini.ts';
import { createIgdb, gameIdSchema, searchQuerySchema, type IgdbCredentials } from './providers/igdb.ts';
import { createSpotify } from './providers/spotify.ts';
import { createSteam, ownedQuerySchema } from './providers/steam.ts';
import { createYoutube } from './providers/youtube.ts';
import { registerScan, scanQuerySchema } from './scan-quota.ts';
import { readLimited } from './upstream.ts';

/** 4,000 characters, each at worst a \uXXXX escape, plus the JSON around them. */
const MAX_BODY_CHARS = 25_000;

const invalidRequest = () => new ProxyError(400, 'INVALID_REQUEST');

function parse<T>(schema: z.ZodMiniType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw invalidRequest();
  return result.data;
}

/** Repeated parameters are refused: two parsers could disagree on which one counts. */
function readQuery(url: URL): Record<string, string> {
  const query = Object.fromEntries(url.searchParams);
  if (Object.keys(query).length !== url.searchParams.size) throw invalidRequest();
  return query;
}

async function readJson(request: Request): Promise<unknown> {
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) throw invalidRequest();
  const text = await readLimited(request, MAX_BODY_CHARS, invalidRequest);
  try {
    return JSON.parse(text);
  } catch {
    throw invalidRequest();
  }
}

function secret(value: string | undefined, provider: string): string {
  if (!value) throw new ProxyError(503, 'PROVIDER_NOT_CONFIGURED', { provider });
  return value;
}

const igdbCredentials = (env: Env): IgdbCredentials => ({
  clientId: secret(env.IGDB_CLIENT_ID, 'igdb'),
  clientSecret: secret(env.IGDB_CLIENT_SECRET, 'igdb'),
});

interface Route {
  method: 'GET' | 'POST';
  path: RegExp;
  handle(context: { request: Request; url: URL; env: Env; param: string; user: string }): Promise<object>;
}

export function createApi(deps: Deps): Handler {
  const authenticate = createAuthenticator(deps);
  const bgg = createBgg(deps);
  const steam = createSteam(deps);
  const igdb = createIgdb(deps);
  const deepl = createDeepl(deps);
  const gemini = createGemini(deps);
  const youtube = createYoutube(deps);
  const spotify = createSpotify(deps);

  // Input is checked before the secret, so a bad request is always a 400.
  const routes: Route[] = [
    {
      method: 'GET',
      path: /^\/api\/bgg\/collection$/,
      handle: ({ url, env }) => {
        const { username } = parse(collectionQuerySchema, readQuery(url));
        return bgg.collection(username, secret(env.BGG_BEARER_TOKEN, 'bgg'));
      },
    },
    {
      method: 'GET',
      path: /^\/api\/bgg\/thing$/,
      handle: ({ url, env }) => {
        const { ids } = parse(thingQuerySchema, readQuery(url));
        return bgg.things(ids, secret(env.BGG_BEARER_TOKEN, 'bgg'));
      },
    },
    {
      method: 'GET',
      path: /^\/api\/bgg\/search$/,
      handle: ({ url, env }) => bgg.search(parse(searchQuerySchema, readQuery(url)).q, secret(env.BGG_BEARER_TOKEN, 'bgg')),
    },
    {
      method: 'GET',
      path: /^\/api\/steam\/owned$/,
      handle: ({ url, env }) => {
        const { steamId } = parse(ownedQuerySchema, readQuery(url));
        return steam.owned(steamId, secret(env.STEAM_API_KEY, 'steam'));
      },
    },
    {
      method: 'GET',
      path: /^\/api\/igdb\/search$/,
      handle: ({ url, env }) => igdb.search(parse(searchQuerySchema, readQuery(url)).q, igdbCredentials(env)),
    },
    {
      method: 'GET',
      path: /^\/api\/igdb\/game\/([^/]*)$/,
      handle: ({ param, env }) => igdb.game(parse(gameIdSchema, param), igdbCredentials(env)),
    },
    {
      method: 'POST',
      path: /^\/api\/translate$/,
      handle: async ({ request, env, user }) => {
        const { text } = parse(translateRequestSchema, await readJson(request));
        const apiKey = secret(env.DEEPL_API_KEY, 'deepl');
        await enforceLimit(env.TRANSLATE_LIMITER, `user:${user}`);
        return deepl.translate(text, apiKey);
      },
    },
    {
      method: 'GET',
      path: /^\/api\/music\/search$/,
      handle: async ({ url, env, user }) => {
        const query = parse(musicSearchQuerySchema, readQuery(url));
        const apiKey = secret(env.YOUTUBE_API_KEY, 'youtube');
        await enforceLimit(env.MUSIC_LIMITER, `user:${user}`);
        const [found, playlists] = await Promise.all([youtube.search(query, apiKey), spotify.suggest(query, env)]);
        return { provider: 'youtube', ...found, playlists };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/music\/video$/,
      handle: async ({ url, env }) => {
        const { id } = parse(musicVideoQuerySchema, readQuery(url));
        return { provider: 'youtube', ...(await youtube.video(id, secret(env.YOUTUBE_API_KEY, 'youtube'))), playlists: [] };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/vision\/scan-shelf$/,
      handle: async ({ request, url, env, user }) => {
        const { bypassSoftLimit } = parse(scanQuerySchema, readQuery(url));
        const photo = await readPhoto(request);
        const apiKey = secret(env.GEMINI_API_KEY, 'gemini');
        await enforceLimit(env.SCAN_LIMITER, `user:${user}`);
        // Counted before asking: a failed answer has spent the shared quota all the same.
        const usage = await registerScan(deps, env, request.headers.get('Authorization') ?? '', bypassSoftLimit);
        return { detections: await gemini.scanShelf(photo, apiKey, env.GEMINI_MODEL), usage };
      },
    },
  ];

  async function enforceLimit(limiter: Env['API_LIMITER'], key: string): Promise<void> {
    const { success } = await limiter.limit({ key });
    if (!success) throw new ProxyError(429, 'RATE_LIMITED', { headers: { 'Retry-After': '60' } });
  }

  return async (request, env) => {
    // By address first, so floods of invalid tokens never reach Supabase; then by person.
    await enforceLimit(env.API_LIMITER, `ip:${request.headers.get('CF-Connecting-IP') ?? 'unknown'}`);
    const user = await authenticate(request, env);
    await enforceLimit(env.API_LIMITER, `user:${user}`);

    const url = new URL(request.url);
    const route = routes.find(({ path }) => path.test(url.pathname));
    if (!route) throw new ProxyError(404, 'NOT_FOUND');
    if (route.method !== request.method) {
      throw new ProxyError(405, 'METHOD_NOT_ALLOWED', { headers: { Allow: route.method } });
    }
    const param = route.path.exec(url.pathname)?.[1] ?? '';
    const body = await route.handle({ request, url, env, param, user });
    return Response.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
  };
}
