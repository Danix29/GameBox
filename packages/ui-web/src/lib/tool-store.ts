import type * as z from 'zod/mini';
import { quietly } from './cache.ts';
import { db } from './db.ts';

/** Several taps in a row end up in one write. */
const SAVE_MS = 250;

const waiting = new Map<string, unknown>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Writes at once what was waiting. */
export async function flushTools(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (waiting.size === 0) return;
  const rows = [...waiting].map(([key, value]) => ({ key, value }));
  await quietly(() => db.tools.bulkPut(rows));
  // Only then: whoever reads meanwhile finds them here.
  for (const { key, value } of rows) if (waiting.get(key) === value) waiting.delete(key);
}

// The system may close the app without another warning.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushTools();
  });
}

/** What the table tools and the party games leave on this device, with or without an account. */
export async function readTool<T>(key: string, schema: z.ZodMiniType<T>): Promise<T | undefined> {
  if (waiting.has(key)) return schema.safeParse(waiting.get(key)).data;
  const row = await quietly(() => db.tools.get(key));
  return schema.safeParse(row?.value).data;
}

export const writeTool = (key: string, value: unknown) => {
  waiting.delete(key);
  return quietly(() => db.tools.put({ key, value }));
};

/** For what changes with every tap. */
export function writeToolSoon(key: string, value: unknown): void {
  waiting.set(key, value);
  timer ??= setTimeout(() => void flushTools(), SAVE_MS);
}

export const dropTool = (key: string) => {
  waiting.delete(key);
  return quietly(() => db.tools.delete(key));
};
