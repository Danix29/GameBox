import {
  canReuseGame,
  createExternalGame,
  gameSchema,
  normalizeTitle,
  steamCoverUrl,
  type CustomGameInput,
  type ExternalGame,
  type ExternalIds,
  type ExternalSyncResult,
  type Game,
  type GameKind,
  type ImportedRow,
  type LibraryItem,
  type Visibility,
} from '@gamebox/core';
import { db } from './db.ts';
import { saveItems, saveNewCustomGames } from './library-db.ts';
import { upsertGames, type GameToSave } from './library-api.ts';
import { getBggGames } from './proxy.ts';

const BGG_DETAILS_BATCH = 20;

export type Owner = Pick<LibraryItem, 'owner_user_id' | 'owner_group_id'>;

export interface Destination {
  owner: Owner;
  /** Default privacy of the person. A group shelf is always visible to its group. */
  visibility: Visibility;
}

type ItemDetails = Pick<LibraryItem, 'platform_id' | 'status'> &
  Partial<Pick<LibraryItem, 'subscription_source' | 'edition_language' | 'personal_rating' | 'notes'>>;

export interface NewEntry {
  game: ExternalGame;
  item: ItemDetails;
  /** Someone wants a second copy of what this library already has. */
  isExtraCopy?: boolean;
}

export interface ImportSummary {
  added: number;
  /** Already in this library on the same platform; left as they were. */
  repeated: number;
}

export type OnProgress = (message: string) => void;

export function createItem(gameId: string, details: ItemDetails, destination: Destination): LibraryItem {
  const now = new Date().toISOString();
  return {
    subscription_source: null,
    edition_language: null,
    personal_rating: null,
    notes: null,
    ...details,
    ...destination.owner,
    id: crypto.randomUUID(),
    game_id: gameId,
    text_dependency: null,
    knows_rules: false,
    lent_to_profile_id: null,
    lent_to_name: null,
    visibility: destination.owner.owner_group_id ? 'group' : destination.visibility,
    created_at: now,
    updated_at: now,
    client_updated_at: null,
    deleted_at: null,
  };
}

/** An empty game of my own, ready for the editor or for a row without external ids. */
export const createCustomGame = (kind: GameKind, title: string): CustomGameInput => ({
  id: crypto.randomUUID(),
  kind,
  title,
  parent_game_id: null,
  standalone_playable: true,
  cover_url: null,
  min_players: null,
  max_players: null,
  best_players: null,
  min_age: null,
  pegi_rating: null,
  duration_min: null,
  setup_min: null,
  weight: null,
  motivations: [],
  table_space: null,
  noise_level: null,
  multiplayer_mode: kind === 'board' ? 'physical_one_copy' : 'single',
  rules_pdf_url: null,
  tutorial_video_url: null,
  quick_rules_md: null,
  description: '',
  crossplay: [],
});

const identities = (ids: ExternalIds) => Object.entries(ids).map(([key, id]) => `${key}:${id}`);

/**
 * Saves provider games in the shared catalog, base games first so that expansions can point
 * to them, and leaves a local copy to show right away. Same order as the input.
 */
export async function saveExternalGames(
  games: readonly ExternalGame[],
  onprogress: OnProgress,
): Promise<string[]> {
  const known = new Set(games.flatMap((game) => identities(game.external_ids)));
  const isKnown = (parent: ExternalGame['parents'][number]) =>
    identities(parent.external_ids).some((id) => known.has(id));
  const parentOf = (game: ExternalGame) =>
    game.parents.find(isKnown) ?? (game.standalone_playable ? undefined : game.parents[0]);

  const bases = games.filter((game) => !parentOf(game));
  const children = games.filter((game) => parentOf(game));
  // Base games that nobody asked for are saved with just their name.
  const missing = new Map<string, ExternalGame>();
  for (const game of children) {
    const parent = parentOf(game);
    if (!parent || isKnown(parent)) continue;
    const { external_ids, title } = parent;
    missing.set(identities(external_ids).join(), createExternalGame({ kind: game.kind, title, external_ids }));
  }

  const idByIdentity = new Map<string, string>();
  const total = games.length + missing.size;
  let done = 0;
  const save = async (batch: readonly ExternalGame[]) => {
    const rows = batch.map((game): GameToSave => {
      const parent = parentOf(game);
      const parentId = parent && identities(parent.external_ids).map((id) => idByIdentity.get(id)).find(Boolean);
      return { ...game, parent_game_id: parentId ?? null };
    });
    const ids = await upsertGames(rows, (count) => onprogress(`Guardando ${done + count} de ${total}`));
    done += rows.length;
    const now = new Date().toISOString();
    const local = rows.flatMap((row, index): Game[] => {
      const id = ids[index];
      if (!id) return [];
      for (const identity of identities(row.external_ids)) idByIdentity.set(identity, id);
      // Parsing drops the fields that only make sense in the upload.
      return [gameSchema.parse({
        ...row,
        id,
        normalized_title: normalizeTitle(row.title),
        setup_min: null, table_space: null, noise_level: null,
        rules_pdf_url: null, tutorial_video_url: null, quick_rules_md: null,
        is_custom: false, created_at: now, updated_at: now,
      })];
    });
    // The server version, when there is one, knows more than this summary.
    await db.transaction('rw', db.games, async () => {
      const existing = await db.games.bulkGet(local.map((game) => game.id));
      await db.games.bulkPut(local.filter((_, index) => !existing[index]));
    });
  };
  await save([...bases, ...missing.values()]);
  await save(children);

  return games.map((game) => {
    const id = identities(game.external_ids).map((identity) => idByIdentity.get(identity)).find(Boolean);
    if (!id) throw new Error('A saved game has no id');
    return id;
  });
}

