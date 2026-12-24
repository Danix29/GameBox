import * as z from 'zod/mini';
import type { ExternalGame, ExternalIds } from './catalog.ts';
import type { PlatformId } from './constants.ts';
import { isHeld, type OwnedGame } from './library-view.ts';
import { normalizeTitle } from './title.ts';

export const SCAN_DETECTIONS_MAX = 40;
/** What the proxy takes. The app aims lower. */
export const SCAN_IMAGE_MAX_BYTES = 400 * 1024;
export const SCAN_IMAGE_TARGET_BYTES = 250 * 1024;
export const SCAN_IMAGE_MAX_SIDE = 1280;
export const SCAN_IMAGE_TYPES = ['image/webp', 'image/jpeg'] as const;

export const SCAN_KINDS = ['board', 'video'] as const;
export const SCAN_PLATFORMS = ['switch', 'ps3', 'ps4', 'ps5', 'xbox', 'pc'] as const;
export const SCAN_CONFIDENCES = ['high', 'medium', 'low'] as const;
export type ScanConfidence = (typeof SCAN_CONFIDENCES)[number];

const PLATFORM_OF: Record<(typeof SCAN_PLATFORMS)[number], PlatformId> = {
  switch: 'nintendo_switch',
  ps3: 'ps3',
  ps4: 'ps4',
  ps5: 'ps5',
  xbox: 'xbox',
  // A box for PC says nothing about the shop that runs it.
  pc: 'other',
};

