import * as z from 'zod/mini';
import { shuffle, type Random } from '../random.ts';
import { CODENAMES_COLORS, CODENAMES_TEAMS, type CodenamesColor, type CodenamesTeam } from './secrets.ts';
import type { PackCard } from './types.ts';

export const BOARD_SIZE = 25;
/** Whoever starts has one word more to find. */
export const FIRST_TEAM_WORDS = 9;
export const SECOND_TEAM_WORDS = 8;
const teamSchema = z.enum(CODENAMES_TEAMS);

/** What is on the table. The key is a secret and never travels with it. */
export const codenamesBoardSchema = z.object({
  words: z.array(z.string().check(z.minLength(1), z.maxLength(60))).check(z.length(BOARD_SIZE)),
  revealed: z.array(z.nullable(z.enum(CODENAMES_COLORS))).check(z.length(BOARD_SIZE)),
  starts: teamSchema,
  turn: teamSchema,
  clue: z.nullable(z.object({ text: z.string().check(z.trim(), z.minLength(1), z.maxLength(40)), count: z.int().check(z.gte(0), z.lte(9)) })),
  /** One more than the clue says. */
  guessesLeft: z.int().check(z.gte(0), z.lte(BOARD_SIZE)),
  winner: z.nullable(teamSchema),
  /** The game ended because of the assassin. */
  hitAssassin: z.boolean(),
});
export type CodenamesBoard = z.infer<typeof codenamesBoardSchema>;
export type CodenamesAction =
  | { type: 'clue'; text: string; count: number }
  | { type: 'reveal'; index: number; color: CodenamesColor }
  | { type: 'pass' };

export const otherTeam = (team: CodenamesTeam): CodenamesTeam => (team === 'red' ? 'blue' : 'red');

export const createBoard = (words: readonly string[], starts: CodenamesTeam): CodenamesBoard => ({
  words: [...words],
  revealed: words.map(() => null),
  starts,
  turn: starts,
  clue: null,
  guessesLeft: 0,
  winner: null,
  hitAssassin: false,
});

/** Null when the pack has fewer than 25 different words. */
export function dealCodenames(
  cards: readonly PackCard[],
  random: Random,
): { board: CodenamesBoard; key: CodenamesColor[] } | null {
  const words = shuffle([...new Set(cards.map(({ text }) => text))], random).slice(0, BOARD_SIZE);
  if (words.length < BOARD_SIZE) return null;
  const starts = random() < 0.5 ? 'red' : 'blue';
  const key = shuffle(
    [
      ...Array<CodenamesColor>(FIRST_TEAM_WORDS).fill(starts),
      ...Array<CodenamesColor>(SECOND_TEAM_WORDS).fill(otherTeam(starts)),
      ...Array<CodenamesColor>(BOARD_SIZE - FIRST_TEAM_WORDS - SECOND_TEAM_WORDS - 1).fill('neutral'),
      'assassin' as const,
    ],
    random,
  );
  return { board: createBoard(words, starts), key };
}

export const wordsLeft = ({ revealed, starts }: CodenamesBoard, team: CodenamesTeam): number =>
  (team === starts ? FIRST_TEAM_WORDS : SECOND_TEAM_WORDS) -
  revealed.filter((color) => color === team).length;

const endTurn = (board: CodenamesBoard): CodenamesBoard => ({
  ...board,
  turn: otherTeam(board.turn),
  clue: null,
  guessesLeft: 0,
});

/** The color comes from the key: with one phone, the one it keeps; in a room, the server's. */
export function playCodenames(board: CodenamesBoard, action: CodenamesAction): CodenamesBoard {
  if (board.winner !== null) return board;
  if (action.type === 'clue') {
    const text = action.text.trim();
    if (board.clue !== null || text === '') return board;
    // Zero is a clue about what NOT to touch, and leaves the guesses open.
    const guessesLeft = action.count === 0 ? BOARD_SIZE : action.count + 1;
    return { ...board, clue: { text, count: action.count }, guessesLeft };
  }
  if (board.clue === null) return board;
  if (action.type === 'pass') return endTurn(board);

  const { index, color } = action;
  if (board.revealed[index] !== null) return board;
  const next: CodenamesBoard = {
    ...board,
    revealed: board.revealed.map((known, position) => (position === index ? color : known)),
    guessesLeft: board.guessesLeft - 1,
  };
  if (color === 'assassin') return { ...next, winner: otherTeam(board.turn), hitAssassin: true };
  // Touching the last word of the rivals gives them the game.
  const winner = CODENAMES_TEAMS.find((team) => wordsLeft(next, team) === 0);
  if (winner) return { ...next, winner };
  return color === board.turn && next.guessesLeft > 0 ? next : endTurn(next);
}
