import type { Table } from 'dexie';
import type { GameBoxDatabase, PackRow } from './db.ts';

// `anyOf()` and `filter()` walk a cursor, which wakes the page once per row. These ask in one go.

/** What these readings need of a table. */
interface Readable<T> {
  toArray: () => PromiseLike<T[]>;
  where: (index: string) => { equals: (key: string) => { toArray: () => PromiseLike<T[]> } };
}

/** With more keys than this, reading the whole table and choosing costs less than asking one by one. */
const KEYS_MAX = 40;

/** The rows with these keys, in any order. Those that are not there are left out. */
export async function rowsWithKeys<T>(table: Table<T, string>, keys: readonly string[]): Promise<T[]> {
  if (keys.length === 0) return [];
  return (await table.bulkGet([...keys])).filter((row) => row !== undefined);
}

/** The rows whose `index` is one of `keys`, in any order. `index` must be a text. */
export async function rowsWhere<T>(
  table: Readable<T>,
  index: string & keyof T,
  keys: readonly string[],
): Promise<T[]> {
  if (keys.length > KEYS_MAX) {
    const wanted = new Set<unknown>(keys);
    return (await table.toArray()).filter((row) => wanted.has(row[index]));
  }
  return (await Promise.all(keys.map((key) => table.where(index).equals(key).toArray()))).flat();
}

/** Packs with something still to be sent. */
export const unsentPacks = (database: GameBoxDatabase): Promise<PackRow[]> =>
  rowsWhere<PackRow>(database.party_packs, 'state', ['to_save', 'to_delete']);

/**
 * Leaves `next` where `current` was and touches only the rows that differ: every write wakes the
 * screens that show the table, also when it writes the same again. O(rows).
 */
export async function replaceRows<T, Key>(
  table: Table<T, Key>,
  current: readonly T[],
  next: readonly T[],
): Promise<void> {
  if (current.length === 0) {
    if (next.length > 0) await table.bulkPut(next);
    return;
  }
  const { keyPath } = table.schema.primKey;
  const read = (row: T, path: string) => Reflect.get(row as object, path) as unknown;
  const keyOf = (row: T): Key =>
    (Array.isArray(keyPath) ? keyPath.map((path) => read(row, path)) : read(row, keyPath ?? '')) as Key;
  const known = new Map(current.map((row) => [String(keyOf(row)), row]));
  const changed = next.filter((row) => {
    const key = String(keyOf(row));
    const before = known.get(key);
    known.delete(key);
    return before === undefined || JSON.stringify(before) !== JSON.stringify(row);
  });
  if (known.size > 0) await table.bulkDelete([...known.values()].map(keyOf));
  if (changed.length > 0) await table.bulkPut(changed);
}
