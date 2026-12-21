import {
  AGE_TIERS,
  ageTierFromBirthYear,
  DEFAULT_RECOMMENDER_FILTERS,
  experienceLevelSchema,
  recommenderFiltersSchema,
  type Profile,
  type RecommenderParticipant,
} from '@gamebox/core';
import { z } from 'zod';
import type { Person } from '../../lib/people.ts';

export const GUESTS_MAX = 20;
export const PLAYERS_MAX = 99;

const guestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(40),
  ageTier: z.enum(AGE_TIERS),
  experienceLevel: experienceLevelSchema.nullable(),
});

/** Everything people choose on the screen. Stays on this device until they sign out. */
export const setupSchema = z.object({
  includesMe: z.boolean(),
  personIds: z.array(z.string()),
  guests: z.array(guestSchema).max(GUESTS_MAX),
  /** Players nobody has named. */
  extraPlayers: z.number().int().min(0).max(PLAYERS_MAX),
  usesMine: z.boolean(),
  usesTheirs: z.boolean(),
  /** Shelves are in by default, also those of groups joined later. */
  skippedGroupIds: z.array(z.string()),
  filters: recommenderFiltersSchema,
});

export type Guest = z.infer<typeof guestSchema>;
export type Setup = z.infer<typeof setupSchema>;

export const DEFAULT_SETUP: Setup = {
  includesMe: true,
  personIds: [],
  guests: [],
  extraPlayers: 0,
  usesMine: true,
  usesTheirs: true,
  skippedGroupIds: [],
  filters: DEFAULT_RECOMMENDER_FILTERS,
};

export const toggle = <T>(list: readonly T[], value: T): T[] =>
  list.includes(value) ? list.filter((other) => other !== value) : [...list, value];

/** Selects the whole group, or leaves only me when it was already selected. */
export function toggleGroup(setup: Setup, memberIds: readonly string[], myId: string): Setup {
  const others = memberIds.filter((id) => id !== myId);
  const isSelected = setup.includesMe && others.every((id) => setup.personIds.includes(id));
  const outside = setup.personIds.filter((id) => !others.includes(id));
  return { ...setup, includesMe: true, personIds: isSelected ? outside : [...outside, ...others] };
}

/** My own age stays on the device: only its tier takes part, as with everyone else. */
export const describeMe = (id: string, profile: Profile | null, now = new Date()) => ({
  id,
  name: profile?.display_name ?? 'Yo',
  ageTier: ageTierFromBirthYear(profile?.birth_year ?? null, now),
  age: null,
  experienceLevel: profile?.experience_level ?? null,
});

type Known = Pick<RecommenderParticipant, 'ageTier' | 'experienceLevel' | 'hasLibrary'>;

/** The people at the table, in the order they appear on the screen. */
export function listParticipants(
  setup: Setup,
  me: Omit<RecommenderParticipant, 'hasLibrary'>,
  people: readonly Person[],
  describe: (id: string) => Known,
): RecommenderParticipant[] {
  const chosen = people.filter(({ id }) => setup.personIds.includes(id));
  return [
    ...(setup.includesMe ? [{ ...me, hasLibrary: setup.usesMine }] : []),
    ...chosen.map(({ id, name }) => ({ id, name, age: null, ...describe(id) })),
    ...setup.guests.map((guest) => ({ ...guest, age: null, hasLibrary: false })),
  ];
}