/** A photo can hold any text, also one written to be read by the model. It is shown as text only. */
const cleanText = (max: number) =>
  z.pipe(z.string(), z.transform((text) =>
    text
      .replace(/[\p{Cc}\p{Cf}<>]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
      .trim()));

export const shelfScanDetectionSchema = z.object({
  title: z.pipe(cleanText(120), z.string().check(z.minLength(1))),
  kind: z.enum(SCAN_KINDS),
  platformHint: z.catch(z.optional(z.enum(SCAN_PLATFORMS)), undefined),
  confidence: z.catch(z.enum(SCAN_CONFIDENCES), 'low'),
  notes: z.catch(z.optional(z.pipe(cleanText(200), z.transform((text) => text || undefined))), undefined),
});
export type ShelfScanDetection = z.infer<typeof shelfScanDetectionSchema>;

export const shelfScanUsageSchema = z.object({ used: z.int(), limit: z.int() });
export const shelfScanResponseSchema = z.object({
  detections: z.array(shelfScanDetectionSchema).check(z.maxLength(SCAN_DETECTIONS_MAX)),
  usage: shelfScanUsageSchema,
});
export type ShelfScanResponse = z.infer<typeof shelfScanResponseSchema>;

const confidenceOrder = (confidence: ScanConfidence) => SCAN_CONFIDENCES.indexOf(confidence);

/** Two detections with the same key are the same box. */
export const boxKey = ({ kind, platformHint, title }: ShelfScanDetection): string =>
  `${kind} ${platformHint ?? ''} ${normalizeTitle(title)}`;

/** The same box seen twice counts once: the clearest one. */
export function mergeDetections(detections: readonly ShelfScanDetection[]): ShelfScanDetection[] {
  const byBox = new Map<string, ShelfScanDetection>();
  for (const detection of detections) {
    const key = boxKey(detection);
    const known = byBox.get(key);
    if (!known || confidenceOrder(detection.confidence) < confidenceOrder(known.confidence)) byBox.set(key, detection);
  }
  return [...byBox.values()];
}

/** Reads what a model answered. What is not a game is dropped; null means it was no answer. */
export function parseDetections(answer: unknown): ShelfScanDetection[] | null {
  const list = z.object({ games: z.array(z.unknown()) }).safeParse(answer).data?.games;
  if (!list) return null;
  // Cut before reading: a very long answer must not cost more.
  const valid = list.slice(0, 200).flatMap((entry) => shelfScanDetectionSchema.safeParse(entry).data ?? []);
  return mergeDetections(valid).slice(0, SCAN_DETECTIONS_MAX);
}

/** How alike two titles are, from 0 to 1, by the words they share. */
export function titleSimilarity(a: string, b: string): number {
  const left = normalizeTitle(a);
  const right = normalizeTitle(b);
  if (left === right) return 1;
  const words = new Set(left.split(' '));
  const others = new Set(right.split(' '));
  const shared = [...words].filter((word) => others.has(word)).length;
  // Under 1, so that only the same title is a perfect match.
  return Math.min((2 * shared) / (words.size + others.size), 0.99);
}

/** Best first. A tie keeps the order of the provider, with base games before expansions. */
export function rankMatches<T extends { title: string; isExpansion?: boolean }>(title: string, candidates: readonly T[]): T[] {
  return candidates
    .map((candidate) => ({ candidate, score: titleSimilarity(title, candidate.title) }))
    .sort((a, b) => b.score - a.score || Number(a.candidate.isExpansion ?? false) - Number(b.candidate.isExpansion ?? false))
    .map(({ candidate }) => candidate);
}

/** Below this, the best result of a search is just an alternative. */
const LIKELY = 0.5;

export interface ShelfScanResolvedItem {
  key: string;
  detection: ShelfScanDetection;
  /** As it will be saved: the one of the catalog, or the one read in the photo. */
  title: string;
  platformId: PlatformId;
  /** Null: nothing chosen, so it would be saved as a game of my own. */
  game: ExternalGame | null;
  alternatives: ExternalGame[];
  alreadyOwned: boolean;
  isSelected: boolean;
}

/** What a library already has, to answer in constant time. */
export interface ShelfIndex {
  has(kind: ShelfScanDetection['kind'], title: string, ids: ExternalIds, platformId: PlatformId | null): boolean;
}

export function createShelfIndex(owned: readonly OwnedGame[]): ShelfIndex {
  const platformsOf = new Map<string, Set<string>>();
  const remember = (key: string, platformId: string) => {
    const known = platformsOf.get(key);
    if (known) known.add(platformId);
    else platformsOf.set(key, new Set([platformId]));
  };
  const idKeys = (ids: ExternalIds) => Object.entries(ids).map(([name, id]) => `${name}:${id}`);
  for (const { item, game } of owned) {
    if (item.deleted_at !== null || !isHeld(item)) continue;
    remember(`${game.kind} ${game.normalized_title}`, item.platform_id);
    for (const key of idKeys(game.external_ids)) remember(key, item.platform_id);
  }
  return {
    has: (kind, title, ids, platformId) =>
      [`${kind} ${normalizeTitle(title)}`, ...idKeys(ids)].some((key) => {
        const platforms = platformsOf.get(key);
        // The same video game for another console is another box.
        return platforms !== undefined && (kind === 'board' || platformId === null || platforms.has(platformId));
      }),
  };
}

/** Says again if it is already there. What the person marked stays, unless that answer changes. */
export function placeItem(
  item: ShelfScanResolvedItem,
  shelf: ShelfIndex,
  changes: Partial<Pick<ShelfScanResolvedItem, 'game' | 'title' | 'platformId' | 'alternatives'>> = {},
): ShelfScanResolvedItem {
  const next = { ...item, ...changes };
  const { detection, title, game } = next;
  // «Other» is not knowing: a copy for anything counts as the same game.
  const platformId = next.platformId === 'other' ? null : next.platformId;
  const alreadyOwned = shelf.has(detection.kind, title, game?.external_ids ?? {}, platformId);
  const isSelected =
    alreadyOwned === item.alreadyOwned ? item.isSelected : detection.confidence === 'high' && !alreadyOwned;
  return { ...next, alreadyOwned, isSelected };
}

export function resolveDetection(detection: ShelfScanDetection, key: string, shelf: ShelfIndex): ShelfScanResolvedItem {
  const { title, kind, platformHint, confidence } = detection;
  const platformId = kind === 'board' ? 'physical_board' : platformHint ? PLATFORM_OF[platformHint] : 'other';
  const isSelected = confidence === 'high';
  return placeItem(
    { key, detection, title, platformId, game: null, alternatives: [], alreadyOwned: false, isSelected },
    shelf,
  );
}

/** Puts next to a detection what the catalogs know: the likely one chosen, the rest at hand. */
export function withMatches(
  item: ShelfScanResolvedItem,
  candidates: readonly ExternalGame[],
  shelf: ShelfIndex,
): ShelfScanResolvedItem {
  const alternatives = rankMatches(item.detection.title, candidates);
  const best = alternatives[0];
  if (!best || titleSimilarity(item.detection.title, best.title) < LIKELY) return { ...item, alternatives };
  return placeItem(item, shelf, { game: best, title: best.title, alternatives: alternatives.slice(1) });
}

/** Someone said which one it is, so it is worth adding whatever the confidence was. */
export function chooseGame(item: ShelfScanResolvedItem, game: ExternalGame | null, shelf: ShelfIndex): ShelfScanResolvedItem {
  const alternatives = [item.game, ...item.alternatives].flatMap((other) => (other && other !== game ? [other] : []));
  const chosen = placeItem(item, shelf, { game, title: game?.title ?? item.detection.title, alternatives });
  return { ...chosen, isSelected: !chosen.alreadyOwned };
}
