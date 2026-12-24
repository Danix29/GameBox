import {
  AGE_TIERS,
  ageTierFromBirthYear,
  experienceLevelSchema,
  type Profile,
  type RecommenderParticipant,
} from '@gamebox/core';
import * as z from 'zod/mini';

export const guestSchema = z.object({
  id: z.string().check(z.minLength(1)),
  name: z.string().check(z.minLength(1), z.maxLength(40)),
  ageTier: z.enum(AGE_TIERS),
  experienceLevel: z.nullable(experienceLevelSchema),
});
export type Guest = z.infer<typeof guestSchema>;

export const toggle = <T>(list: readonly T[], value: T): T[] =>
  list.includes(value) ? list.filter((other) => other !== value) : [...list, value];

/** My own age stays on the device: only its tier takes part, as with everyone else. */
export const describeMe = (
  id: string,
  profile: Profile | null,
  now = new Date(),
): Omit<RecommenderParticipant, 'hasLibrary'> => ({
  id,
  name: profile?.display_name ?? 'Yo',
  ageTier: ageTierFromBirthYear(profile?.birth_year ?? null, now),
  age: null,
  experienceLevel: profile?.experience_level ?? null,
});

/** Known to be under 18. Without a birth year there is only the parental filter. */
export const isUnderAge = (profile: Profile | null, now = new Date()): boolean =>
  !['adult_18_plus', 'unknown'].includes(ageTierFromBirthYear(profile?.birth_year ?? null, now));
