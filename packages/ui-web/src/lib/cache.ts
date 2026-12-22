import type { z } from 'zod';
import { clearDatabase, db } from './db.ts';
import { isNetworkError } from './errors.ts';

/** Storage failures (private mode, full disk) must never break an online session. */
export async function quietly<T>(task: () => PromiseLike<T>): Promise<T | undefined> {
  try {
    return await task();
  } catch (error) {
    console.warn('Local cache unavailable', error);
    return undefined;
  }
}

export async function readSnapshot<T>(key: string, schema: z.ZodType<T>): Promise<T | undefined> {
  const snapshot = await quietly(() => db.snapshots.get(key));
  return schema.safeParse(snapshot?.value).data;
}

export const writeSnapshot = (key: string, value: unknown) =>
  quietly(() => db.snapshots.put({ key, value }));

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
    const cached = await readSnapshot(key, schema);
    if (cached !== undefined) return cached;
    throw error;
  }
  const value = schema.parse(raw);
  await writeSnapshot(key, value);
  return value;
}

/** Everything this account left on the device, including the library. */
export const clearLocalData = () => quietly(() => clearDatabase(db));
