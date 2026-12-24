import * as z from 'zod/mini';
import { externalIdsSchema, libraryItemSchema, libraryStatusSchema, type ExternalIds } from './catalog.ts';
import { PLATFORM_IDS, type PlatformId } from './constants.ts';
import { cleanRomFilename } from './rom-names.ts';
import { normalizeTitle } from './title.ts';

export const LOCAL_SOURCES = ['android', 'steam_local', 'epic_local', 'hydra', 'playnite', 'emulator_rom'] as const;
export const DESKTOP_SOURCES = LOCAL_SOURCES.filter((source) => source !== 'android');
export const SOURCE_STATES = ['ok', 'not_found', 'in_use', 'needs_export', 'unreadable'] as const;

const confidenceSchema = z.enum(['high', 'medium']);
const localStatusSchema = z.enum(['installed', 'unofficial_local']);
const platformIdSchema = z.enum(PLATFORM_IDS);
const titleSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(200));

/** A game found on a device, whatever found it. */
export const detectedLocalGameSchema = z.object({
  source: z.enum(LOCAL_SOURCES),
  platformId: platformIdSchema,
  title: titleSchema,
  normalizedTitle: z.string().check(z.minLength(1)),
  externalIds: externalIdsSchema,
  status: localStatusSchema,
  /** Medium: it may not be a game, or not be here. The person decides. */
  confidence: confidenceSchema,
});

/** What the comparison needs to know about an item of the library and its game. */
export const scannedLibraryItemSchema = z.object({
  id: z.uuid(),
  owner_user_id: libraryItemSchema.shape.owner_user_id,
  platform_id: z.string(),
  status: libraryStatusSchema,
  deleted_at: libraryItemSchema.shape.deleted_at,
  title: z.string(),
  normalized_title: z.string(),
  external_ids: externalIdsSchema,
});

const scanMatchSchema = z.object({ detected: detectedLocalGameSchema, item: scannedLibraryItemSchema });

export const scanDiffResultSchema = z.object({
  toAdd: z.array(detectedLocalGameSchema),
  /** Owned and now also installed. The only items whose status a scan may change. */
  toMarkInstalled: z.array(scanMatchSchema),
  unchanged: z.array(scanMatchSchema),
  /** Marked as installed but not found. For information only: nothing changes on its own. */
  possiblyUninstalled: z.array(scannedLibraryItemSchema),
});

export type LocalSource = (typeof LOCAL_SOURCES)[number];
export type SourceState = (typeof SOURCE_STATES)[number];
export type DetectedLocalGame = z.infer<typeof detectedLocalGameSchema>;
export type ScannedLibraryItem = z.infer<typeof scannedLibraryItemSchema>;
export type ScanMatch = z.infer<typeof scanMatchSchema>;
export type ScanDiffResult = z.infer<typeof scanDiffResultSchema>;

export interface ScanContext {
  /** Items of anyone else, or of a group shelf, are ignored. */
  ownerId: string;
  /** Platforms that were read in full. Only there does a missing game mean something. */
  scannedPlatforms?: readonly PlatformId[];
}

const identities = (ids: ExternalIds) => Object.entries(ids).map(([key, id]) => `${key}:${id}`);
const titleKey = (title: string, platform: string) => `${platform} ${title}`;

/** Two games with the same name and different ids in the same store are different games. */
const contradicts = (left: ExternalIds, right: ExternalIds) =>
  Object.entries(left).some(([key, id]) => {
    const other = right[key as keyof ExternalIds];
    return other !== undefined && other !== id;
  });

/** Finds entries by id first and by name later, always within one platform. */
class ScanIndex<T> {
  readonly #byId = new Map<string, T[]>();
  readonly #byTitle = new Map<string, { entry: T; ids: ExternalIds }[]>();

  add(entry: T, platform: string, title: string, ids: ExternalIds): void {
    for (const identity of identities(ids)) {
      const key = titleKey(identity, platform);
      const sameId = this.#byId.get(key);
      if (sameId) sameId.push(entry);
      else this.#byId.set(key, [entry]);
    }
    const key = titleKey(title, platform);
    const sameTitle = this.#byTitle.get(key);
    if (sameTitle) sameTitle.push({ entry, ids });
    else this.#byTitle.set(key, [{ entry, ids }]);
  }

