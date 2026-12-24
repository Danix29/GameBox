import type { Table } from 'dexie';

/**
 * Leaves `next` where `current` was and touches only the rows that differ: every write wakes the
 * screens that show the table, also when it writes the same again. O(rows).
 */
export async function replaceRows<T, Key>(
  table: Table<T, Key>,
  current: readonly T[],
  next: readonly T[],
): Promise<void> {
  const { keyPath } = table.schema.primKey;
  const paths = [keyPath ?? []].flat();
  const keyOf = (row: T): Key => {
    const parts = paths.map((path) => Reflect.get(row as object, path) as unknown);
    return (typeof keyPath === 'string' ? parts[0] : parts) as Key;
  };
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
