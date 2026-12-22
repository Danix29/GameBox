import type { DetectedLocalGame, Game, ImportedRow, LibraryItem, ScannedLibraryItem, ScanMatch } from '@gamebox/core';
import { db } from '../../lib/db.ts';
import { importRows, type Destination, type OnProgress } from '../../lib/importer.ts';
import { saveItems } from '../../lib/library-db.ts';

/** Joins each item with its game, which is what a scan can recognize. */
export function toScannedItems(
  items: readonly LibraryItem[],
  games: ReadonlyMap<string, Game>,
): ScannedLibraryItem[] {
  return items.flatMap(({ id, owner_user_id, platform_id, status, deleted_at, game_id }) => {
    const game = games.get(game_id);
    if (!game) return [];
    const { title, normalized_title, external_ids } = game;
    return [{ id, owner_user_id, platform_id, status, deleted_at, title, normalized_title, external_ids }];
  });
}

/** Identifies a found game while it is on the screen. */
export const scanKey = ({ platformId, normalizedTitle, externalIds }: DetectedLocalGame): string =>
  [platformId, normalizedTitle, ...Object.values(externalIds)].join(' ');

/**
 * An app that may not be a game stays as a private entry with its name. Its package never
 * reaches the shared catalog, where it would tell everybody what someone has installed.
 */
const canShareIdentity = ({ source, confidence }: DetectedLocalGame) =>
  source !== 'android' || confidence === 'high';

export const toImportedRow = (game: DetectedLocalGame): ImportedRow => ({
  title: game.title,
  kind: 'video',
  platform_id: game.platformId,
  status: game.status,
  subscription_source: null,
  external_ids: canShareIdentity(game) ? game.externalIds : {},
  is_expansion: false,
  min_players: null,
  max_players: null,
  duration_min: null,
  weight: null,
  edition_language: null,
  personal_rating: null,
  notes: null,
});

export interface ScanChanges {
  toAdd: readonly DetectedLocalGame[];
  toMarkInstalled: readonly ScanMatch[];
}

/** Saves on the device; the sync takes it to the server. Returns how many entries changed. */
export async function saveScan(
  { toAdd, toMarkInstalled }: ScanChanges,
  destination: Destination,
  onprogress: OnProgress,
): Promise<number> {
  const { added } = await importRows(toAdd.map(toImportedRow), destination, onprogress);
  const statusById = new Map(toMarkInstalled.map(({ detected, item }) => [item.id, detected.status]));
  const changed = (await db.user_library_items.bulkGet([...statusById.keys()])).flatMap((item) => {
    const status = item && statusById.get(item.id);
    // Someone may have changed it, here or on another device, since the scan.
    return status && item.status === 'owned_digital' && item.deleted_at === null ? [{ ...item, status }] : [];
  });
  await saveItems(db, changed);
  return added + changed.length;
}
