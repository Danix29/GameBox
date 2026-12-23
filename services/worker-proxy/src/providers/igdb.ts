import {
  createExternalGame,
  externalGameSchema,
  inferMotivationsFromTags,
  intInRange,
  PEGI_RATINGS,
  TRANSLATE_TEXT_MAX,
  type ExternalGame,
  type ExternalGames,
  type PegiRating,
} from '@gamebox/core';
import { z } from 'zod';
import type { Deps } from '../env.ts';
import { providerBusy } from '../errors.ts';
import { TtlCache } from '../ttl-cache.ts';
import { callProvider, providerFailure, readProviderJson } from '../upstream.ts';

const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const GAMES_URL = 'https://api.igdb.com/v4/games';
const CACHE_TTL_MS = 10 * 60_000;
const FIELDS = [
  'name', 'summary', 'cover.image_id', 'game_type.type', 'parent_game.name', 'genres.name', 'themes.name',
  'game_modes.name', 'multiplayer_modes.*', 'age_ratings.organization.name',
  'age_ratings.rating_category.rating', 'external_games.uid', 'external_games.external_game_source.name',
].join(',');

/** Quotes, backslashes and semicolons would let a search text rewrite the query. BGG shares it. */
export const searchQuerySchema = z.strictObject({
  q: z
    .string()
    .max(80)
    .transform((text) => text.replace(/[^\p{L}\p{N}\p{M} '&:.,!?+-]/gu, ' ').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(2)),
});
export const gameIdSchema = z.string().regex(/^[1-9][0-9]{0,9}$/);

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number() });
const named = z.object({ name: z.string() });
const namedList = z.array(named).default([]).catch([]);
const count = z.number().default(0).catch(0);

const gameSchema = z.object({
  id: z.number(),
  name: z.string(),
  summary: z.string().optional(),
  cover: z.object({ image_id: z.string().regex(/^\w+$/) }).optional().catch(undefined),
  game_type: z.object({ type: z.string() }).optional().catch(undefined),
  parent_game: z.object({ id: z.number(), name: z.string() }).optional().catch(undefined),
  genres: namedList,
  themes: namedList,
  game_modes: namedList,
  multiplayer_modes: z
    .array(
      z.object({
        offlinemax: count,
        offlinecoopmax: count,
        onlinemax: count,
        onlinecoopmax: count,
        splitscreen: z.boolean().default(false).catch(false),
      }),
    )
    .default([])
    .catch([]),
  age_ratings: z
    .array(
      z.object({
        organization: named.optional().catch(undefined),
        rating_category: z.object({ rating: z.string() }).optional().catch(undefined),
      }),
    )
    .default([])
    .catch([]),
  external_games: z
    .array(z.object({ uid: z.string().optional(), external_game_source: named.optional().catch(undefined) }))
    .default([])
    .catch([]),
});
type IgdbGame = z.infer<typeof gameSchema>;

const PEGI_WORDS: Record<string, PegiRating> = { three: 3, seven: 7, twelve: 12, sixteen: 16, eighteen: 18 };

function pegiRating(ratings: IgdbGame['age_ratings']): PegiRating | null {
  const label = ratings.find((rating) => rating.organization?.name.toUpperCase() === 'PEGI')?.rating_category?.rating;
  if (!label) return null;
  const digits = Number(/\d+/.exec(label)?.[0]);
  return PEGI_RATINGS.find((rating) => rating === digits) ?? PEGI_WORDS[label.trim().toLowerCase()] ?? null;
}

function multiplayer(game: IgdbGame): Pick<ExternalGame, 'min_players' | 'max_players' | 'multiplayer_mode'> {
  const most = (key: 'offlinemax' | 'offlinecoopmax' | 'onlinemax' | 'onlinecoopmax') =>
    Math.max(0, ...game.multiplayer_modes.map((mode) => mode[key]));
  const offline = Math.max(most('offlinemax'), most('offlinecoopmax'));
  const online = Math.max(most('onlinemax'), most('onlinecoopmax'));
  const modes = new Set(game.game_modes.map((mode) => mode.name.toLowerCase()));
  const isShared = offline > 1 || modes.has('split screen') || game.multiplayer_modes.some((mode) => mode.splitscreen);
  const isOnline = online > 1 || modes.has('multiplayer') || modes.has('co-operative');
  const isOnlySingle = modes.size > 0 && !isShared && !isOnline && modes.has('single player');
  return {
    min_players: modes.has('single player') ? 1 : null,
    max_players: isOnlySingle ? 1 : intInRange(Math.max(offline, online), 2, 999),
    multiplayer_mode: isShared ? 'local_couch' : isOnline ? 'online_each_copy' : 'single',
  };
}

const NEEDS_BASE_GAME = /^(dlc|expansion|mod|episode|season|pack|update)\b/i;

function toGame(game: IgdbGame): ExternalGame {
  const steam = game.external_games.find((entry) => entry.external_game_source?.name.toLowerCase() === 'steam');
  const steamId = gameIdSchema.safeParse(steam?.uid).data;
  const needsBase = game.parent_game !== undefined && NEEDS_BASE_GAME.test(game.game_type?.type ?? '');
  const tags = [...game.genres, ...game.themes, ...game.game_modes].map((tag) => tag.name);
  return createExternalGame({
    kind: 'video',
    title: game.name.slice(0, 200),
    external_ids: { igdb_id: String(game.id), ...(steamId && { steam_appid: steamId }) },
    cover_url: game.cover ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${game.cover.image_id}.jpg` : null,
    ...multiplayer(game),
    pegi_rating: pegiRating(game.age_ratings),
    motivations: inferMotivationsFromTags(tags),
    description: game.summary?.trim().slice(0, TRANSLATE_TEXT_MAX) || null,
    standalone_playable: !needsBase,
    parents: game.parent_game
      ? [{ external_ids: { igdb_id: String(game.parent_game.id) }, title: game.parent_game.name.slice(0, 200) }]
      : [],
  });
}

export interface IgdbCredentials {
  clientId: string;
  clientSecret: string;
}

export function createIgdb(deps: Deps) {
  const results = new TtlCache<ExternalGame[]>(200, deps.now);
  const tokens = new TtlCache<string>(1, deps.now);

  async function getToken({ clientId, clientSecret }: IgdbCredentials): Promise<string> {
    const cached = tokens.get(clientId);
    if (cached) return cached;
    const response = await callProvider(deps, 'igdb', TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
      }),
    });
    if (!response.ok) throw providerFailure('igdb', response);
    const token = tokenSchema.safeParse(await readProviderJson('igdb', response));
    if (!token.success) throw providerFailure('igdb', response);
    tokens.set(clientId, token.data.access_token, (token.data.expires_in - 60) * 1000);
    return token.data.access_token;
  }

  async function query(body: string, credentials: IgdbCredentials): Promise<ExternalGames> {
    const cached = results.get(body);
    if (cached) return { provider: 'igdb', games: cached };

    const send = async () =>
      callProvider(deps, 'igdb', GAMES_URL, {
        method: 'POST',
        headers: {
          'Client-ID': credentials.clientId,
          Authorization: `Bearer ${await getToken(credentials)}`,
          Accept: 'application/json',
        },
        body,
      });
    let response = await send();
    if (response.status === 401) {
      // Twitch can revoke a token early. One new token is enough; more would be a bad key.
      tokens.delete(credentials.clientId);
      response = await send();
    }
    if (response.status === 429) throw providerBusy('igdb', 2);
    if (!response.ok) throw providerFailure('igdb', response);

    const rows = z.array(z.unknown()).safeParse(await readProviderJson('igdb', response));
    if (!rows.success) throw providerFailure('igdb', response);
    const games = rows.data.flatMap((row) => {
      const game = gameSchema.safeParse(row);
      return game.success ? (externalGameSchema.safeParse(toGame(game.data)).data ?? []) : [];
    });
    results.set(body, games, CACHE_TTL_MS);
    return { provider: 'igdb', games };
  }

  return {
    search: (text: string, credentials: IgdbCredentials) =>
      query(`search "${text}"; fields ${FIELDS}; where version_parent = null; limit 12;`, credentials),
    game: (id: string, credentials: IgdbCredentials) =>
      query(`fields ${FIELDS}; where id = ${id}; limit 1;`, credentials),
  };
}
