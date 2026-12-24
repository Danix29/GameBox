import {
  listRoomPlayers,
  rankTopCandidates,
  resolveRoomFilters,
  votesNeeded,
  type Game,
  type RelaxedFilters,
  type TinderFilterPatch,
  type TinderPool,
  type TinderProgress,
  type TinderRoomView,
  type TinderVoteKind,
} from '@gamebox/core';
import { errorCode, isNetworkError, toUserMessage } from '../../lib/errors.ts';
import * as api from './api.ts';
import { listenToRoom } from './channel.ts';
import {
  describeDeck,
  gatherRoomCandidates,
  indexGames,
  listDeckIds,
  listRemaining,
  listVetoedIds,
  relaxForToday,
  tallyProgress,
  toRankedCards,
  type Card,
} from './deck.ts';
import { describePatch, diffFilters } from './filters.ts';

interface PendingVote {
  gameId: string;
  vote: TinderVoteKind;
}

/** Votes come in bursts: this is the least time between two readings. */
const PROGRESS_DELAY_MS = 200;
/** While the live channel is down. */
const POLL_MS = 10_000;

/** Refusals that leave no sense to the rest of the votes. */
const ROOM_CHANGES = ['deck_outdated', 'voting_closed', 'room_not_found'];

/** A room as this person sees it. The server decides; this only shows it and sends the votes. */
export class OnlineRoom {
  view = $state.raw<TinderRoomView | null>(null);
  progress = $state.raw<TinderProgress | null>(null);
  present = $state.raw<readonly string[]>([]);
  isConnected = $state(false);
  error = $state('');
  /** The room no longer exists, or I am not in it. */
  isGone = $state(false);
  notice = $state('');
  /** Apart from the room: with every vote the whole deck would be worked out again. */
  #vetoesLeft = $state(0);
  #pool = $state.raw<TinderPool | null>(null);
  /** Votes on their way, which already count on this screen. */
  #sending = $state.raw<readonly PendingVote[]>([]);
  /** Votes the server has taken for this deck. A reading that began earlier may not have them. */
  #cast = $state.raw<readonly string[]>([]);
  /** The last card voted, back on top to vote it again. */
  #reopenedId = $state<string | null>(null);
  #lastVotedId = $state<string | null>(null);