  find({ platformId, normalizedTitle, externalIds }: DetectedLocalGame): T[] {
    const byId = identities(externalIds).flatMap((identity) => this.#byId.get(titleKey(identity, platformId)) ?? []);
    if (byId.length > 0) return byId;
    return (this.#byTitle.get(titleKey(normalizedTitle, platformId)) ?? [])
      .filter(({ ids }) => !contradicts(externalIds, ids))
      .map(({ entry }) => entry);
  }
}

/** Several sources can see the same copy, and a game can have several discs. The first one stays. */
function withoutRepeats(detected: readonly DetectedLocalGame[]): DetectedLocalGame[] {
  const seen = new ScanIndex<DetectedLocalGame>();
  return detected.filter((game) => {
    if (seen.find(game).length > 0) return false;
    seen.add(game, game.platformId, game.normalizedTitle, game.externalIds);
    return true;
  });
}

/**
 * Compares a scan with a library in O(n + m). It only proposes: a wish, a loan, a game in
 * progress or any other status chosen by the person is reported as unchanged.
 */
export function computeLibraryScanDiff(
  detected: readonly DetectedLocalGame[],
  existingItems: readonly ScannedLibraryItem[],
  { ownerId, scannedPlatforms = [] }: ScanContext,
): ScanDiffResult {
  const mine = existingItems.filter((item) => item.owner_user_id === ownerId && item.deleted_at === null);
  const index = new ScanIndex<ScannedLibraryItem>();
  for (const item of mine) index.add(item, item.platform_id, item.normalized_title, item.external_ids);

  const result: ScanDiffResult = { toAdd: [], toMarkInstalled: [], unchanged: [], possiblyUninstalled: [] };
  const found = new Set<string>();
  for (const game of withoutRepeats(detected)) {
    const items = index.find(game);
    if (items.length === 0) result.toAdd.push(game);
    for (const item of items) {
      if (found.has(item.id)) continue;
      found.add(item.id);
      (item.status === 'owned_digital' ? result.toMarkInstalled : result.unchanged).push({ detected: game, item });
    }
  }

  const scanned = new Set<string>(scannedPlatforms);
  result.possiblyUninstalled = mine.filter((item) =>
    scanned.has(item.platform_id) &&
    !found.has(item.id) &&
    (item.status === 'installed' || item.status === 'unofficial_local'));
  return result;
}

// What the native side sends ---------------------------------------------------

const androidAppSchema = z.object({
  packageName: externalIdsSchema.shape.android_pkg.def.innerType,
  label: titleSchema,
  confidence: confidenceSchema,
});

const desktopGameSchema = z.object({
  platformId: platformIdSchema,
  title: z.string().check(z.maxLength(400)),
  /** The title is the name of a file and has to be cleaned. */
  isFileName: z.boolean(),
  steamAppId: z.nullable(externalIdsSchema.shape.steam_appid),
  status: localStatusSchema,
  confidence: confidenceSchema,
});

const desktopReportSchema = z.object({
  sources: z.array(z.object({
    source: z.enum(DESKTOP_SOURCES),
    state: z.enum(SOURCE_STATES),
    /** The scan stopped at its limit, so a missing game proves nothing. */
    isPartial: z.boolean(),
    games: z.array(z.unknown()),
  })),
});

export interface DesktopScan {
  games: DetectedLocalGame[];
  sources: { source: LocalSource; state: SourceState; isPartial: boolean; count: number }[];
  scannedPlatforms: PlatformId[];
}

/** One strange record must not hide the rest. */
const readEach = <T>(schema: z.ZodMiniType<T>, records: readonly unknown[]): T[] =>
  records.flatMap((record) => {
    const parsed = schema.safeParse(record);
    return parsed.success ? [parsed.data] : [];
  });

export function readAndroidScan(input: unknown): DetectedLocalGame[] {
  const { apps } = z.object({ apps: z.array(z.unknown()) }).parse(input);
  return readEach(androidAppSchema, apps).map(({ packageName, label, confidence }) => ({
    source: 'android',
    platformId: 'android',
    title: label,
    normalizedTitle: normalizeTitle(label),
    externalIds: { android_pkg: packageName },
    status: 'installed',
    confidence,
  }));
}

/** The only sources that list everything one platform has on the computer. */
const COMPLETE_SOURCES: Partial<Record<LocalSource, PlatformId>> = {
  steam_local: 'steam',
  epic_local: 'epic',
  hydra: 'hydra',
};

export function readDesktopScan(input: unknown): DesktopScan {
  const scan: DesktopScan = { games: [], sources: [], scannedPlatforms: [] };
  for (const { source, state, isPartial, games } of desktopReportSchema.parse(input).sources) {
    const found = readEach(desktopGameSchema, games).flatMap((game): DetectedLocalGame[] => {
      const title = titleSchema.safeParse(game.isFileName ? cleanRomFilename(game.title) : game.title.slice(0, 200));
      if (!title.success) return [];
      return [{
        source,
        platformId: game.platformId,
        title: title.data,
        normalizedTitle: normalizeTitle(title.data),
        externalIds: game.steamAppId ? { steam_appid: game.steamAppId } : {},
        status: game.status,
        confidence: game.confidence,
      }];
    });
    scan.games.push(...found);
    scan.sources.push({ source, state, isPartial, count: found.length });
    const platform = COMPLETE_SOURCES[source];
    if (platform && state === 'ok' && !isPartial) scan.scannedPlatforms.push(platform);
  }
  return scan;
}
