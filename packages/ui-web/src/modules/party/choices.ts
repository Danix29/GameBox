import type { BuiltinSlug } from '@gamebox/core/constants';
import { ageTierFromBirthYear, type Profile } from '@gamebox/core';
import { hasEnoughCards, isTierAllowed } from '@gamebox/core/party/packs';
import { PACK_TIERS, PARTY_RULES, type PackCard, type PackTier } from '@gamebox/core/party/types';
import { SEATS_MAX, type Seat } from '@gamebox/core/table/seats';
import { z } from 'zod';
import type { PackRow } from '../../lib/db.ts';
import { readTool, writeTool } from '../../lib/tool-store.ts';

export const TIER_LABELS: Readonly<Record<PackTier, string>> = { kids: 'Infantil', family: 'Familiar', adult: 'Adultos' };
export const MINUTES = [3, 5, 8, 10] as const;
export const SECONDS = [45, 60, 90, 120] as const;
export const TURNS = [1, 2, 3, 5] as const;
export const SKIPS = [[0, 'Ninguna'], [3, 'Hasta 3'], [null, 'Sin límite']] as const;

const choicesSchema = z.object({
  tier: z.enum(PACK_TIERS),
  /** Null: the words that come with the app. */
  packId: z.string().nullable(),
  minutes: z.number().int().min(1).max(30),
  seconds: z.number().int().min(10).max(300),
  rounds: z.number().int().min(1).max(20),
  maxSkips: z.number().int().min(0).max(20).nullable(),
  impostors: z.number().int().min(1).max(2),
  showsHint: z.boolean(),
  /** Who goes with whom. In codenames, the first of each team gives the clues. */
  teams: z.array(z.array(z.string().max(40)).max(SEATS_MAX)).max(6),
});
export type Choices = z.infer<typeof choicesSchema>;
const DEFAULT: Choices = {
  tier: 'family', packId: null, minutes: 5, seconds: 60, rounds: 2, maxSkips: 3, impostors: 1, showsHint: true, teams: [],
};

const keyOf = (game: BuiltinSlug) => `party-choices:${game}`;
export const readChoices = async (game: BuiltinSlug): Promise<Choices> => (await readTool(keyOf(game), choicesSchema)) ?? DEFAULT;
export const saveChoices = (game: BuiltinSlug, choices: Choices) => writeTool(keyOf(game), choices);

/** Known to be under 18. Without a birth year there is only the parental filter. */
export const isUnderAge = (profile: Profile | null, now = new Date()): boolean =>
  !['adult_18_plus', 'unknown'].includes(ageTierFromBirthYear(profile?.birth_year ?? null, now));

export interface Company {
  parentalFilter: boolean;
  hasMinors: boolean;
}

/** The packs that can be chosen. Those for adults do not even appear when they are not allowed. */
export const listPacksFor = (
  rows: readonly PackRow[],
  game: BuiltinSlug,
  tier: PackTier,
  company: Company,
): PackRow[] =>
  rows.filter(({ game_type, age_tier }) => game_type === game && age_tier === tier && isTierAllowed(tier, company));

/** What was chosen last time may not be allowed today. */
export const withinReach = (choices: Choices, company: Company): Choices =>
  isTierAllowed(choices.tier, company) ? choices : { ...choices, tier: 'family', packId: null };

/** Who plays in teams needs somebody to guess. */
export const TEAM_MIN = 2;
export const maxTeams = (game: BuiltinSlug, players: number): number =>
  game === 'codenames' ? 2 : Math.max(2, Math.min(6, Math.floor(players / TEAM_MIN)));

/** Keeps the teams as they were when someone comes or goes. */
export function fitTeams(teams: readonly (readonly string[])[], ids: readonly string[], count: number): string[][] {
  const next = Array.from({ length: count }, (_, team) => (teams[team] ?? []).filter((id) => ids.includes(id)));
  for (const id of ids) {
    if (next.some((team) => team.includes(id))) continue;
    next.reduce((smallest, team) => (team.length < smallest.length ? team : smallest)).push(id);
  }
  return next;
}

/** Why it cannot start yet, in words. Empty when it can. */
export function problemOf(
  game: BuiltinSlug,
  players: readonly Seat[],
  teams: readonly (readonly string[])[],
  cards: readonly PackCard[],
): string {
  const { minPlayers, usesTeams, minCards } = PARTY_RULES[game];
  const maxPlayers = Math.min(PARTY_RULES[game].maxPlayers, SEATS_MAX);
  if (players.length < minPlayers) return `Hacen falta al menos ${minPlayers} personas.`;
  if (players.length > maxPlayers) return `Pueden jugar ${maxPlayers} personas como mucho.`;
  if (usesTeams && teams.some((team) => team.length < TEAM_MIN)) return `Cada equipo necesita al menos ${TEAM_MIN} personas.`;
  if (!hasEnoughCards(game, cards)) return `Este pack tiene pocas palabras: hacen falta ${minCards}.`;
  if (game === 'quien_soy' && cards.length < players.length) return 'Este pack tiene menos personajes que jugadores.';
  return '';
}
