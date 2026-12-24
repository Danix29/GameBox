import {
  communityOverrideSchema,
  participantMetaSchema,
  recommenderPoolSchema,
  type CommunityOverride,
  type ParticipantMeta,
  type RecommenderPool,
} from '@gamebox/core';
import * as z from 'zod/mini';
import { networkFirst, readSnapshot, writeSnapshot } from './cache.ts';
import { isNetworkError } from './errors.ts';
import { rpc, supabase, unwrap } from './supabase.ts';

/** Limit of both functions in migration 0006. */
const PEOPLE_MAX = 50;

const personPoolSchema = z.omit(recommenderPoolSchema, { overrides: true });
export type PersonPool = z.infer<typeof personPoolSchema>;

/** Kept one by one, so any combination of people already seen works without connection. */
const poolKey = (profileId: string) => `pool:${profileId}`;

const inBatches = (ids: readonly string[]) =>
  Array.from({ length: Math.ceil(ids.length / PEOPLE_MAX) }, (_, batch) =>
    ids.slice(batch * PEOPLE_MAX, (batch + 1) * PEOPLE_MAX),
  );

/** Shares out an answer about several people. Everyone asked for gets a library, even empty. */
export function splitPool(pool: RecommenderPool, profileIds: readonly string[]) {
  const games = new Map(pool.games.map((game) => [game.id, game]));
  const crossplay = Map.groupBy(pool.crossplay, (entry) => entry.game_id);
  const items = Map.groupBy(pool.items, (item) => item.owner_user_id);
  return new Map<string, PersonPool>(
    profileIds.map((id) => {
      const mine = items.get(id) ?? [];
      const used = [...new Set(mine.map((item) => item.game_id))];
      return [
        id,
        {
          items: mine,
          games: used.flatMap((gameId) => games.get(gameId) ?? []),
          crossplay: used.flatMap((gameId) => crossplay.get(gameId) ?? []),
        },
      ];
    }),
  );
}

/** Libraries of other people. The ones missing from the answer were never seen on this device. */
export async function loadPools(profileIds: readonly string[]): Promise<Map<string, PersonPool>> {
  const pools = new Map<string, PersonPool>();
  try {
    for (const batch of inBatches(profileIds)) {
      const answer = await rpc('get_recommender_pool', { profile_ids: batch, group_ids: [] });
      for (const [id, pool] of splitPool(recommenderPoolSchema.parse(answer), batch)) {
        pools.set(id, pool);
        // The game chooser does not wait for the copies.
        void writeSnapshot(poolKey(id), pool);
      }
    }
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    const stored = await Promise.all(profileIds.map((id) => readSnapshot(poolKey(id), personPoolSchema)));
    profileIds.forEach((id, index) => {
      const pool = stored[index];
      if (pool) pools.set(id, pool);
    });
  }
  return pools;
}

export const mergePools = (
  known: ReadonlyMap<string, PersonPool> | null,
  added: ReadonlyMap<string, PersonPool>,
): ReadonlyMap<string, PersonPool> => new Map([...(known ?? []), ...added]);

/** Age tier and experience of the people who share them. */
export async function loadMeta(
  profileIds: readonly string[],
): Promise<Map<string, ParticipantMeta>> {
  if (profileIds.length === 0) return new Map();
  const rows = await networkFirst('participants-meta', z.array(participantMetaSchema), async () => {
    const answers = await Promise.all(
      inBatches(profileIds).map((batch) =>
        rpc('get_participants_recommender_meta', { profile_ids: batch }),
      ),
    );
    return answers.flat();
  });
  return new Map(rows.map((row) => [row.profile_id, row]));
}

/** What my groups measured. RLS limits the rows to the groups I belong to. */
export const loadOverrides = (): Promise<CommunityOverride[]> =>
  networkFirst('community-overrides', z.array(communityOverrideSchema), () =>
    unwrap(
      supabase()
        .rest.from('game_community_overrides')
        .select('group_id, game_id, avg_duration_min, avg_weight, sample_count'),
    ),
  );