  #poolVersion: number | null = null;
  #refreshing: Promise<void> | null = null;
  #isStale = false;
  #isSending = false;
  #hasNewVotes = false;
  #progressTimer: ReturnType<typeof setTimeout> | undefined;
  #poll: ReturnType<typeof setInterval> | undefined;
  #isOpen = false;
  #stopListening: (() => void) | undefined;

  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }

  // What the screen shows ------------------------------------------------------

  readonly status = $derived(this.view?.room.status ?? 'configuring');
  readonly filters = $derived(this.view ? resolveRoomFilters(this.view) : null);
  readonly players = $derived(
    this.view && this.#pool ? listRoomPlayers(this.view, this.#pool) : [],
  );
  readonly candidates = $derived(this.#pool ? gatherRoomCandidates(this.#pool) : []);
  readonly #games = $derived(indexGames(this.candidates));
  readonly deck = $derived.by((): Card[] => {
    if (!this.view || !this.filters) return [];
    return describeDeck(
      this.view.room.deck_game_ids,
      this.candidates,
      this.players,
      this.filters,
    );
  });
  readonly #vetoedIds = $derived(this.progress ? listVetoedIds(this.progress) : []);
  readonly remaining = $derived(
    listRemaining(
      this.deck,
      [
        ...(this.view?.my_votes ?? []).map(({ game_id }) => game_id),
        ...this.#cast,
        ...this.#sending.map(({ gameId }) => gameId),
      ],
      this.#vetoedIds,
      this.#reopenedId,
    ),
  );
  readonly isPreparing = $derived(
    this.status === 'swiping' && (!this.view?.room.deck_ready || !this.#pool),
  );
  readonly voters = $derived(
    this.view?.participants.filter(({ profile_id }) => profile_id !== null).length ?? 0,
  );
  readonly votesNeeded = $derived(
    votesNeeded(this.voters, this.view?.room.match_threshold_pct ?? 100),
  );
  readonly vetoesLeft = $derived.by(() => {
    const pending = this.#sending.filter(({ vote }) => vote === 'veto').length;
    return Math.max(0, this.#vetoesLeft - pending);
  });
  readonly canReopen = $derived(
    this.#lastVotedId !== null &&
      this.#reopenedId === null &&
      !this.#vetoedIds.includes(this.#lastVotedId) &&
      this.#sending.length === 0,
  );
  readonly pendingVotes = $derived(this.#sending.length);
  readonly hostName = $derived(
    this.view?.participants.find(({ is_host }) => is_host)?.name ?? '',
  );
  /** The game chosen, and whether the votes chose it or the tiebreak did. */
  readonly result = $derived.by((): { game: Game; wanted: number; isMatch: boolean } | null => {
    const game = this.view?.matched_game;
    if (this.status !== 'finished' || !game) return null;
    const votes = this.progress?.games.find(({ game_id }) => game_id === game.id);
    const wanted = (votes?.yes_count ?? 0) + (votes?.superlike_count ?? 0);
    return { game, wanted, isMatch: wanted >= this.votesNeeded };
  });

  /** «3/4 han votado» for one card. */
  votedCount(gameId: string): number {
    return this.progress?.games.find(({ game_id }) => game_id === gameId)?.voted_count ?? 0;
  }

  rank(limit: number) {
    if (!this.view || !this.progress) return [];
    const ranked = rankTopCandidates(
      this.view.room.deck_game_ids,
      tallyProgress(this.progress),
      limit,
    );
    return toRankedCards(ranked, this.#games);
  }

  computeRelaxed(): RelaxedFilters | null {
    if (!this.filters) return null;
    return relaxForToday(this.filters, this.candidates, this.players, this.#vetoedIds);
  }

  // Staying up to date ---------------------------------------------------------

  /** Listens until the returned function is called. */
  open(): () => void {
    this.#isOpen = true;
    void this.refresh();
    const resync = () => this.resync();
    const onvisible = () => {
      if (document.visibilityState === 'visible') this.resync();
    };
    window.addEventListener('online', resync);
    document.addEventListener('visibilitychange', onvisible);
    this.#pollWhileDown();

    return () => {
      this.#isOpen = false;
      this.#stopListening?.();
      this.#stopListening = undefined;
      window.removeEventListener('online', resync);
      document.removeEventListener('visibilitychange', onvisible);
      clearInterval(this.#poll);
      clearTimeout(this.#progressTimer);
      this.#progressTimer = undefined;
    };
  }

  /** With the channel open there is nothing to ask for, so nothing wakes up. */
  #pollWhileDown(): void {
    clearInterval(this.#poll);
    if (this.isConnected || !this.#isOpen) return;
    this.#poll = setInterval(() => {
      if (document.visibilityState === 'visible') this.resync();
    }, POLL_MS);
  }

  /** Needs my seat, so it waits for the first reading that works. */
  #listen(participantId: string): void {
    if (!this.#isOpen || this.#stopListening) return;
    this.#stopListening = listenToRoom(this.id, participantId, {
      onroom: () => void this.refresh(),
      onprogress: () => this.#scheduleProgress(),
      onpresence: (ids) => (this.present = ids),
      onconnection: (isConnected) => {
        this.isConnected = isConnected;
        this.#pollWhileDown();
        // Anything may have happened while it was down.
        if (isConnected) this.resync();
      },
    });
  }

  resync(): void {
    void this.refresh().then(() => this.#sendVotes());
  }

  /** One reading at a time. A call during another one asks for one more at the end. */
  refresh(): Promise<void> {
    this.#isStale = true;
    this.#refreshing ??= this.#refreshWhileStale().finally(() => (this.#refreshing = null));
    return this.#refreshing;
  }

  async #refreshWhileStale(): Promise<void> {
    while (this.#isStale) {
      this.#isStale = false;
      try {
        await this.#read();
        this.error = '';
      } catch (error) {
        this.#fail(error);
      }
    }
  }

  async #read(): Promise<void> {
    const [view, progress] = await Promise.all([api.getRoom(this.id), api.getProgress(this.id)]);
    if (!this.#isOpen) return;
    const version = view.room.deck_version;
    if (view.room.status !== 'configuring' && version !== this.#poolVersion) {
      const pool = await api.getPool(this.id);
      if (!this.#isOpen) return;
      this.#pool = pool;
      this.#poolVersion = version;
    }
    this.#announceFilters(view);
    if (view.room.deck_version !== this.view?.room.deck_version) this.#cast = [];
    // The same room again leaves the deck, its scores and the screen as they are.
    if (JSON.stringify(view) !== JSON.stringify(this.view)) this.view = view;
    this.#vetoesLeft = view.vetoes_left;
    this.progress = progress;
    this.#listen(view.my_participant_id);
    if (view.room.status === 'swiping' && !view.room.deck_ready) await this.#publishDeck();
  }

  /** Whoever gets here first builds the deck for everyone. */
  async #publishDeck(): Promise<void> {
    if (!this.view || !this.filters) return;
    const deckIds = listDeckIds(this.candidates, this.players, this.filters);
    try {
      await api.publishDeck(this.id, this.view.room.deck_version, deckIds);
    } catch (error) {
      // The filters changed again, or the room ended: the next reading tells.
      if (!['deck_outdated', 'voting_closed'].includes(errorCode(error))) throw error;
    }
    this.#isStale = true;
  }

  #announceFilters(next: TinderRoomView): void {
    if (!this.view || !this.filters || this.view.room.status === 'configuring') return;
    const changes = describePatch(diffFilters(this.filters, resolveRoomFilters(next)));
    if (changes.length > 0) this.notice = `Filtros nuevos: ${changes.join(', ')}.`;
  }

  /** The first vote shows at once; those right behind it wait for a single reading. */
  #scheduleProgress(): void {
    this.#hasNewVotes = true;
    if (this.#progressTimer === undefined) this.#readNewVotes();
  }

  #readNewVotes(): void {
    this.#progressTimer = undefined;
    if (!this.#hasNewVotes) return;
    this.#hasNewVotes = false;
    this.#progressTimer = setTimeout(() => this.#readNewVotes(), PROGRESS_DELAY_MS);
    void this.#readProgress();
  }

  async #readProgress(): Promise<void> {
    try {
      const progress = await api.getProgress(this.id);
      if (!this.#isOpen) return;
      const isSameDeck = progress.deck_version === this.view?.room.deck_version;
      if (!isSameDeck || progress.status !== this.view?.room.status) await this.refresh();
      else this.progress = progress;
    } catch (error) {
      this.#fail(error);
    }
  }

  #fail(error: unknown): void {
    console.warn(error);
    if (errorCode(error) === 'room_not_found') this.isGone = true;
    this.error = toUserMessage(error);
  }

  // Voting -------------------------------------------------------------------

  /** The card leaves at once. Without connection the vote waits here until it is back. */
  vote(gameId: string, vote: TinderVoteKind): void {
    if (vote === 'veto' && this.vetoesLeft === 0) return;
    this.notice = '';
    this.#reopenedId = null;
    this.#lastVotedId = vote === 'veto' ? null : gameId;
    this.#sending = [...this.#sending.filter((other) => other.gameId !== gameId), { gameId, vote }];
    void this.#sendVotes();
  }

  /** Until the voting ends, anyone may change their last vote. A veto stays. */
  reopen(): void {
    if (this.canReopen) this.#reopenedId = this.#lastVotedId;
  }

  async #sendVotes(): Promise<void> {
    if (this.#isSending) return;
    this.#isSending = true;
    try {
      for (let next = this.#nextVote(); next; next = this.#nextVote()) await this.#send(next);
      this.error = '';
    } catch (error) {
      // They stay in the queue until there is connection again.
      this.error = toUserMessage(error);
    } finally {
      this.#isSending = false;
    }
  }

  /** Throws only without connection. A refused vote is explained and forgotten. */
  async #send(pending: PendingVote): Promise<void> {
    const { gameId, vote } = pending;
    try {
      const { status, vetoes_left } = await api.castVote(this.id, gameId, vote);
      this.#vetoesLeft = vetoes_left;
      this.#cast = [...this.#cast, gameId];
      this.#drop(pending);
      if (status !== 'swiping') await this.refresh();
    } catch (error) {
      if (isNetworkError(error)) throw error;
      await this.#undoRefused(pending, error);
    }
  }

  #nextVote = () => this.#sending[0];

  #drop(vote: PendingVote): void {
    this.#sending = this.#sending.filter((other) => other !== vote);
  }

  /** The server said no: its version of the room is the good one. */
  async #undoRefused(pending: PendingVote, error: unknown): Promise<void> {
    console.warn(error);
    const isRoomChange = ROOM_CHANGES.includes(errorCode(error));
    if (isRoomChange) this.#sending = [];
    else this.#drop(pending);
    this.#lastVotedId = null;
    await this.refresh();
    this.notice = toUserMessage(error);
  }

  // Everything else -----------------------------------------------------------

  start = () => this.#act(() => api.startRoom(this.id));
  closeVoting = () => this.#act(() => api.closeVoting(this.id));
  voteProposal = (id: string, approve: boolean) => this.#act(() => api.voteProposal(id, approve));
  propose = (patch: TinderFilterPatch) =>
    this.#act(() =>
      api.proposeFilters(this.id, patch, describePatch(patch).join(', ').slice(0, 200)),
    );
  relax = (patch: TinderFilterPatch) => this.#act(() => api.relaxFilters(this.id, patch));
  choose = (gameId: string) => this.#act(() => api.chooseWinner(this.id, gameId));
  remove = (participantId: string) => this.#act(() => api.removeParticipant(participantId));
  leave = () => api.removeParticipant(this.view?.my_participant_id ?? '');

  /** Does not wait for the live channel to see its own changes. Errors reach the button. */
  async #act(task: () => Promise<unknown>): Promise<void> {
    try {
      await task();
    } finally {
      await this.refresh();
    }
  }
}
