import * as z from 'zod/mini';
import { createSeats, SEATS_MAX, seatSchema, type Seat } from './seats.ts';

export const SCORE_ROWS_MAX = 60;
const SCORE_MAX = 99_999;

interface ScoreTemplate {
  label: string;
  rows: readonly string[];
  /** New rows can be added while playing. */
  hasRounds: boolean;
  goal: number | null;
}
export const SCORE_TEMPLATES = {
  free: { label: 'Libre', rows: ['Puntos'], hasRounds: false, goal: null },
  rounds: { label: 'Por rondas', rows: ['Ronda 1'], hasRounds: true, goal: null },
  carcassonne: {
    label: 'Losetas (tipo Carcassonne)',
    rows: ['Caminos', 'Ciudades', 'Monasterios', 'Granjas', 'Extras'],
    hasRounds: false,
    goal: null,
  },
  catan: {
    label: 'Carrera a 10 (tipo Catan)',
    rows: ['Poblados', 'Ciudades', 'Ruta más larga', 'Mayor ejército', 'Cartas'],
    hasRounds: false,
    goal: 10,
  },
  wonders: {
    label: 'Civilización (tipo 7 Wonders)',
    rows: ['Militar', 'Monedas', 'Maravilla', 'Civil', 'Comercio', 'Gremios', 'Ciencia'],
    hasRounds: false,
    goal: null,
  },
} as const satisfies Record<string, ScoreTemplate>;
export type ScoreTemplateId = keyof typeof SCORE_TEMPLATES;
const TEMPLATE_IDS = Object.keys(SCORE_TEMPLATES) as ScoreTemplateId[];

export const scoreSheetSchema = z.object({
  template: z.enum(TEMPLATE_IDS),
  players: z.array(seatSchema).check(z.minLength(1), z.maxLength(SEATS_MAX)),
  rows: z.array(z.string().check(z.minLength(1), z.maxLength(40))).check(z.minLength(1), z.maxLength(SCORE_ROWS_MAX)),
  /** One list per row, in the order of the players. */
  cells: z.array(z.array(z.int().check(z.gte(-SCORE_MAX), z.lte(SCORE_MAX))).check(z.maxLength(SEATS_MAX))).check(z.maxLength(SCORE_ROWS_MAX)),
  goal: z.nullable(z.int().check(z.gte(1), z.lte(SCORE_MAX))),
  lowestWins: z.boolean(),
}).check(z.refine(({ players, rows, cells }) =>
    cells.length === rows.length && cells.every((row) => row.length === players.length)));
export type ScoreSheet = z.infer<typeof scoreSheetSchema>;

const emptyRow = (players: readonly Seat[]) => players.map(() => 0);

export function createScoreSheet(template: ScoreTemplateId, names: readonly string[]): ScoreSheet {
  const { rows, goal } = SCORE_TEMPLATES[template];
  const players = createSeats(names);
  return {
    template,
    players,
    rows: [...rows],
    cells: rows.map(() => emptyRow(players)),
    goal,
    lowestWins: false,
  };
}

const clamp = (value: number) => Math.min(SCORE_MAX, Math.max(-SCORE_MAX, Math.trunc(value) || 0));

const mapCell = (sheet: ScoreSheet, row: number, player: number, change: (value: number) => number) => ({
  ...sheet,
  cells: sheet.cells.map((values, y) =>
    y === row ? values.map((value, x) => (x === player ? clamp(change(value)) : value)) : values,
  ),
});

export const setScore = (sheet: ScoreSheet, row: number, player: number, value: number): ScoreSheet =>
  mapCell(sheet, row, player, () => value);
export const addScore = (sheet: ScoreSheet, row: number, player: number, points: number): ScoreSheet =>
  mapCell(sheet, row, player, (value) => value + points);

