import type { z } from 'zod';
import { quietly } from './cache.ts';
import { db } from './db.ts';

/** What the table tools and the party games leave on this device, with or without an account. */
export async function readTool<T>(key: string, schema: z.ZodType<T>): Promise<T | undefined> {
  const row = await quietly(() => db.tools.get(key));
  return schema.safeParse(row?.value).data;
}

export const writeTool = (key: string, value: unknown) => quietly(() => db.tools.put({ key, value }));
export const dropTool = (key: string) => quietly(() => db.tools.delete(key));
