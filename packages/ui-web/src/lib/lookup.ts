/** Asks «is it one of these?» many times about a long list. */
export function oneOf<T>(values: Iterable<T>): (value: T) => boolean {
  const all = new Set(values);
  return (value) => all.has(value);
}

/** Each one once, in the order they came. */
export const unique = <T>(values: Iterable<T>): T[] => [...new Set(values)];
