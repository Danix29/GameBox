import {
  applyFilterPatch,
  DEFAULT_RECOMMENDER_FILTERS,
  isMinor,
  matchThresholdSchema,
  vetoesPerPlayerSchema,
  type ParticipantMeta,
  type RecommenderFilters,
  type RecommenderParticipant,
  type TinderRoomView,
} from '@gamebox/core';
import * as z from 'zod/mini';
import { readSnapshot, writeSnapshot } from '../../lib/cache.ts';
import type { Person } from '../../lib/people.ts';
import { describeMe, guestSchema, toggle, type Guest } from '../../lib/players.ts';
import { preferences } from '../../lib/preferences.svelte.ts';
import { savedFiltersSchema } from '../../lib/shelf.ts';
import { session } from '../../lib/session.svelte.ts';
import { toCloseTime, type NewRoom, type RoomSettings } from './api.ts';
import { toPatch } from './filters.ts';

export const GUESTS_MAX = 10;
export const THRESHOLDS = [
  [100, 'Toda la gente'],
  [75, 'El 75 %'],
  [51, 'Más de la mitad'],
] as const;
export const VETOES = [0, 1, 2] as const;
export const DEADLINES = [1, 3, 7] as const;
const STORAGE_KEY = 'tinder-setup';

const choicesSchema = z.object({
  filters: savedFiltersSchema,
  thresholdPct: matchThresholdSchema,
  vetoes: vetoesPerPlayerSchema,
  guests: z.array(guestSchema).check(z.maxLength(GUESTS_MAX)),
  /** Only on one phone: who plays, besides guests. */
  includesMe: z.boolean(),
  personIds: z.array(z.string()),
  matchTiming: z.enum(['instant', 'round_end']),
  days: z.int().check(z.gte(1), z.lte(31)),
});
export type Choices = z.infer<typeof choicesSchema>;

export const DEFAULT_CHOICES: Choices = {
  filters: DEFAULT_RECOMMENDER_FILTERS,
  thresholdPct: 100,
  vetoes: 1,
  guests: [],
  includesMe: true,
  personIds: [],
  matchTiming: 'round_end',
  days: 3,
};

export interface Libraries {
  profileIds: readonly string[];
  groupIds: readonly string[];
}
const NO_LIBRARIES: Libraries = { profileIds: [], groupIds: [] };

/**
 * What is decided before playing, in any mode. Everything is remembered on this device except
 * the libraries: those are chosen every time, on purpose.
 */
export class TinderSetup {
  choices = $state.raw<Choices>(DEFAULT_CHOICES);
  libraries = $state.raw<Libraries>(NO_LIBRARIES);
  /** Age tiers of the people I may see, to know whether a minor plays on this phone. */
  meta = $state.raw<ReadonlyMap<string, ParticipantMeta> | null>(null);
  /** Only its members can enter the room. */
  groupId = $state<string | null>(null);
  people = $state.raw<readonly Person[]>([]);

  readonly myId: string;
  /** One phone for everyone. In a room, people join on their own. */
  readonly isLocal: boolean;

  constructor(myId: string, isLocal: boolean) {
    this.myId = myId;
    this.isLocal = isLocal;
  }

  /** The games of the app are enough: they need no library. */
  readonly hasGames = $derived(
    this.libraries.profileIds.length + this.libraries.groupIds.length > 0 ||
      this.choices.filters.includeBuiltinParty,
  );
  /** The people known before anyone joins, in the order the phone goes around. */
  listPlayers(people: readonly Person[]): RecommenderParticipant[] {
    const { includesMe, personIds, guests } = this.choices;
    const { profileIds } = this.libraries;
    const chosen = this.isLocal ? people.filter(({ id }) => personIds.includes(id)) : [];
    return [
      ...(includesMe || !this.isLocal
        ? [{ ...describeMe(this.myId, session.profile), hasLibrary: profileIds.includes(this.myId) }]
        : []),
      ...chosen.map(({ id, name }) => ({
        id,
        name,
        age: null,
        ageTier: this.meta?.get(id)?.age_tier ?? ('unknown' as const),
        experienceLevel: this.meta?.get(id)?.experience_level ?? null,
        hasLibrary: profileIds.includes(id),
      })),
      ...guests.map((guest) => ({ ...guest, age: null, hasLibrary: false })),
    ];
  }
  readonly minors = $derived(this.listPlayers(this.people).filter(isMinor));
  readonly hidesMature = $derived(
    this.choices.filters.parentalFilter ?? (preferences.parentalFilter || this.minors.length > 0),
  );

