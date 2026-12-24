import {
  buildPlaySummariesFromSessions,
  createPassAndPlay,
  passAndPlayStateSchema,
  playPassAndPlay,
  recommenderParticipantSchema,
  type CommunityOverride,
  type PassAndPlayState,
  type RecommenderCandidate,
} from '@gamebox/core';
import * as z from 'zod/mini';
import { readSnapshot, writeSnapshot } from '../../lib/cache.ts';
import { indexCatalog } from '../../lib/catalog-index.ts';
import { db } from '../../lib/db.ts';
import { readSessions } from '../../lib/plays-db.ts';
import { loadOverrides, loadPools } from '../../lib/pools.ts';
import { gatherCandidates, savedFiltersSchema } from '../../lib/shelf.ts';
import { listDeckIds } from './deck.ts';
import type { TinderSetup } from './setup.svelte.ts';

const STORAGE_KEY = 'pass-and-play';
export const ROUND_SIZE = 10;

/** One game at a time per device. The cards come back from the libraries, not from here. */
const savedGameSchema = z.object({
  libraries: z.object({ profileIds: z.array(z.string()), groupIds: z.array(z.string()) }),
  participants: z.array(recommenderParticipantSchema).check(z.minLength(1)),
  /** Those who are only a name. */
  guestIds: z._default(z.array(z.string()), []),
  filters: savedFiltersSchema,
  state: passAndPlayStateSchema,
});
export type SavedGame = z.infer<typeof savedGameSchema>;

export const readSavedGame = () => readSnapshot(STORAGE_KEY, savedGameSchema);

/** Everything on this device about the chosen libraries. */
export interface LocalTable {
  candidates: RecommenderCandidate[];
  /** Chosen people whose library has never reached this device. */
  missingIds: string[];
}

export async function gatherTable(
  libraries: SavedGame['libraries'],
  /** Everyone at the table, guests too. */
  playerIds: readonly string[],
  myId: string,
  includesBuiltin = false,
): Promise<LocalTable> {
  const others = libraries.profileIds.filter((id) => id !== myId);
  const [items, games, crossplay, pools, overrides, sessions] = await Promise.all([
    db.user_library_items.toArray(),
    db.games.toArray(),
    db.game_crossplay_matrix.toArray(),
    loadPools(others),
    // Without them the games keep their usual time and difficulty.
    loadOverrides().catch((): CommunityOverride[] => []),
    readSessions(db),
  ]);
  return {
    candidates: gatherCandidates({
      mine: libraries.profileIds.includes(myId)
        ? items.filter((item) => item.owner_user_id === myId)
        : [],
      shelves: items.filter(({ owner_group_id: id }) => id !== null && libraries.groupIds.includes(id)),
      catalog: indexCatalog({ games, crossplay }),
      theirs: others.map((id) => pools.get(id)).filter((pool) => pool !== undefined),
      overrides: overrides.filter(({ group_id }) => libraries.groupIds.includes(group_id)),
      players: playerIds.length,
      plays: buildPlaySummariesFromSessions(sessions, { profileIds: playerIds }),
      includesBuiltin,
    }),
    missingIds: others.filter((id) => !pools.has(id)),
  };
}

/** Removes the games that are no longer in the libraries, wherever the game had got to. */
export function withoutMissingGames(state: PassAndPlayState, known: Pick<ReadonlyMap<string, unknown>, 'has'>) {
  const deckIds = state.deckIds.filter((id) => known.has(id));
  if (deckIds.length === state.deckIds.length) return state;
  if (state.phase === 'finished') return state;
  // Back to the first round: those already voted are skipped.
  const reopened: PassAndPlayState = { ...state, deckIds, round: 0, phase: 'tiebreak' };
  return state.phase === 'tiebreak'
    ? reopened
    : playPassAndPlay(reopened, { type: 'relax', deckIds: [] });
}

export const saveGame = (saved: SavedGame) => writeSnapshot(STORAGE_KEY, saved);

/** Decides the deck and leaves the game saved, ready to open. */
export async function startLocalGame(setup: TinderSetup): Promise<void> {
  const participants = setup.listPlayers(setup.people);
  const libraries = {
    profileIds: [...setup.libraries.profileIds],
    groupIds: [...setup.libraries.groupIds],
  };
  const playerIds = participants.map(({ id }) => id);
  const { candidates } = await gatherTable(
    libraries,
    playerIds,
    setup.myId,
    setup.choices.filters.includeBuiltinParty,
  );
  const filters = { ...setup.choices.filters, parentalFilter: setup.hidesMature };
  const deckIds = listDeckIds(candidates, participants, filters);
  const state = createPassAndPlay(
    participants.map(({ id, name }) => ({ id, name })),
    deckIds,
    {
      thresholdPct: setup.choices.thresholdPct,
      vetoesPerPlayer: setup.choices.vetoes,
      matchTiming: setup.choices.matchTiming,
      roundSize: ROUND_SIZE,
    },
  );
  const guestIds = setup.choices.guests.map(({ id }) => id);
  await saveGame({ libraries, participants, guestIds, filters, state });
}