const slot = (gameId: string, platformId: string) => `${gameId} ${platformId}`;

/** Adds items for games that already exist, skipping the ones this library already has. */
async function addItems(
  entries: readonly { gameId: string; item: ItemDetails; isExtraCopy?: boolean }[],
  destination: Destination,
): Promise<ImportSummary> {
  const { owner_user_id, owner_group_id } = destination.owner;
  const taken = new Set<string>();
  await db.user_library_items
    .filter((item) =>
      item.owner_user_id === owner_user_id && item.owner_group_id === owner_group_id && item.deleted_at === null)
    .each((item) => { taken.add(slot(item.game_id, item.platform_id)); });

  const items: LibraryItem[] = [];
  for (const { gameId, item, isExtraCopy = false } of entries) {
    const key = slot(gameId, item.platform_id);
    if (taken.has(key) && !isExtraCopy) continue;
    taken.add(key);
    items.push(createItem(gameId, item, destination));
  }
  await saveItems(db, items);
  return { added: items.length, repeated: entries.length - items.length };
}

export async function importEntries(
  entries: readonly NewEntry[],
  destination: Destination,
  onprogress: OnProgress = () => undefined,
): Promise<ImportSummary> {
  const ids = await saveExternalGames(entries.map(({ game }) => game), onprogress);
  return addItems(entries.flatMap(({ item, isExtraCopy = false }, index) => {
    const gameId = ids[index];
    return gameId ? [{ gameId, item, isExtraCopy }] : [];
  }), destination);
}

interface BggDetails {
  games: ReadonlyMap<string | undefined, ExternalGame>;
  /** BGG failed halfway. Importing again asks for what is missing. */
  isIncomplete: boolean;
}

/** Reads from BGG the games that this device only knows from a summary. */
async function readBggDetails(
  wanted: readonly ExternalIds[],
  onprogress: OnProgress,
): Promise<BggDetails> {
  // Neither collections nor files bring these two, so having one means it was read in full.
  const isDetailed = (game: Game) => game.min_age !== null || game.motivations.length > 0;
  const known = new Set((await db.games.toArray()).filter(isDetailed).map((game) => game.external_ids.bgg_id));
  const missing = wanted.flatMap(({ bgg_id }) => (bgg_id && !known.has(bgg_id) ? [bgg_id] : []));
  const ids = [...new Set(missing)];
  const games = new Map<string | undefined, ExternalGame>();
  try {
    for (let start = 0; start < ids.length; start += BGG_DETAILS_BATCH) {
      onprogress(`Leyendo detalles de BoardGameGeek, ${start} de ${ids.length}`);
      for (const game of await getBggGames(ids.slice(start, start + BGG_DETAILS_BATCH))) {
        games.set(game.external_ids.bgg_id, game);
      }
    }
  } catch (error) {
    // Better an import with fewer details than none.
    console.warn('BGG details incomplete', error);
    return { games, isIncomplete: true };
  }
  return { games, isIncomplete: false };
}

/** The collection has names and players; difficulty, tags and base games need a second read. */
export async function withBggDetails(
  collection: ExternalSyncResult,
  onprogress: OnProgress,
): Promise<ExternalSyncResult & Pick<BggDetails, 'isIncomplete'>> {
  const wanted = collection.entries.map(({ game }) => game.external_ids);
  const { games, isIncomplete } = await readBggDetails(wanted, onprogress);
  return {
    ...collection,
    entries: collection.entries.map((entry) => ({
      ...entry,
      game: games.get(entry.game.external_ids.bgg_id) ?? entry.game,
    })),
    isIncomplete,
  };
}

