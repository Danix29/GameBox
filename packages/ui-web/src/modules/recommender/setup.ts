import {
  DEFAULT_RECOMMENDER_FILTERS,
  type RecommenderParticipant,
} from '@gamebox/core';
import * as z from 'zod/mini';
import type { Person } from '../../lib/people.ts';
import { guestSchema } from '../../lib/players.ts';
import { savedFiltersSchema } from '../../lib/shelf.ts';

export const GUESTS_MAX = 20;
export const PLAYERS_MAX = 99;

/** Everything people choose on the screen. Stays on this device until they sign out. */
export const setupSchema = z.object({
  includesMe: z.boolean(),
  personIds: z.array(z.string()),
  guests: z.array(guestSchema).check(z.maxLength(GUESTS_MAX)),
  /** Players nobody has named. */
  extraPlayers: z.int().check(z.gte(0), z.lte(PLAYERS_MAX)),
  usesMine: z.boolean(),
  usesTheirs: z.boolean(),
  /** Shelves are in by default, also those of groups joined later. */
  skippedGroupIds: z.array(z.string()),
  filters: savedFiltersSchema,
});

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

/** Selects the whole group, or leaves only me when it was already selected. */
export function toggleGroup(setup: Setup, memberIds: readonly string[], myId: string): Setup {
  const others = memberIds.filter((id) => id !== myId);
  const isSelected = setup.includesMe && others.every((id) => setup.personIds.includes(id));
  const outside = setup.personIds.filter((id) => !others.includes(id));
  return { ...setup, includesMe: true, personIds: isSelected ? outside : [...outside, ...others] };
}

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
