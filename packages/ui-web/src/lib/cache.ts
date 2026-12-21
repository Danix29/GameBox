import { Dexie, type EntityTable } from 'dexie';
import type { z } from 'zod';
import { isNetworkError } from './errors.ts';

interface Snapshot {
  key: string;
  value: unknown;
}

const db = new Dexie('gamebox') as Dexie & { snapshots: EntityTable<Snapshot, 'key'> };
db.version(1).stores({ snapshots: 'key' });

/** Storage failures (private mode, full disk) must never break an online session. */
async function quietly<T>(task: () => PromiseLike<T>): Promise<T | undefined> {
  try {
    return await task();
  } catch (error) {
    console.warn('Local cache unavailable', error);
    return undefined;
  }
}

/** Reads from the network and falls back to the last valid local copy when offline. */
export async function networkFirst<T>(
  key: string,
  schema: z.ZodType<T>,
  fetcher: () => Promise<unknown>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await fetcher();
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    const snapshot = await quietly(() => db.snapshots.get(key));
    const cached = schema.safeParse(snapshot?.value);
    if (cached.success) return cached.data;
    throw error;
  }
  const value = schema.parse(raw);
  await quietly(() => db.snapshots.put({ key, value }));
  return value;
}

export const clearCache = () => quietly(() => db.snapshots.clear());