export const addScoreRound = (sheet: ScoreSheet): ScoreSheet =>
  !SCORE_TEMPLATES[sheet.template].hasRounds || sheet.rows.length >= SCORE_ROWS_MAX
    ? sheet
    : {
        ...sheet,
        rows: [...sheet.rows, `Ronda ${sheet.rows.length + 1}`],
        cells: [...sheet.cells, emptyRow(sheet.players)],
      };

/** Takes away the last round. The first one always stays. */
export const removeScoreRound = (sheet: ScoreSheet): ScoreSheet =>
  !SCORE_TEMPLATES[sheet.template].hasRounds || sheet.rows.length <= 1
    ? sheet
    : { ...sheet, rows: sheet.rows.slice(0, -1), cells: sheet.cells.slice(0, -1) };

export const clearScores = (sheet: ScoreSheet): ScoreSheet => ({
  ...createScoreSheet(sheet.template, []),
  players: sheet.players,
  goal: sheet.goal,
  lowestWins: sheet.lowestWins,
  cells: SCORE_TEMPLATES[sheet.template].rows.map(() => emptyRow(sheet.players)),
});

export interface ScoreStanding {
  player: Seat;
  index: number;
  total: number;
  /** Ties share it: 1, 1, 3. */
  place: number;
  hasReachedGoal: boolean;
  /** Points to the first one. */
  behind: number;
}

/** Best first. O(rows x players + players log players). */
export function rankScores({ players, cells, goal, lowestWins }: ScoreSheet): ScoreStanding[] {
  const standings = players.map((player, index) => {
    const total = cells.reduce((sum, row) => sum + (row[index] ?? 0), 0);
    return { player, index, total, place: 0, hasReachedGoal: goal !== null && total >= goal, behind: 0 };
  });
  standings.sort((a, b) => (lowestWins ? a.total - b.total : b.total - a.total) || a.index - b.index);
  standings.forEach((standing, position) => {
    const above = standings[position - 1];
    standing.behind = above ? above.behind + Math.abs(standing.total - above.total) : 0;
    standing.place = above?.total === standing.total ? above.place : position + 1;
  });
  return standings;
}

// Lives and resources ---------------------------------------------------------

export const COUNTERS_MAX = 6;
export const counterBoardSchema = z.object({
  labels: z.array(z.string().check(z.minLength(1), z.maxLength(20))).check(z.minLength(1), z.maxLength(COUNTERS_MAX)),
  start: z.int().check(z.gte(0), z.lte(9999)),
  players: z.array(z.extend(seatSchema, { values: z.array(z.int().check(z.gte(-999), z.lte(9999))).check(z.maxLength(COUNTERS_MAX)) })).check(z.minLength(1), z.maxLength(SEATS_MAX)),
}).check(z.refine(({ labels, players }) => players.every(({ values }) => values.length === labels.length)));
export type CounterBoard = z.infer<typeof counterBoardSchema>;

/** The first counter starts with the lives; the rest are resources, from zero. */
export const createCounterBoard = (
  names: readonly string[],
  labels: readonly string[],
  start: number,
): CounterBoard => ({
  labels: [...labels],
  start,
  players: createSeats(names).map((seat) => ({
    ...seat,
    values: labels.map((_, index) => (index === 0 ? start : 0)),
  })),
});

/** Everyone as at the beginning, with the same counters. */
export const restartCounters = ({ labels, start, players }: CounterBoard): CounterBoard => ({
  labels,
  start,
  players: players.map((player) => ({ ...player, values: labels.map((_, index) => (index === 0 ? start : 0)) })),
});

export const changeCounter = (
  board: CounterBoard,
  playerId: string,
  counter: number,
  delta: number,
): CounterBoard => ({
  ...board,
  players: board.players.map((player) =>
    player.id === playerId
      ? {
          ...player,
          values: player.values.map((value, index) =>
            index === counter ? Math.min(9999, Math.max(-999, value + delta)) : value,
          ),
        }
      : player,
  ),
});
