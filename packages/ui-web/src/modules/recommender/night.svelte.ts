import {
  buildPlaySummariesFromSessions,
  DEFAULT_RECOMMENDER_FILTERS,
  isMinor,
  type CommunityOverride,
  type ParticipantMeta,
  type RecommenderFilters,
  type RecommenderParticipant,
} from '@gamebox/core';
import { readSnapshot, writeSnapshot } from '../../lib/cache.ts';
import { toUserMessage } from '../../lib/errors.ts';
import { library } from '../../lib/library.svelte.ts';
import { loadCircle, type Circle } from '../../lib/people.ts';
import { describeMe, toggle, type Guest } from '../../lib/players.ts';
import { plays } from '../../lib/plays.svelte.ts';
import { loadMeta, loadOverrides, loadPools, mergePools, type PersonPool } from '../../lib/pools.ts';
import { preferences } from '../../lib/preferences.svelte.ts';
import { session } from '../../lib/session.svelte.ts';
import { gatherCandidates, isShownTo, rankForToday } from '../../lib/shelf.ts';
import {
  DEFAULT_SETUP,
  listParticipants,
  PLAYERS_MAX,
  setupSchema,
  toggleGroup,
  type Setup,
} from './setup.ts';

const SETUP_KEY = 'recommender';

/** Who plays today, with which games and what they feel like. Results follow every change. */
export class GameNight {
  setup = $state.raw<Setup>(DEFAULT_SETUP);
  /** Only what is on the screen counts: closing the advanced options turns them off. */
  isAdvanced = $state(preferences.uiMode === 'advanced');
  circle = $state.raw<Circle | null>(null);
  error = $state('');
  loadingPools = $state(false);
  #meta = $state.raw<ReadonlyMap<string, ParticipantMeta> | null>(null);
  #overrides = $state.raw<readonly CommunityOverride[]>([]);
  #pools = $state.raw<ReadonlyMap<string, PersonPool> | null>(null);

  readonly myId: string;

  constructor(myId: string) {
    this.myId = myId;
  }

  // People --------------------------------------------------------------------

