import { createExternalGame, type BggSearchResult, type ExternalGame } from '@gamebox/core';
import { withBggDetails } from '../../lib/importer.ts';
import { getBggGames, searchBgg } from '../../lib/proxy.ts';

export type BoardResult = BggSearchResult['results'][number];

/** What tells apart several boxes with the same name. BGG writes year zero when it does not know. */
export function describeEdition({ year, isExpansion }: Pick<BoardResult, 'year' | 'isExpansion'>): string {
  const when = year ? `de ${Math.abs(year)}${year < 0 ? ' a. C.' : ''}` : '';
  const text = [isExpansion ? 'expansión' : '', when].filter(Boolean).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Board games by name. BGG answers once every five seconds, so the names do not wait for the covers. */
export class BoardSearch {
  /** Null: nothing has been searched yet. */
  results = $state.raw<readonly BoardResult[] | null>(null);
  #details = $state.raw<Readonly<Partial<Record<string, ExternalGame>>>>({});

  #reading: Promise<void> = Promise.resolve();
  #turn = 0;

  /** What BGG knows of a result, once it has said it. */
  detailsOf(bggId: string): ExternalGame | undefined {
    return this.#details[bggId];
  }

  async find(text: string): Promise<void> {
    const turn = ++this.#turn;
    this.results = null;
    this.#details = {};
    const found = await searchBgg(text.trim());
    // Another search began meanwhile.
    if (turn !== this.#turn) return;
    this.results = found;
    if (found.length > 0) this.#reading = this.#readDetails(found.map(({ bggId }) => bggId), turn);
  }

  async #readDetails(ids: readonly string[], turn: number): Promise<void> {
    try {
      const games = await getBggGames(ids);
      if (turn === this.#turn) this.#details = Object.fromEntries(games.map((game) => [game.external_ids.bgg_id, game]));
    } catch (error) {
      // The names are enough to choose one.
      console.warn('BGG covers unavailable', error);
    }
  }

  /** The chosen one, ready to import. */
  async read({ bggId, title, isExpansion }: BoardResult): ReturnType<typeof withBggDetails> {
    await this.#reading;
    const entry = { platform_id: 'physical_board', status: 'owned_physical', personal_rating: null } as const;
    const game = this.detailsOf(bggId);
    if (game) return { provider: 'bgg', entries: [{ ...entry, game }], isIncomplete: false };
    const summary = createExternalGame({
      kind: 'board', title, external_ids: { bgg_id: bggId }, standalone_playable: !isExpansion,
    });
    return withBggDetails({ provider: 'bgg', entries: [{ ...entry, game: summary }] }, () => undefined);
  }
}
