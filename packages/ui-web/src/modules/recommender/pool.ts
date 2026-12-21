import {
  communityOverrideSchema,
  participantMetaSchema,
  recommenderPoolSchema,
  type CommunityOverride,
  type ParticipantMeta,
  type RecommenderPool,
} from '@gamebox/core';
import { z } from 'zod';
import { networkFirst, readSnapshot, writeSnapshot } from '../../lib/cache.ts';
import { isNetworkError } from '../../lib/errors.ts';
import { rpc, supabase, unwrap } from '../../lib/supabase.ts';

/** Limit of both functions in migration 0006. */
const PEOPLE_MAX = 50;

const personPoolSchema = recommenderPoolSchema.omit({ overrides: true });
export type PersonPool = z.infer<typeof personPoolSchema>;

/** Kept one by one, so any combination of people already seen works without connection. */
const poolKey = (profileId: string) => `pool:${profileId}`;

const inBatches = (ids: readonly string[]) =>
  Array.from({ length: Math.ceil(ids.length / PEOPLE_MAX) }, (_, batch) =>
    ids.slice(batch * PEOPLE_MAX, (batch + 1) * PEOPLE_MAX),
  );

/** Shares out an answer about several people. Everyone asked for gets a library, even empty. */
export function splitPool(pool: RecommenderPool, profileIds: readonly string[]) {
  const gameIds = new Map(profileIds.map((id) => [id, new Set<string>()]));
  for (const item of pool.items) gameIds.get(item.owner_user_id ?? '')?.add(item.game_id);
  return new Map<string, PersonPool>(
    [...gameIds].map(([id, used]) => [
      id,
      {
        items: pool.items.filter((item) => item.owner_user_id === id),
        games: pool.games.filter((game) => used.has(game.id)),
        crossplay: pool.crossplay.filter((entry) => used.has(entry.game_id)),
      },
    ]),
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
        await writeSnapshot(poolKey(id), pool);
      }
    }
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    for (const id of profileIds) {
      const stored = await readSnapshot(poolKey(id), personPoolSchema);
      if (stored) pools.set(id, stored);
    }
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
        .from('game_community_overrides')
        .select('group_id, game_id, avg_duration_min, avg_weight, sample_count'),
    ),
  );
