import { z } from 'zod';
import type { BuiltinSlug } from '../constants.ts';
import type { Seat } from '../table/seats.ts';

export const PACK_TIERS = ['kids', 'family', 'adult'] as const;
export type PackTier = (typeof PACK_TIERS)[number];
export type PartyGame = BuiltinSlug;

export const PACK_CARDS_MAX = 500;
export const PACK_BYTES_MAX = 64 * 1024;
export const CARD_TEXT_MAX = 160;
export const CARD_LIST_MAX = 12;

const shortTextSchema = z.string().trim().min(1).max(60);
/** One word of a pack. What else it needs depends on the game: see problemOfCard(). */
export const packCardSchema = z.strictObject({
  text: z.string().trim().min(1).max(CARD_TEXT_MAX),
  /** A clue, a category or a level. */
  hint: shortTextSchema.optional(),
  /** Forbidden words or roles in a place. */
  list: z.array(shortTextSchema).min(1).max(CARD_LIST_MAX).optional(),
});
export type PackCard = z.infer<typeof packCardSchema>;

interface PartyRules {
  minPlayers: number;
  maxPlayers: number;
  /** Fewest cards for a pack to be playable. */
  minCards: number;
  usesTeams: boolean;
}
export const PARTY_RULES: Readonly<Record<PartyGame, PartyRules>> = {
  impostor: { minPlayers: 3, maxPlayers: 20, minCards: 1, usesTeams: false },
  tabu: { minPlayers: 4, maxPlayers: 20, minCards: 10, usesTeams: true },
  pictionary: { minPlayers: 4, maxPlayers: 20, minCards: 10, usesTeams: true },
  mimica: { minPlayers: 4, maxPlayers: 20, minCards: 10, usesTeams: true },
  quien_soy: { minPlayers: 2, maxPlayers: 20, minCards: 20, usesTeams: false },
  espia: { minPlayers: 3, maxPlayers: 12, minCards: 5, usesTeams: false },
  hombres_lobo: { minPlayers: 5, maxPlayers: 20, minCards: 1, usesTeams: false },
  codenames: { minPlayers: 4, maxPlayers: 20, minCards: 25, usesTeams: true },
};

/** Null when that many people can play. */
export function problemOfTable(game: PartyGame, players: readonly Seat[]): 'too_few' | 'too_many' | null {
  const { minPlayers, maxPlayers } = PARTY_RULES[game];
  if (players.length < minPlayers) return 'too_few';
  return players.length > maxPlayers ? 'too_many' : null;
}
