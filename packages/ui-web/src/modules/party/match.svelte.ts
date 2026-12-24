import type { BuiltinSlug } from '@gamebox/core/constants';
import { cardRoundSchema, createCardRound } from '@gamebox/core/party/card-round';
import { codenamesBoardSchema, dealCodenames } from '@gamebox/core/party/codenames';
import {
  createSecretRound,
  dealImpostor,
  dealSpy,
  secretRoundSchema,
} from '@gamebox/core/party/secret-round';
import { codenamesKeySchema, secretSchema } from '@gamebox/core/party/secrets';
import { packCardSchema, type PackCard } from '@gamebox/core/party/types';
import { dealWerewolf, werewolfSchema } from '@gamebox/core/party/werewolf';
import { createWhoAmI, dealCharacters, whoAmISchema } from '@gamebox/core/party/who-am-i';
import { pickOne, shuffle, type Random } from '@gamebox/core/random';
import type { Seat } from '@gamebox/core/table/seats';
import * as z from 'zod/mini';
import type { Board, Logic } from '../../lib/board.svelte.ts';
import { dropTool, readTool, writeToolSoon } from '../../lib/tool-store.ts';
import type { Choices } from './choices.ts';
import { teamName } from './team-colors.ts';

const cardsSchema = z.array(packCardSchema).check(z.maxLength(500));

/** A game on a single phone: what is on the table and what each person hides. */
export const matchSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('secret'),
    state: secretRoundSchema,
    secrets: z.record(z.string(), secretSchema),
    places: z.array(z.string()),
  }),
  z.object({ kind: z.literal('cards'), state: cardRoundSchema, deck: cardsSchema.check(z.minLength(1)), next: z.int().check(z.gte(0)) }),
  z.object({ kind: z.literal('who'), state: whoAmISchema, characters: z.record(z.string(), z.string()) }),
  z.object({
    kind: z.literal('codenames'),
    state: codenamesBoardSchema,
    key: codenamesKeySchema,
    people: z.object({ red: z.array(z.string()), blue: z.array(z.string()) }),
  }),
  z.object({ kind: z.literal('wolves'), state: werewolfSchema, stories: cardsSchema }),
]);
export type Match = z.infer<typeof matchSchema>;

const PLACES_MAX = 60;

/** Deals a new game. Null when the pack does not have enough, which problemOf() says before. */
export function dealMatch(
  game: BuiltinSlug,
  players: readonly Seat[],
  cards: readonly PackCard[],
  choices: Choices,
  random: Random,
): Match | null {
  const card = pickOne(cards, random);
  if (!card) return null;
  const teams = choices.teams.map((ids) => ids.flatMap((id) => players.find((player) => player.id === id) ?? []));
  switch (game) {
    case 'impostor':
    case 'espia': {
      const { secrets } = game === 'espia' ? dealSpy(players, card, random) : dealImpostor(players, card, choices, random);
      const others = shuffle(cards.filter(({ text }) => text !== card.text), random).slice(0, PLACES_MAX - 1);
      const places = game === 'espia' ? [card, ...others].map(({ text }) => text).sort((a, b) => a.localeCompare(b, 'es')) : [];
      return { kind: 'secret', state: createSecretRound(players, choices.minutes, random), secrets, places };
    }
    case 'tabu':
    case 'pictionary':
    case 'mimica': {
      const named = teams.map((team, index) => ({ name: teamName(index), players: team }));
      return { kind: 'cards', state: createCardRound(named, choices), deck: shuffle(cards, random), next: 0 };
    }
    case 'quien_soy':
      return { kind: 'who', state: createWhoAmI(players), characters: dealCharacters(players, cards, random) };
    case 'codenames': {
      const deal = dealCodenames(cards, random);
      const [red = [], blue = []] = teams.map((team) => team.map(({ name }) => name));
      return deal && { kind: 'codenames', state: deal.board, key: deal.key, people: { red, blue } };
    }
    case 'hombres_lobo':
      return { kind: 'wolves', state: dealWerewolf(players, random), stories: [...cards] };
  }
}

const keyOf = (game: BuiltinSlug) => `party:${game}`;

/** Kept on this phone, so that a call or an empty battery does not end the game. */
export class LocalMatch {
  match = $state.raw<Match | null>(null);
  readonly #game: BuiltinSlug;

  constructor(game: BuiltinSlug) {
    this.#game = game;
  }

  async restore(): Promise<void> {
    this.match = (await readTool(keyOf(this.#game), matchSchema)) ?? null;
  }

  set(match: Match | null): void {
    this.match = match;
    if (match) writeToolSoon(keyOf(this.#game), match);
    else void dropTool(keyOf(this.#game));
  }

  /** The table of the current game, for the screens that also work in a room. */
  board<S, A>(logic: Logic<S, A>, state: S): Board<S, A> {
    const replace = (next: S) => {
      if (this.match && next !== this.match.state) this.set({ ...this.match, state: next } as Match);
    };
    return {
      state,
      // Over the last state: two taps may come before the screen is painted again.
      play: (action) =>
        replace(logic.play((this.match?.state ?? state) as S, action, { now: Date.now(), by: '' })),
      replace,
    };
  }

  /** The next card of the deck. When it ends it starts again. */
  draw = async (): Promise<PackCard> => {
    const { match } = this;
    if (match?.kind !== 'cards') throw new Error('No deck on the table');
    this.set({ ...match, next: match.next + 1 });
    return match.deck[match.next % match.deck.length] as PackCard;
  };
}
