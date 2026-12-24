/** Search key for a title. Mirrors private.normalize_title() in migration 0004. */
export function normalizeTitle(raw: string): string {
  const key = raw
    .replace(/[™®©]/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u0001-\u002f\u003a-\u0060\u007b-\u00bf\u2000-\u206f\u3000-\u303f]+/g, ' ')
    .trim();
  return key || raw.trim().toLowerCase();
}

/** Spanish order for names. One collator for the whole app: `localeCompare` builds its own each time. */
export const compareNames: (a: string, b: string) => number = new Intl.Collator('es').compare;
