import 'fake-indexeddb/auto';
import Dexie, { type Table } from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { replaceRows, rowsWhere, rowsWithKeys } from '../src/lib/table-writes.ts';

interface Row {
  id: string;
  kind: string;
  value: number;
}
let database: Dexie & { rows: Table<Row, string> };
const rows = Array.from({ length: 100 }, (_, index): Row => ({ id: `r${index}`, kind: `k${index % 50}`, value: index }));
const idsOf = (list: readonly Row[]) => list.map(({ id }) => id).sort();

beforeEach(async () => {
  database = new Dexie(crypto.randomUUID()) as typeof database;
  database.version(1).stores({ rows: 'id, kind' });
  await database.rows.bulkAdd(rows);
});
afterEach(() => database.delete());

it('reads by key and leaves out what is not there', async () => {
  expect(idsOf(await rowsWithKeys(database.rows, ['r1', 'nobody', 'r2']))).toEqual(['r1', 'r2']);
  expect(await rowsWithKeys(database.rows, [])).toEqual([]);
});

it('reads by index the same with few keys as with many', async () => {
  const whole = vi.spyOn(database.rows, 'toArray');
  expect(idsOf(await rowsWhere(database.rows, 'kind', ['k1', 'k2', 'nothing']))).toEqual(['r1', 'r2', 'r51', 'r52']);
  expect(whole).not.toHaveBeenCalled();
  const kinds = Array.from({ length: 45 }, (_, index) => `k${index}`);
  expect(await rowsWhere(database.rows, 'kind', kinds)).toHaveLength(90);
  expect(whole).toHaveBeenCalledOnce();
  expect(await rowsWhere(database.rows, 'kind', [])).toEqual([]);
});

it('writes only what differs', async () => {
  const put = vi.spyOn(database.rows, 'bulkPut');
  const remove = vi.spyOn(database.rows, 'bulkDelete');
  await replaceRows(database.rows, rows, rows.map((row) => ({ ...row })));
  await replaceRows(database.rows, [], []);
  expect(put).not.toHaveBeenCalled();
  const next = rows.slice(1).map((row) => (row.id === 'r5' ? { ...row, value: -1 } : row));
  await replaceRows(database.rows, rows, next);
  expect(put).toHaveBeenCalledExactlyOnceWith([{ id: 'r5', kind: 'k5', value: -1 }]);
  expect(remove).toHaveBeenCalledExactlyOnceWith(['r0']);
});
