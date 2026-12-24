import type * as z from 'zod/mini';
import { forgetBrief } from './brief.ts';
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

export async function readSnapshot<T>(key: string, schema: z.ZodMiniType<T>): Promise<T | undefined> {
  const snapshot = await quietly(() => db.snapshots.get(key));
  return schema.safeParse(snapshot?.value).data;
}

/** The same answer comes again and again: reading what is kept costs less than writing it. */
export const writeSnapshot = (key: string, value: unknown) =>
  quietly(async () => {
    const kept = await db.snapshots.get(key);
    if (kept && JSON.stringify(kept.value) === JSON.stringify(value)) return;
    await db.snapshots.put({ key, value });
  });

/** Reads from the network and falls back to the last valid local copy when offline. */
export async function networkFirst<T>(
  key: string,
  schema: z.ZodMiniType<T>,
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
  // The screen does not wait for the copy.
  void writeSnapshot(key, value);
  return value;
}

/** Everything this account left on the device, including the library. */
export const clearLocalData = () => {
  forgetBrief();
  return quietly(() => clearDatabase(db));
};
