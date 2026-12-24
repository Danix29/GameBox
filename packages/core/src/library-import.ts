import * as z from 'zod/mini';
import { externalIdsSchema, gameKindSchema, libraryStatusSchema, subscriptionSourceSchema } from './catalog.ts';
import {
  LIBRARY_STATUSES,
  PLATFORM_IDS,
  type GameKind,
  type LibraryStatus,
  type PlatformId,
  type SubscriptionSource,
} from './constants.ts';
import { parseCsv, stripFormulaPrefix } from './csv.ts';
import { intInRange } from './providers.ts';
import { normalizeTitle } from './title.ts';

export const IMPORT_MAX_CHARS = 5_000_000;
export const IMPORT_MAX_ROWS = 5000;

/** Column names from GameBox, Playnite exporters and the BGG collection download. */
const COLUMNS = {
  title: ['title', 'titulo', 'name', 'nombre', 'objectname', 'game', 'juego'],
  kind: ['kind', 'tipo'],
  platform: ['platform', 'platforms', 'plataforma', 'plataformas'],
  source: ['source', 'sources', 'fuente', 'library', 'tienda'],
  gameId: ['gameid'],
  bggId: ['objectid', 'bggid', 'bgg id'],
  steamId: ['steam appid', 'steamappid', 'appid', 'steam id'],
  igdbId: ['igdbid', 'igdb id'],
  status: ['status', 'estado', 'completionstatus', 'completion status'],
  installed: ['isinstalled', 'installed', 'instalado', 'installation status', 'installationstatus'],
  subscription: ['subscription', 'suscripcion', 'subscription source'],
  own: ['own'],
  previouslyOwned: ['prevowned'],
  wishlist: ['wishlist'],
  itemType: ['itemtype'],
  minPlayers: ['minplayers', 'min players', 'jugadores min', 'min jugadores'],
  maxPlayers: ['maxplayers', 'max players', 'jugadores max', 'max jugadores'],
  duration: ['playingtime', 'duration', 'duration min', 'duracion', 'duracion min'],
  weight: ['avgweight', 'peso', 'complejidad'],
  language: ['language', 'idioma', 'edition language'],
  rating: ['personal rating', 'valoracion'],
  bggRating: ['rating'],
  notes: ['notes', 'notas', 'comment', 'comentario'],
} as const;
type Column = keyof typeof COLUMNS;
type Cells = Partial<Record<Column, string>>;

const COLUMN_BY_HEADER = new Map(
  Object.entries(COLUMNS).flatMap(([column, names]) =>
    names.map((name): [string, Column] => [name, column as Column]),
  ),
);

export const importedRowSchema = z.object({
  title: z.string().check(z.minLength(1), z.maxLength(200)),
  kind: gameKindSchema,
  platform_id: z.enum(PLATFORM_IDS),
  status: libraryStatusSchema,
  subscription_source: z.nullable(subscriptionSourceSchema),
  external_ids: externalIdsSchema,
  is_expansion: z.boolean(),
  min_players: z.nullable(z.number()),
  max_players: z.nullable(z.number()),
  duration_min: z.nullable(z.number()),
  weight: z.nullable(z.number()),
  edition_language: z.nullable(z.string().check(z.maxLength(40))),
  personal_rating: z.nullable(z.number()),
  notes: z.nullable(z.string().check(z.maxLength(2000))),
});
export type ImportedRow = z.infer<typeof importedRowSchema>;

export interface ImportResult {
  rows: ImportedRow[];
  /** Position of each unusable record, counting from 1 and without the header. */
  skipped: number[];
}

export class ImportError extends Error {
  readonly reason: 'too_large' | 'too_many_rows' | 'no_title_column' | 'invalid_json' | 'empty';
  constructor(reason: ImportError['reason']) {
    super(reason);
    this.name = 'ImportError';
    this.reason = reason;
  }
}

/** First match wins, so the specific names come before the generic ones. */
const PLATFORM_PATTERNS: readonly (readonly [RegExp, PlatformId])[] = [
  [/\b(emulador de switch|yuzu|ryujinx)\b/, 'emulator_switch'],
  [/\b(emulador de ps3|rpcs3)\b/, 'emulator_ps3'],
  [/\b(retro|retroarch|emulador|emulator|nes|snes|entertainment system|game boy|nintendo 64|nintendo ds|nintendo 3ds|gamecube|wii|sega|psp|atari|playstation 2|ps2|arcade)\b/, 'emulator_retro'],
  [/\b(switch)\b/, 'nintendo_switch'],
  [/\b(ps5|playstation 5)\b/, 'ps5'],
  [/\b(ps4|playstation 4)\b/, 'ps4'],
  [/\b(ps3|playstation 3)\b/, 'ps3'],
  [/\b(playstation|psn)\b/, 'ps5'],
  [/\b(xbox|game pass|microsoft store)\b/, 'xbox'],
  [/\bsteam\b/, 'steam'],
  [/\bepic\b/, 'epic'],
  [/\bhydra\b/, 'hydra'],
  [/\b(android|google play)\b/, 'android'],
  [/\b(ios|iphone|ipad|app store)\b/, 'ios'],
  [/\b(mesa|board|physical|fisico)\b/, 'physical_board'],
  // Said on purpose, which is not the same as not saying it.
  [/^otr[ao]$/, 'other'],
];

