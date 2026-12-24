import { formatCsv, type LibraryEntry, type OwnedGame } from '@gamebox/core';
import { downloadText } from './download.ts';
import { KINDS, STATUSES, SUBSCRIPTIONS } from './labels.ts';

/** The importer knows these names, so the file can come back in. */
const HEADERS = [
  'Nombre', 'Tipo', 'Plataforma', 'Estado', 'Suscripción', 'Jugadores mín', 'Jugadores máx', 'Duración',
  'Complejidad', 'Idioma', 'Valoración', 'Notas', 'BGG ID', 'Steam AppID', 'IGDB ID',
];

const toRow = ({ item, game }: OwnedGame, platformName: (id: string) => string) => [
  game.title,
  KINDS[game.kind],
  platformName(item.platform_id),
  STATUSES[item.status],
  item.subscription_source && SUBSCRIPTIONS[item.subscription_source],
  game.min_players,
  game.max_players,
  game.duration_min,
  game.weight,
  item.edition_language,
  item.personal_rating,
  item.notes,
  game.external_ids.bgg_id ?? null,
  game.external_ids.steam_appid ?? null,
  game.external_ids.igdb_id ?? null,
];

export const libraryToCsv = (entries: readonly LibraryEntry[], platformName: (id: string) => string): string =>
  formatCsv([HEADERS, ...entries.flatMap((entry) => [entry, ...entry.expansions].map((owned) => toRow(owned, platformName)))]);

export const downloadLibrary = (entries: readonly LibraryEntry[], platformName: (id: string) => string): void =>
  downloadText('gamebox-biblioteca.csv', libraryToCsv(entries, platformName), 'text/csv');