const hasIdentity = (row: ImportedRow) => Object.keys(row.external_ids).length > 0;

const toExternalGame = (row: ImportedRow): ExternalGame =>
  createExternalGame({
    kind: row.kind,
    title: row.title,
    external_ids: row.external_ids,
    cover_url: row.external_ids.steam_appid ? steamCoverUrl(row.external_ids.steam_appid) : null,
    min_players: row.min_players,
    max_players: row.max_players,
    duration_min: row.duration_min,
    weight: row.weight,
    standalone_playable: !row.is_expansion,
  });

/** BGG knows more than the file, except how this person calls the game and files it. */
function completeGame(game: ExternalGame, details: ExternalGame | undefined): ExternalGame {
  if (!details) return game;
  // Taken from one side only: half of each could leave the minimum above the maximum.
  const { min_players, max_players } =
    details.min_players === null && details.max_players === null ? game : details;
  return {
    ...details,
    kind: game.kind,
    title: game.title,
    external_ids: { ...details.external_ids, ...game.external_ids },
    cover_url: details.cover_url ?? game.cover_url,
    min_players,
    max_players,
    duration_min: details.duration_min ?? game.duration_min,
    weight: details.weight ?? game.weight,
  };
}

type UnknownGame = Pick<ImportedRow, 'kind' | 'title'> &
  Partial<Pick<ImportedRow, 'min_players' | 'max_players' | 'duration_min' | 'weight'>>;

/** Rows without a known id reuse a game with the same name, or become a game of my own. */
async function saveUnknownGames(rows: readonly UnknownGame[]): Promise<string[]> {
  return db.transaction('rw', db.games, db.sync_outbox, async () => {
    const byName = new Map<string, string>();
    await db.games.each((game) => {
      if (canReuseGame(game)) byName.set(`${game.kind} ${game.normalized_title}`, game.id);
    });
    const created: CustomGameInput[] = [];
    const ids = rows.map((row) => {
      const name = `${row.kind} ${normalizeTitle(row.title)}`;
      const known = byName.get(name);
      if (known) return known;
      const { min_players = null, max_players = null, duration_min = null, weight = null } = row;
      const game = { ...createCustomGame(row.kind, row.title), min_players, max_players, duration_min, weight };
      created.push(game);
      byName.set(name, game.id);
      return game.id;
    });
    await saveNewCustomGames(db, created);
    return ids;
  });
}

export async function importRows(
  rows: readonly ImportedRow[],
  destination: Destination,
  onprogress: OnProgress,
): Promise<ImportSummary & Pick<BggDetails, 'isIncomplete'>> {
  const identified = rows.filter(hasIdentity);
  const unknown = rows.filter((row) => !hasIdentity(row));
  const details = await readBggDetails(identified.map((row) => row.external_ids), onprogress);
  const games = identified.map((row) =>
    completeGame(toExternalGame(row), details.games.get(row.external_ids.bgg_id)));
  const ids = [
    ...(games.length > 0 ? await saveExternalGames(games, onprogress) : []),
    ...(await saveUnknownGames(unknown)),
  ];
  const summary = await addItems([...identified, ...unknown].flatMap((row, index) => {
    const gameId = ids[index];
    const { platform_id, status, subscription_source, edition_language, personal_rating, notes } = row;
    return gameId
      ? [{ gameId, item: { platform_id, status, subscription_source, edition_language, personal_rating, notes } }]
      : [];
  }), destination);
  return { ...summary, isIncomplete: details.isIncomplete };
}

export type ShelfEntry = Omit<NewEntry, 'game'> &
  ({ game: ExternalGame } | { game: null; kind: GameKind; title: string });

/** Boxes of a photo: some found in a catalog, the rest just with the name that was read. */
export async function importShelf(
  entries: readonly ShelfEntry[],
  destination: Destination,
  onprogress: OnProgress,
): Promise<ImportSummary> {
  const known = entries.flatMap((entry) => (entry.game ? [entry] : []));
  const unknown = entries.flatMap((entry) => (entry.game ? [] : [entry]));
  const ids = [
    ...(known.length > 0 ? await saveExternalGames(known.map(({ game }) => game), onprogress) : []),
    ...(await saveUnknownGames(unknown)),
  ];
  return addItems([...known, ...unknown].flatMap(({ item, isExtraCopy = false }, index) => {
    const gameId = ids[index];
    return gameId ? [{ gameId, item, isExtraCopy }] : [];
  }), destination);
}