  async restore(): Promise<void> {
    this.choices = (await readSnapshot(STORAGE_KEY, choicesSchema)) ?? DEFAULT_CHOICES;
  }

  /** Starts from a room that has not begun yet. */
  edit({ room, libraries, participants }: TinderRoomView): void {
    this.choices = {
      ...DEFAULT_CHOICES,
      filters: applyFilterPatch(DEFAULT_RECOMMENDER_FILTERS, room.active_filters),
      thresholdPct: room.match_threshold_pct,
      vetoes: room.vetoes_per_player,
      guests: participants
        .filter(({ profile_id }) => profile_id === null)
        .map(({ id, name, age_tier, experience_level }) => ({
          id,
          name,
          ageTier: age_tier,
          experienceLevel: experience_level,
        })),
    };
    this.libraries = {
      profileIds: libraries?.profile_ids ?? [],
      groupIds: libraries?.group_ids ?? [],
    };
  }

  change(patch: Partial<Choices>): void {
    this.choices = { ...this.choices, ...patch };
  }

  filter(patch: Partial<RecommenderFilters>): void {
    this.change({ filters: { ...this.choices.filters, ...patch } });
  }

  toggleProfile(id: string): void {
    this.libraries = { ...this.libraries, profileIds: toggle(this.libraries.profileIds, id) };
  }

  toggleShelf(id: string): void {
    this.libraries = { ...this.libraries, groupIds: toggle(this.libraries.groupIds, id) };
  }

  addGuest(guest: Omit<Guest, 'id'>): void {
    this.#changePeople({
      guests: [...this.choices.guests, { ...guest, id: crypto.randomUUID() }],
    });
  }

  togglePerson(id: string): void {
    this.#changePeople({ personIds: toggle(this.choices.personIds, id) });
  }

  /** Turning the parental filter off was a choice about other people: a new minor asks again. */
  #changePeople(patch: Partial<Choices>): void {
    const before = this.minors.length;
    this.change(patch);
    if (this.minors.length > before) this.filter({ parentalFilter: null });
  }

  removeGuest(id: string): void {
    this.change({ guests: this.choices.guests.filter((guest) => guest.id !== id) });
  }

  /** Letting minors see everything is decided every time, never remembered. */
  save(): void {
    const filters = { ...this.choices.filters, parentalFilter: null };
    void writeSnapshot(STORAGE_KEY, { ...this.choices, filters });
  }

  toSettings(): RoomSettings {
    const { filters, thresholdPct, vetoes, guests } = this.choices;
    return {
      libraryProfileIds: [...this.libraries.profileIds],
      libraryGroupIds: [...this.libraries.groupIds],
      // Left out when nobody chose, so the room follows whoever joins.
      filters: toPatch({
        ...filters,
        parentalFilter: filters.parentalFilter ?? (preferences.parentalFilter || null),
      }),
      thresholdPct,
      vetoes,
      guests: guests.map(({ name, ageTier, experienceLevel }) => ({
        name,
        age_tier: ageTier,
        experience_level: experienceLevel,
      })),
    };
  }

  toRoom(mode: 'live' | 'async', now = Date.now()): NewRoom {
    return {
      ...this.toSettings(),
      mode,
      groupId: this.groupId,
      closesAt: mode === 'async' ? toCloseTime(this.choices.days, now) : null,
    };
  }
}