const findPlatform = (text: string) => PLATFORM_PATTERNS.find(([pattern]) => pattern.test(text))?.[1];

function resolvePlatform(cells: Cells, isBoard: boolean): PlatformId {
  const exact = PLATFORM_IDS.find((id) => id === cells.platform?.trim().toLowerCase());
  if (exact) return exact;
  // The store is more precise than "PC (Windows)", and the console more than "PlayStation".
  const platform = findPlatform(normalizeTitle(cells.platform ?? ''));
  const source = findPlatform(normalizeTitle(cells.source ?? ''));
  return platform ?? source ?? (isBoard ? 'physical_board' : 'other');
}

const SUBSCRIPTION_PATTERNS: readonly (readonly [RegExp, SubscriptionSource])[] = [
  [/game ?pass/, 'gamepass'],
  [/(ps|playstation) ?plus/, 'psplus'],
  [/switch online/, 'switch_online'],
  [/ea play/, 'ea_play'],
  [/steam family|familia de steam/, 'steam_family'],
];

/** What the app shows and what a person would type, without accents or capitals. */
const KIND_WORDS: readonly (readonly [RegExp, GameKind])[] = [
  [/^(juego de )?mesa$/, 'board'],
  [/^videojuego$/, 'video'],
  [/^(juego de )?fiesta$/, 'party'],
  [/^utilitario$/, 'utility'],
];

/** The same for statuses, plus what Playnite writes. */
const STATUS_WORDS: readonly (readonly [RegExp, LibraryStatus])[] = [
  [/^(beaten|completado|terminado)$/, 'completed'],
  [/^(jugando|jugando ahora)$/, 'playing'],
  [/^(prestado|dejado)$/, 'lent_out'],
  [/^(lo quiero|deseado|lista de deseos)$/, 'wishlist'],
  [/^(vendido|perdido|vendido o perdido)$/, 'sold_lost'],
  [/^(lo tengo en )?fisico$/, 'owned_physical'],
  [/^(lo tengo en )?digital$/, 'owned_digital'],
  [/^(con )?suscripcion$/, 'subscription'],
  [/^compartido en familia$/, 'family_shared'],
  [/^copia local$/, 'unofficial_local'],
  [/^(plan to play|on hold|backlog|pendiente|pendiente de jugar)$/, 'backlog'],
];

const isTrue = (value: string | undefined) =>
  /^(1|true|yes|si|sí|x|installed|instalado)$/i.test(value?.trim() ?? '');

function resolveStatus(cells: Cells, isBoard: boolean, subscription: SubscriptionSource | null): LibraryStatus {
  const raw = cells.status?.trim().toLowerCase() ?? '';
  const exact = LIBRARY_STATUSES.find((status) => status === raw);
  if (exact) return exact;
  if (cells.own !== undefined && !isTrue(cells.own)) {
    return isTrue(cells.previouslyOwned) ? 'sold_lost' : 'wishlist';
  }
  const words = normalizeTitle(raw);
  const known = STATUS_WORDS.find(([pattern]) => pattern.test(words))?.[1];
  if (known && known !== 'backlog') return known;
  if (isTrue(cells.installed) || /^(instalado|installed)$/.test(words)) return 'installed';
  if (known) return known;
  if (subscription) return subscription === 'steam_family' ? 'family_shared' : 'subscription';
  return isBoard ? 'owned_physical' : 'owned_digital';
}

function resolveKind(value = ''): GameKind | undefined {
  const words = normalizeTitle(value);
  return gameKindSchema.safeParse(words).data ?? KIND_WORDS.find(([pattern]) => pattern.test(words))?.[1];
}

const numericId = (value: string | undefined) => {
  const id = value?.trim() ?? '';
  return /^[1-9][0-9]{0,9}$/.test(id) ? id : undefined;
};
const text = (value: string | undefined, max: number) => stripFormulaPrefix(value ?? '').slice(0, max);