  readonly participants = $derived.by((): RecommenderParticipant[] => {
    const me = describeMe(this.myId, session.profile);
    return listParticipants(this.setup, me, this.circle?.people ?? [], (id) => {
      const meta = this.#meta?.get(id);
      return {
        ageTier: meta?.age_tier ?? 'unknown',
        experienceLevel: meta?.experience_level ?? null,
        // An empty library may just be private, so it says nothing about missing copies.
        hasLibrary: this.setup.usesTheirs && (this.#pools?.get(id)?.items.length ?? 0) > 0,
      };
    });
  });
  readonly players = $derived(Math.max(1, this.participants.length + this.setup.extraPlayers));
  readonly minors = $derived(this.participants.filter(isMinor));
  readonly hidesMature = $derived(
    this.setup.filters.parentalFilter ?? (preferences.parentalFilter || this.minors.length > 0),
  );
  /** Chosen people whose library has never reached this device. */
  readonly withoutPool = $derived(
    this.setup.usesTheirs && !this.loadingPools
      ? (this.circle?.people ?? []).filter(
          ({ id, isGhost }) =>
            !isGhost && this.setup.personIds.includes(id) && !this.#pools?.has(id),
        )
      : [],
  );

  // Games ---------------------------------------------------------------------

  // Each part of the setup on its own: a new filter puts the games in another order, but they are
  // the same games, and neither the history nor the libraries are gone through again.
  readonly #usesMine = $derived(this.setup.usesMine);
  readonly #usesTheirs = $derived(this.setup.usesTheirs);
  readonly #personIds = $derived(this.setup.personIds);
  readonly #skippedGroupIds = $derived(this.setup.skippedGroupIds);
  readonly #includesBuiltin = $derived(this.setup.filters.includeBuiltinParty);
  readonly #everyone = $derived(this.participants.map(({ id }) => id).join(' '));

  readonly #mine = $derived(
    this.#usesMine
      ? (library.items ?? []).filter(
          (item) => item.owner_user_id === this.myId && item.deleted_at === null,
        )
      : [],
  );
  readonly hiddenPrivate = $derived(
    this.#mine.filter((item) => !isShownTo(this.players, item)).length,
  );
  readonly #plays = $derived(
    buildPlaySummariesFromSessions(plays.sessions ?? [], {
      profileIds: this.#everyone ? this.#everyone.split(' ') : [],
    }),
  );
  readonly candidates = $derived.by(() => {
    const isUsed = (groupId: string | null) =>
      groupId !== null && !this.#skippedGroupIds.includes(groupId);
    return gatherCandidates({
      mine: this.#mine,
      shelves: (library.items ?? []).filter((item) => isUsed(item.owner_group_id)),
      catalog: library.catalog,
      theirs: this.#usesTheirs ? this.#personIds.flatMap((id) => this.#pools?.get(id) ?? []) : [],
      overrides: this.#overrides.filter((row) => isUsed(row.group_id)),
      players: this.players,
      plays: this.#plays,
      includesBuiltin: this.#includesBuiltin,
    });
  });

  readonly filters = $derived.by((): RecommenderFilters => {
    const chosen = this.setup.filters;
    const { motivations, maxDurationMin, includeBuiltinParty } = chosen;
    return {
      ...(this.isAdvanced
        ? chosen
        : { ...DEFAULT_RECOMMENDER_FILTERS, motivations, maxDurationMin, includeBuiltinParty }),
      parentalFilter: this.hidesMature,
      playerCount: this.players,
    };
  });
  /** Not today. It lasts until the page closes. */
  #skipped = $state.raw<readonly string[]>([]);
  get skippedCount(): number {
    return this.#skipped.length;
  }
  readonly results = $derived(
    rankForToday(this.candidates, this.participants, this.filters).filter(({ game }) => !this.#skipped.includes(game.id)),
  );

  // Changes -------------------------------------------------------------------

  #save(setup: Setup): void {
    this.setup = setup;
    void writeSnapshot(SETUP_KEY, setup);
  }

  filter(patch: Partial<RecommenderFilters>): void {
    this.#save({ ...this.setup, filters: { ...this.setup.filters, ...patch } });
  }

  change(patch: Partial<Omit<Setup, 'filters' | 'extraPlayers'>>): void {
    const { length: minors } = this.minors;
    const { length: named } = this.participants;
    this.#save({ ...this.setup, ...patch });
    // Someone who was only counted now has a name.
    const added = Math.max(0, this.participants.length - named);
    const extraPlayers = Math.max(0, this.setup.extraPlayers - added);
    if (extraPlayers !== this.setup.extraPlayers) this.#save({ ...this.setup, extraPlayers });
    this.#onPeopleChanged(minors);
  }

  /** Turning the filter off was a choice about other people: a new minor asks again. */
  #onPeopleChanged(minorsBefore: number): void {
    if (this.minors.length > minorsBefore) this.filter({ parentalFilter: null });
    void this.loadMissingPools();
  }

  togglePerson(id: string): void {
    this.change({ personIds: toggle(this.setup.personIds, id) });
  }

  toggleGroup(memberIds: readonly string[]): void {
    this.change(toggleGroup(this.setup, memberIds, this.myId));
  }

  toggleShelf(groupId: string): void {
    this.change({ skippedGroupIds: toggle(this.setup.skippedGroupIds, groupId) });
  }

  addGuest(guest: Omit<Guest, 'id'>): void {
    this.change({ guests: [...this.setup.guests, { ...guest, id: crypto.randomUUID() }] });
  }

  removeGuest(id: string): void {
    this.change({ guests: this.setup.guests.filter((guest) => guest.id !== id) });
  }

  skip(gameId: string): void {
    this.#skipped = [...this.#skipped, gameId];
  }

  unskipAll(): void {
    this.#skipped = [];
  }

  unskip(gameId: string): void {
    this.#skipped = this.#skipped.filter((id) => id !== gameId);
  }

  /** Never fewer than the people chosen by name. */
  setPlayers(count: number): void {
    const named = this.participants.length;
    const extraPlayers = Math.max(0, Math.min(PLAYERS_MAX, count) - named);
    this.#save({ ...this.setup, extraPlayers });
  }

  resetFilters(): void {
    this.#skipped = [];
    this.#save({ ...this.setup, filters: DEFAULT_SETUP.filters });
  }

  // Data ----------------------------------------------------------------------

  /** What was chosen last time, from this device. */
  async restore(): Promise<void> {
    this.setup = (await readSnapshot(SETUP_KEY, setupSchema)) ?? DEFAULT_SETUP;
  }

  async load(): Promise<void> {
    this.error = '';
    try {
      const before = this.minors.length;
      const circle = await loadCircle(this.myId);
      const [meta, overrides] = await Promise.all([
        loadMeta(circle.people.map(({ id }) => id)),
        loadOverrides(),
      ]);
      this.#meta = meta;
      this.#overrides = overrides;
      this.circle = circle;
      this.#onPeopleChanged(before);
    } catch (error) {
      console.error(error);
      this.error = toUserMessage(error);
    }
  }

  async loadMissingPools(): Promise<void> {
    if (this.loadingPools || !this.setup.usesTheirs) return;
    const wanted = this.withoutPool.map(({ id }) => id);
    if (wanted.length === 0) return;
    this.loadingPools = true;
    let received = 0;
    try {
      const pools = await loadPools(wanted);
      received = pools.size;
      this.#pools = mergePools(this.#pools, pools);
    } catch (error) {
      console.error(error);
      this.error = toUserMessage(error);
    } finally {
      this.loadingPools = false;
    }
    // Someone else may have been chosen meanwhile. Without news there is nothing to repeat.
    if (received > 0) await this.loadMissingPools();
  }
}
