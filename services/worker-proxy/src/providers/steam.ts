import {
  createExternalGame,
  externalGameSchema,
  steamCoverUrl,
  steamIdSchema,
  type ExternalSyncResult,
} from '@gamebox/core';
import * as z from 'zod/mini';
import type { Deps } from '../env.ts';
import { ProxyError, providerBusy } from '../errors.ts';
import { TtlCache } from '../ttl-cache.ts';
import { callProvider, providerFailure, readProviderJson } from '../upstream.ts';

const API = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/';
/** Short, so that a game bought a moment ago appears: it only covers whoever tries again. */
const CACHE_TTL_MS = 60_000;

export const ownedQuerySchema = z.strictObject({ steamId: steamIdSchema });

const responseSchema = z.object({
  response: z.object({
    game_count: z.optional(z.number()),
    games: z._default(z.array(z.object({ appid: z.number(), name: z._default(z.string(), '') })), []),
  }),
});

export function createSteam(deps: Deps) {
  const libraries = new TtlCache<ExternalSyncResult>(20, deps.now);
  return {
    async owned(steamId: string, apiKey: string): Promise<ExternalSyncResult> {
      const cached = libraries.get(steamId);
      if (cached) return cached;
      const query = new URLSearchParams({
        key: apiKey,
        steamid: steamId,
        include_appinfo: '1',
        include_played_free_games: '1',
        format: 'json',
      });
      const response = await callProvider(deps, 'steam', `${API}?${query.toString()}`);
      if (response.status === 429) throw providerBusy('steam', 60);
      if (!response.ok) throw providerFailure('steam', response);
      const body = responseSchema.safeParse(await readProviderJson('steam', response));
      if (!body.success) throw providerFailure('steam', response);
      const { game_count: count, games } = body.data.response;
      // Steam answers 200 with an empty object when the profile hides its games.
      if (count === undefined) throw new ProxyError(422, 'ACCOUNT_PRIVATE', { provider: 'steam' });

      const library: ExternalSyncResult = {
        provider: 'steam',
        entries: games.flatMap(({ appid, name }) => {
          const game = externalGameSchema.safeParse(
            createExternalGame({
              kind: 'video',
              title: name.slice(0, 200),
              external_ids: { steam_appid: String(appid) },
              cover_url: steamCoverUrl(String(appid)),
            }),
          );
          return game.success
            ? { game: game.data, platform_id: 'steam', status: 'owned_digital' as const, personal_rating: null }
            : [];
        }),
      };
      libraries.set(steamId, library, CACHE_TTL_MS);
      return library;
    },
  };
}