function toRow(cells: Cells): ImportedRow | null {
  const bggId = numericId(cells.bggId);
  const kind = resolveKind(cells.kind);
  const origin = normalizeTitle(`${cells.source ?? ''} ${cells.subscription ?? ''} ${cells.platform ?? ''}`);
  const isBoard = kind ? kind === 'board' : bggId !== undefined || /\b(mesa|board|physical)\b/.test(origin);
  const subscription = SUBSCRIPTION_PATTERNS.find(([pattern]) => pattern.test(origin))?.[1] ??
    subscriptionSourceSchema.safeParse(cells.subscription?.trim().toLowerCase()).data ?? null;
  const platform = resolvePlatform(cells, isBoard);
  const steamId = numericId(cells.steamId) ?? (platform === 'steam' ? numericId(cells.gameId) : undefined);
  const igdbId = numericId(cells.igdbId);
  const weight = Number(cells.weight?.replace(',', '.'));
  const bggRating = Number(cells.bggRating);
  const minPlayers = intInRange(cells.minPlayers, 1, 999);
  const maxPlayers = intInRange(cells.maxPlayers, 1, 999);
  const hasValidRange = minPlayers === null || maxPlayers === null || minPlayers <= maxPlayers;

  const row = importedRowSchema.safeParse({
    title: text(cells.title, 200),
    kind: kind ?? (isBoard ? 'board' : 'video'),
    platform_id: platform,
    status: resolveStatus(cells, isBoard, subscription),
    subscription_source: subscription,
    external_ids: {
      ...(bggId && { bgg_id: bggId }),
      ...(steamId && { steam_appid: steamId }),
      ...(igdbId && { igdb_id: igdbId }),
    },
    is_expansion: cells.itemType?.trim().toLowerCase() === 'expansion',
    min_players: hasValidRange ? minPlayers : null,
    max_players: hasValidRange ? maxPlayers : null,
    duration_min: intInRange(cells.duration, 1, 10_000),
    weight: weight >= 1 && weight <= 5 ? Math.round(weight * 100) / 100 : null,
    edition_language: text(cells.language, 40) || null,
    // BGG rates from 1 to 10, GameBox from 1 to 5.
    personal_rating: intInRange(cells.rating, 1, 5) ??
      (bggRating >= 1 && bggRating <= 10 ? Math.max(1, Math.round(bggRating / 2)) : null),
    notes: text(cells.notes, 2000) || null,
  });
  return row.data ?? null;
}

/** Playnite scripts write plain values, { Name } objects or lists of either. */
function jsonCell(value: unknown): string {
  if (Array.isArray(value)) return value.map(jsonCell).join(', ');
  if (typeof value === 'object' && value !== null) return 'Name' in value ? jsonCell(value.Name) : '';
  return value === null || value === undefined ? '' : String(value);
}

function readJson(input: string): Cells[] {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    throw new ImportError('invalid_json');
  }
  const records = z.array(z.record(z.string(), z.unknown())).safeParse(data);
  if (!records.success) throw new ImportError('invalid_json');
  return records.data.map((record) =>
    toCells(Object.entries(record).map(([header, value]) => [header, jsonCell(value)])),
  );
}

function toCells(pairs: readonly (readonly [string, string])[]): Cells {
  const cells: Cells = {};
  for (const [header, value] of pairs) {
    const column = COLUMN_BY_HEADER.get(normalizeTitle(header));
    if (column && cells[column] === undefined) cells[column] = value;
  }
  return cells;
}

function readCsv(input: string): Cells[] {
  const [headers = [], ...records] = parseCsv(input);
  if (!headers.some((header) => COLUMN_BY_HEADER.get(normalizeTitle(header)) === 'title')) {
    throw new ImportError('no_title_column');
  }
  return records.map((record) => toCells(headers.map((header, index) => [header, record[index] ?? ''])));
}

/** Reads a CSV or a JSON list. A bad row is skipped and reported; a bad file throws. */
export function parseLibraryFile(content: string): ImportResult {
  if (content.length > IMPORT_MAX_CHARS) throw new ImportError('too_large');
  const input = content.replace(/^\ufeff/, '').trim();
  if (input === '') throw new ImportError('empty');
  const records = input.startsWith('[') ? readJson(input) : readCsv(input);
  if (records.length > IMPORT_MAX_ROWS) throw new ImportError('too_many_rows');

  const result: ImportResult = { rows: [], skipped: [] };
  records.forEach((cells, index) => {
    const row = toRow(cells);
    if (row) result.rows.push(row);
    else result.skipped.push(index + 1);
  });
  return result;
}
