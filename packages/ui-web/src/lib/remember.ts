import type * as z from 'zod/mini';

const PREFIX = 'gamebox:view:';

/**
 * How someone left a screen: an order, a tab. Read at once, so that nothing jumps while opening.
 * Nothing personal goes here, because it stays on the device after signing out.
 */
export function recall<T>(key: string, schema: z.ZodMiniType<T>, fallback: NoInfer<T>): T {
  try {
    const saved = localStorage.getItem(PREFIX + key);
    return saved === null ? fallback : (schema.safeParse(JSON.parse(saved)).data ?? fallback);
  } catch {
    return fallback;
  }
}

export function remember(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage unavailable: it lasts until the page closes.
  }
}
