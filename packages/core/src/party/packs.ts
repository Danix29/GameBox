import { z } from 'zod';
import { BUILTIN_SLUGS } from '../constants.ts';
import { parseCsv, stripFormulaPrefix } from '../csv.ts';
import { visibilitySchema } from '../schemas.ts';
import { normalizeTitle } from '../title.ts';
import {
  CARD_LIST_MAX,
  PACK_BYTES_MAX,
  PACK_CARDS_MAX,
  PACK_TIERS,
  packCardSchema,
  PARTY_RULES,
  type PackCard,
  type PackTier,
  type PartyGame,
} from './types.ts';

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });

/** Null when the card has all that the game needs. */
export function problemOfCard(game: PartyGame, card: PackCard): 'too_long' | 'needs_list' | null {
  if (game !== 'hombres_lobo' && card.text.length > 60) return 'too_long';
  return (game === 'tabu' || game === 'espia') && (card.list?.length ?? 0) < 3 ? 'needs_list' : null;
}

export const packInputSchema = z
  .strictObject({
    id: idSchema,
    game_type: z.enum(BUILTIN_SLUGS),
    title: z.string().trim().min(1).max(60),
    age_tier: z.enum(PACK_TIERS),
    words: z.array(packCardSchema).min(1).max(PACK_CARDS_MAX),
    owner_group_id: idSchema.nullable(),
    visibility: visibilitySchema,
  })
  .refine(({ game_type, words }) => words.every((card) => problemOfCard(game_type, card) === null), {
    message: 'A card lacks something that the game needs',
    path: ['words'],
  })
  // One byte per ASCII character and up to three for the rest, without needing TextEncoder.
  .refine(({ words }) => byteLength(JSON.stringify(words)) <= PACK_BYTES_MAX, { path: ['words'] })
  .refine(({ visibility, owner_group_id }) => visibility !== 'group' || owner_group_id !== null, {
    path: ['owner_group_id'],
  });
export type PackInput = z.infer<typeof packInputSchema>;

/** Row of list_party_packs(). */
export const partyPackSchema = packInputSchema.safeExtend({
  is_mine: z.boolean(),
  owner_name: z.string().nullable(),
  updated_at: timestampSchema,
});
export type PartyPack = z.infer<typeof partyPackSchema>;

export function byteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Packs for adults do not exist while the parental filter is on or a minor plays. */
export const isTierAllowed = (
  tier: PackTier,
  { parentalFilter, hasMinors }: { parentalFilter: boolean; hasMinors: boolean },
): boolean => tier !== 'adult' || !(parentalFilter || hasMinors);

/** How the words that come with the app are written: "text", "text|hint" or "text|a, b, c". */
export type BuiltinPack = Readonly<Record<PackTier, string>>;

export function readBuiltinPack(game: PartyGame, pack: BuiltinPack, tier: PackTier): PackCard[] {
  const hasList = game === 'tabu' || game === 'espia';
  return pack[tier]
    .trim()
    .split('\n')
    .map((line) => {
      const [text = '', extra = ''] = line.trim().split('|');
      if (extra === '') return { text };
      return hasList ? { text, list: extra.split(',').map((word) => word.trim()) } : { text, hint: extra };
    });
}

// Import and export -----------------------------------------------------------

export interface PackImport {
  /** Null when the file does not say. */
  title: string | null;
  game: PartyGame | null;
  tier: PackTier | null;
  cards: PackCard[];
  /** Cards left out: repeated, empty, too long or without what the game needs. */
  skipped: number;
}

/** No formulas, no control characters and no more spaces than needed. */
const clean = (value: string): string =>
  stripFormulaPrefix(value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

const LIST_SEPARATOR = /[|/]/;
const TEXT_COLUMNS = ['texto', 'palabra', 'personaje', 'lugar', 'text', 'word'];
const HINT_COLUMNS = ['pista', 'categoria', 'nivel', 'hint'];
const LIST_COLUMNS = ['prohibidas', 'roles', 'lista', 'list'];

function readRows(text: string): unknown[] {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map(normalizeTitle);
  const columnOf = (options: readonly string[]) => names.findIndex((name) => options.includes(name));
  const [textColumn, hintColumn, listColumn] = [TEXT_COLUMNS, HINT_COLUMNS, LIST_COLUMNS].map(columnOf) as [
    number,
    number,
    number,
  ];
  // Without a header it is a plain list of words, one per line.
  if (textColumn < 0) return [header, ...rows].map(([word]) => word);
  return rows.map((row) => ({
    text: row[textColumn],
    hint: row[hintColumn],
    list: row[listColumn]?.split(LIST_SEPARATOR),
  }));
}

const looseCardSchema = z.union([
  z.string().transform((text) => ({ text, hint: undefined, list: undefined })),
  z.object({
    text: z.string(),
    hint: z.string().optional(),
    list: z.array(z.string()).optional(),
  }),
]);
const looseFileSchema = z.object({
  title: z.string().optional(),
  game_type: z.enum(BUILTIN_SLUGS).optional().catch(undefined),
  age_tier: z.enum(PACK_TIERS).optional().catch(undefined),
  words: z.array(z.unknown()),
});

function readCard(raw: unknown): PackCard | null {
  const loose = looseCardSchema.safeParse(raw).data;
  if (!loose) return null;
  const hint = clean(loose.hint ?? '');
  const list = (loose.list ?? []).map(clean).filter((word) => word !== '').slice(0, CARD_LIST_MAX);
  const card = { text: clean(loose.text), ...(hint && { hint }), ...(list.length > 0 && { list }) };
  return packCardSchema.safeParse(card).data ?? null;
}

/**
 * Reads a pack made elsewhere, in JSON or CSV. Everything is text that will only ever be shown as
 * text. Null when the file is neither, or is too large. O(size of the file).
 */
export function importPack(text: string, game: PartyGame | null = null): PackImport | null {
  if (byteLength(text) > PACK_BYTES_MAX * 2) return null;
  let file: z.infer<typeof looseFileSchema>;
  if (/^\s*[[{]/.test(text)) {
    try {
      const json: unknown = JSON.parse(text);
      file = looseFileSchema.parse(Array.isArray(json) ? { words: json } : json);
    } catch {
      return null;
    }
  } else file = { words: readRows(text) };

  const target = game ?? file.game_type ?? null;
  const known = new Set<string>();
  const cards: PackCard[] = [];
  for (const raw of file.words) {
    const card = readCard(raw);
    const key = card ? card.text.toLocaleLowerCase('es') : '';
    if (!card || known.has(key) || cards.length >= PACK_CARDS_MAX) continue;
    if (target !== null && problemOfCard(target, card) !== null) continue;
    known.add(key);
    cards.push(card);
  }
  const title = clean(file.title ?? '').slice(0, 60);
  return {
    title: title || null,
    game: target,
    tier: file.age_tier ?? null,
    cards,
    skipped: file.words.length - cards.length,
  };
}

/** The same shape that importPack() reads. */
export const exportPack = ({ title, game_type, age_tier, words }: PackInput) => ({
  title,
  game_type,
  age_tier,
  words,
});

export const hasEnoughCards = (game: PartyGame, cards: readonly PackCard[]): boolean =>
  cards.length >= PARTY_RULES[game].minCards;
