import {
  currentPlayer,
  isPassAndPlayMatch,
  playPassAndPlay,
  rankPassAndPlay,
  remainingCards,
  vetoesLeft,
  type PassAndPlayAction,
  type RecommenderCandidate,
  type RelaxedFilters,
} from '@gamebox/core';
import {
  describeDeck,
  indexCards,
  indexGames,
  relaxForToday,
  toRankedCards,
  type Card,
  type RankedCard,
} from './deck.ts';
import { saveGame, withoutMissingGames, type SavedGame } from './local-game.ts';

/** A game on one phone. It never needs the network once the libraries are on the device. */
export class LocalGame {
  #saved = $state.raw<SavedGame>() as SavedGame;
  #candidates = $state.raw<readonly RecommenderCandidate[]>([]);
  readonly #games = $derived(indexGames(this.#candidates));

  constructor(saved: SavedGame, candidates: readonly RecommenderCandidate[]) {
    this.#candidates = candidates;
    const state = withoutMissingGames(saved.state, indexGames(candidates));
    this.#saved = { ...saved, state };
  }

  readonly state = $derived(this.#saved.state);
  readonly player = $derived(currentPlayer(this.state));
  readonly vetoesLeft = $derived(vetoesLeft(this.state));
  readonly #cards = $derived(
    indexCards(
      describeDeck(
        this.state.deckIds,
        this.#candidates,
        this.#saved.participants,
        this.#saved.filters,
      ),
    ),
  );
  readonly remaining = $derived(
    remainingCards(this.state).flatMap((id): Card[] => {
      const card = this.#cards.get(id);
      return card ? [card] : [];
    }),
  );
  readonly winner = $derived(this.#games.get(this.state.winnerId ?? '') ?? null);
  /** Whether the votes chose the winner, and not the tiebreak. */
  readonly isMatch = $derived(
    this.state.winnerId !== null && isPassAndPlayMatch(this.state, this.state.winnerId),
  );
  readonly rounds = $derived(
    Math.max(1, Math.ceil(this.state.deckIds.length / this.state.settings.roundSize)),
  );

  /** Everyone at the table, to write the match down. */
  get players() {
    const { guestIds } = this.#saved;
    return this.state.players.map(({ id, name }) => ({ id, name, isGuest: guestIds.includes(id) }));
  }

  play(action: PassAndPlayAction): void {
    this.#save({ ...this.#saved, state: playPassAndPlay(this.state, action) });
  }

  rank(limit: number): RankedCard[] {
    return toRankedCards(rankPassAndPlay(this.state, limit), this.#games);
  }

  computeRelaxed(): RelaxedFilters | null {
    const { filters, participants } = this.#saved;
    // Those already in the deck are not new, voted or not.
    return relaxForToday(filters, this.#candidates, participants, this.state.deckIds);
  }

  relax({ filters, added }: RelaxedFilters): void {
    const state = playPassAndPlay(this.state, {
      type: 'relax',
      deckIds: added.map(({ game }) => game.id),
    });
    this.#save({ ...this.#saved, filters, state });
  }

  #save(saved: SavedGame): void {
    this.#saved = saved;
    void saveGame(saved);
  }
}
