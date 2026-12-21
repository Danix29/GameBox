import type { CrossplayEntry } from './catalog.ts';

/** Rows of a single game. Platforms with the same group id can play together. */
export type CrossplayMatrix = readonly Pick<CrossplayEntry, 'platform_id' | 'platform_group_id'>[];

export interface SharedCrossplayGroup {
  /** Null when everyone is on one platform that the matrix does not list. */
  groupId: number | null;
  platforms: string[];
}

const indexGroups = (matrix: CrossplayMatrix) =>
  new Map(matrix.map((entry) => [entry.platform_id, entry.platform_group_id]));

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

/**
 * Finds a group in which every player owns some platform. O(matrix + platforms owned).
 * When several work, the one shared by most platform copies wins, then the first found.
 */
export function findSharedCrossplayGroup(
  matrix: CrossplayMatrix,
  playerPlatformSets: readonly Iterable<string>[],
): SharedCrossplayGroup | null {
  const groups = indexGroups(matrix);
  const candidates = new Map<number | string, { players: number; copies: number; platforms: Set<string> }>();

  for (const platforms of playerPlatformSets) {
    const seen = new Set<number | string>();
    for (const platform of new Set(platforms)) {
      const key = groups.get(platform) ?? platform;
      const candidate = candidates.get(key) ?? { players: 0, copies: 0, platforms: new Set() };
      candidates.set(key, candidate);
      candidate.platforms.add(platform);
      candidate.copies += 1;
      if (!seen.has(key)) candidate.players += 1;
      seen.add(key);
    }
  }

  let best: SharedCrossplayGroup | null = null;
  let bestCopies = 0;
  for (const [key, { players, copies, platforms }] of candidates) {
    if (players !== playerPlatformSets.length || copies <= bestCopies) continue;
    best = { groupId: typeof key === 'number' ? key : null, platforms: [...platforms] };
    bestCopies = copies;
  }
  return best;
}
