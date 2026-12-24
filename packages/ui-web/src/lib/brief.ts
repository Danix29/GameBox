const MEMORY_MS = 60_000;

const memories = new Set<Map<string, unknown>>();

/**
 * Several screens ask for the same people and groups one after the other. The answer, or the
 * question that is on its way, serves all of them for a minute. A failure is never kept.
 */
export function briefly<T>(load: (key: string) => Promise<T>, memoryMs = MEMORY_MS): (key?: string) => Promise<T> {
  const memory = new Map<string, { at: number; answer: Promise<T> }>();
  memories.add(memory);
  return (key = '') => {
    const known = memory.get(key);
    if (known && Date.now() - known.at < memoryMs) return known.answer;
    const entry = { at: Date.now(), answer: load(key) };
    memory.set(key, entry);
    entry.answer.catch(() => {
      if (memory.get(key) === entry) memory.delete(key);
    });
    return entry.answer;
  };
}

/** After any change of mine, and when the account closes. */
export function forgetBrief(): void {
  for (const memory of memories) memory.clear();
}
