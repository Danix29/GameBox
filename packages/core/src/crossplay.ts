import type { CrossplayEntry } from './catalog.ts';

/** Rows of a single game. Platforms with the same group id can play together. */
export type CrossplayMatrix = readonly Pick<CrossplayEntry, 'platform_id' | 'platform_group_id'>[];

export interface SharedCrossplayGroup {
  /** Null when everyone is on one platform that the matrix does not list. */
  groupId: number | null;
  platforms: string[];
}

function indexGroups(matrix: CrossplayMatrix): Map<string, number> {
  const groups = new Map<string, number>();
  for (const { platform_id, platform_group_id } of matrix)
    groups.set(platform_id, platform_group_id);
  return groups;
}

/** A platform always plays with itself; two different ones need the same group. */
export function arePlatformsCompatible(
  matrix: CrossplayMatrix,
  platformA: string,
  platformB: string,
): boolean {
  if (platformA === platformB) return true;
  const groups = indexGroups(matrix);
  const group = groups.get(platformA);
  return group !== undefined && group === groups.get(platformB);
}

/** Shared group plus the players in it, by their position in the input. */
export interface CrossplayCoverage extends SharedCrossplayGroup {
  players: number[];
}

/**
 * Finds the group that lets most players play together. O(matrix + platforms owned).
 * On a tie, the one with most platform copies wins, then the first found.
 */
export function findWidestCrossplayGroup(
  matrix: CrossplayMatrix,
  playerPlatformSets: readonly Iterable<string>[],
): CrossplayCoverage | null {
  const groups = indexGroups(matrix);
  const candidates = new Map<
    number | string,
    { players: number[]; copies: number; platforms: Set<string> }
  >();

  playerPlatformSets.forEach((platforms, player) => {
    const isSingle = Array.isArray(platforms) && platforms.length < 2;
    for (const platform of isSingle ? platforms : new Set(platforms)) {
      const key = groups.get(platform) ?? platform;
      let candidate = candidates.get(key);
      if (!candidate) {
        candidate = { players: [], copies: 0, platforms: new Set() };
        candidates.set(key, candidate);
      }
      candidate.platforms.add(platform);
      candidate.copies += 1;
      if (candidate.players.at(-1) !== player) candidate.players.push(player);
    }
  });

  let best: CrossplayCoverage | null = null;
  let bestCopies = 0;
  for (const [key, { players, copies, platforms }] of candidates) {
    const lead = players.length - (best?.players.length ?? 0);
    if (lead < 0 || (lead === 0 && copies <= bestCopies)) continue;
    best = { groupId: typeof key === 'number' ? key : null, platforms: [...platforms], players };
    bestCopies = copies;
  }
  return best;
}

/** The widest group, only when every player owns some platform in it. */
export function findSharedCrossplayGroup(
  matrix: CrossplayMatrix,
  playerPlatformSets: readonly Iterable<string>[],
): SharedCrossplayGroup | null {
  const widest = findWidestCrossplayGroup(matrix, playerPlatformSets);
  if (widest?.players.length !== playerPlatformSets.length) return null;
  return { groupId: widest.groupId, platforms: widest.platforms };
}
