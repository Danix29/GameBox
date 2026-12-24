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

/** Order of the keys that normalizeTitle() writes. Without accents nor capitals no language is needed. */
export const compareKeys = (a: string, b: string): number => (a < b ? -1 : Number(a > b));

let collator: Intl.Collator | undefined;
/** Spanish order for names. One collator for the whole app, built with the first list that needs it. */
export const compareNames = (a: string, b: string): number => (collator ??= new Intl.Collator('es')).compare(a, b);
