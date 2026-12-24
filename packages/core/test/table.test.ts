import { describe, expect, it } from 'vitest';
import { pickOne, randomInt, shuffle } from '../src/random.ts';
import {
  clockStateSchema,
  createClock,
  formatClock,
  hasTimedOut,
  passTurn,
  pauseClock,
  remainingAt,
  resetClock,
  startClock,
} from '../src/table/clock.ts';
import { addDeductionLine, cycleMark, markOf, type DeductionSheet } from '../src/table/deduction.ts';
import {
  addRoll,
  DICE_HISTORY_MAX,
  DICE_SIDES,
  diceRange,
  diceRollSchema,
  formatDice,
  parseDice,
  rollDice,
  summarizeRolls,
  type DiceState,
} from '../src/table/dice.ts';
import {
  addScore,
  addScoreRound,
  changeCounter,
  clearScores,
  counterBoardSchema,
  createCounterBoard,
  createScoreSheet,
  rankScores,
  removeScoreRound,
  restartCounters,
  SCORE_ROWS_MAX,
  scoreSheetSchema,
  setScore,
} from '../src/table/score.ts';
import { createSeats, SEATS_MAX } from '../src/table/seats.ts';
import { balanceTeams, swapPlayers, type TeamPlayer } from '../src/table/teams.ts';
import { sequence, seeded } from './random.ts';

describe('random', () => {
  it('stays inside the range and keeps the original list', () => {
    const random = seeded(1);
    const list = [1, 2, 3, 4, 5];
    const seen = new Set(Array.from({ length: 200 }, () => randomInt(random, 5)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(shuffle(list, random).toSorted()).toEqual(list);
    expect(list).toEqual([1, 2, 3, 4, 5]);
    expect(pickOne([], random)).toBeUndefined();
    expect(list).toContain(pickOne(list, random));
  });

  it('gives every order the same chance', () => {
    const random = seeded(7);
    const counts = new Map<string, number>();
    for (let time = 0; time < 6000; time += 1) {
      const order = shuffle(['a', 'b', 'c'], random).join('');
      counts.set(order, (counts.get(order) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    for (const count of counts.values()) expect(Math.abs(count - 1000)).toBeLessThan(150);
  });
});

describe('dice', () => {
  it('tells what can be expected', () => {
    expect(diceRange({ count: 2, sides: 6, modifier: 3 })).toEqual({ min: 5, max: 15, average: 10 });
    expect(diceRange({ count: 1, sides: 20, modifier: -1 })).toEqual({ min: 0, max: 19, average: 9.5 });
  });
  it('sums up only the rolls with the same dice', () => {
    const spec = { count: 1, sides: 6, modifier: 0 } as const;
    const roll = (total: number, changes = {}) => ({ ...rollDice(spec, 'normal', () => 0), total, ...changes });
    const rolls = [roll(6), roll(1), roll(5), roll(20, { sides: 20 }), roll(9, { modifier: 4 }), roll(8, { count: 2 })];
    expect(summarizeRolls(rolls, spec)).toEqual({ rolls: 3, average: 4, best: 6, worst: 1 });
    expect(summarizeRolls(rolls, { ...spec, sides: 4 })).toBeNull();
  });
  it('tosses a coin', () => {
    expect(parseDice('3d2')).toEqual({ count: 3, sides: 2, modifier: 0 });
    expect(rollDice({ count: 2, sides: 2, modifier: 0 }, 'normal', sequence(0, 0.9)).kept).toEqual([1, 2]);
  });
  it('reads and writes the usual notation', () => {
    expect(parseDice('2d6+3')).toEqual({ count: 2, sides: 6, modifier: 3 });
    expect(parseDice(' D20 ')).toEqual({ count: 1, sides: 20, modifier: 0 });
    expect(parseDice('4d8 - 1')).toEqual({ count: 4, sides: 8, modifier: -1 });
    for (const text of ['', 'd7', '0d6', '51d6', '2d6+', '2x6', '1d20+1000', '=1d6']) {
      expect(parseDice(text)).toBeNull();
    }
    expect(formatDice({ count: 2, sides: 6, modifier: 3 })).toBe('2d6+3');
    expect(formatDice({ count: 1, sides: 100, modifier: -5 })).toBe('1d100-5');
    expect(formatDice({ count: 1, sides: 4, modifier: 0 })).toBe('1d4');
  });

  it.each(DICE_SIDES)('rolls every face of a d%i and nothing else', (sides) => {
    const random = seeded(sides);
    const faces = new Set<number>();
    for (let time = 0; time < sides * 40; time += 1) {
      const roll = rollDice({ count: 1, sides, modifier: 0 }, 'normal', random);
      faces.add(roll.total);
    }
    expect(faces.size).toBe(sides);
    expect(Math.min(...faces)).toBe(1);
    expect(Math.max(...faces)).toBe(sides);
  });

  it('adds the modifier and keeps the better or the worse set', () => {
    const d20 = { count: 1, sides: 20, modifier: 2 } as const;
    const low = 0.1;
    const high = 0.9;
    const roll = (mode: 'advantage' | 'disadvantage', ...values: number[]) =>
      rollDice(d20, mode, sequence(...values), 'Ana');
    expect(roll('advantage', low, high)).toMatchObject({ kept: [19], dropped: [3], total: 21, by: 'Ana' });
    expect(roll('advantage', high, low)).toMatchObject({ kept: [19], dropped: [3] });
    expect(roll('disadvantage', low, high)).toMatchObject({ kept: [3], dropped: [19], total: 5 });
    expect(roll('disadvantage', high, low)).toMatchObject({ kept: [3], dropped: [19] });
    expect(diceRollSchema.safeParse(roll('advantage', low, high)).success).toBe(true);
  });

  it('keeps a history with a limit, newest first', () => {
    let state: DiceState = { rolls: [] };
    for (let modifier = 0; modifier < DICE_HISTORY_MAX + 5; modifier += 1) {
      state = addRoll(state, rollDice({ count: 1, sides: 6, modifier }, 'normal', () => 0));
    }
    expect(state.rolls).toHaveLength(DICE_HISTORY_MAX);
    expect(state.rolls[0]?.modifier).toBe(DICE_HISTORY_MAX + 4);
  });
});

describe('teams', () => {
  it('changes two people of different teams', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id, index) => ({ id, name: id, elo: 1000 + index * 100 }));
    if (!a || !b || !c || !d) throw new Error('Four people');
    const split = {
      teams: [{ players: [a, b], averageElo: 1050 }, { players: [c, d], averageElo: 1250 }],
      difference: 200,
    };
    expect(swapPlayers(split, 'a', 'd')).toEqual({
      teams: [{ players: [d, b], averageElo: 1200 }, { players: [c, a], averageElo: 1100 }],
      difference: 100,
    });
    for (const [one, other] of [['a', 'b'], ['a', 'a'], ['a', 'z'], ['z', 'a']] as const) {
      expect(swapPlayers(split, one, other)).toBe(split);
    }
  });
  const people = (...elos: (number | null)[]): TeamPlayer[] =>
    elos.map((elo, index) => ({ id: `p${index}`, name: `P${index}`, elo }));

  it('needs two teams and someone in each', () => {
    expect(balanceTeams(people(1), 2, 'random', seeded(1))).toBeNull();
    expect(balanceTeams(people(1, 2), 1, 'random', seeded(1))).toBeNull();
  });

  it('puts everyone once and never one team two people above another', () => {
    for (const mode of ['random', 'elo'] as const) {
      const split = balanceTeams(people(...Array.from({ length: 11 }, (_, i) => 900 + i * 17)), 3, mode, seeded(3));
      const sizes = split?.teams.map(({ players }) => players.length).sort();
      expect(sizes).toEqual([3, 4, 4]);
      expect(new Set(split?.teams.flatMap(({ players }) => players.map(({ id }) => id))).size).toBe(11);
    }
  });

  it('finds the balanced split when there is one', () => {
    const split = balanceTeams(people(1600, 1400, 1200, 1000, 1500, 1100), 2, 'elo', seeded(4));
    expect(split?.difference).toBeLessThanOrEqual(67);
    expect(balanceTeams(people(1200, 1200, 1000, 1000), 2, 'elo', seeded(5))?.difference).toBe(0);
    // Whoever has not played counts as the starting rating.
    expect(balanceTeams(people(null, 1000, null, 1000), 2, 'elo', seeded(5))?.difference).toBe(0);
  });

  it('is as good as trying every split', () => {
    const random = seeded(11);
    for (let time = 0; time < 40; time += 1) {
      const elos = Array.from({ length: 8 }, () => 800 + randomInt(random, 800));
      const total = elos.reduce((sum, elo) => sum + elo, 0);
      let best = Infinity;
      for (let mask = 0; mask < 256; mask += 1) {
        const chosen = elos.filter((_, index) => mask & (1 << index));
        if (chosen.length !== 4) continue;
        const one = chosen.reduce((sum, elo) => sum + elo, 0);
        best = Math.min(best, Math.abs(one - (total - one)) / 4);
      }
      const found = balanceTeams(people(...elos), 2, 'elo', random)?.difference ?? Infinity;
      expect(found - best).toBeLessThanOrEqual(8);
    }
  });
});

describe('clock', () => {
  const MINUTE = 60_000;
  it('takes the time from whoever plays and adds the increment', () => {
    let clock = createClock(['Ana', ' ', 'Eva'], 1, 5);
    expect(clock.players.map(({ name }) => name)).toEqual(['Ana', 'Jugador 2', 'Eva']);
    expect(passTurn(clock, 0)).toBe(clock);
    clock = startClock(clock, 1000);
    expect(startClock(clock, 9000)).toBe(clock);
    expect(remainingAt(clock, 0, 11_000)).toBe(50_000);
    expect(remainingAt(clock, 1, 11_000)).toBe(MINUTE);
    clock = passTurn(clock, 11_000);
    expect(clock).toMatchObject({ active: 1, turns: 1, runningSince: 11_000 });
    expect(remainingAt(clock, 0, 20_000)).toBe(55_000);
    clock = pauseClock(clock, 21_000);
    expect(remainingAt(clock, 1, 99_000)).toBe(50_000);
    expect(clockStateSchema.safeParse(clock).success).toBe(true);
    expect(resetClock(clock)).toEqual(createClock(['Ana', ' ', 'Eva'], 1, 5));
  });

  it('skips those without time and stops when nobody has any', () => {
    let clock = startClock(createClock(['Ana', 'Leo', 'Eva'], 1, 5), 0);
    expect(hasTimedOut(clock, MINUTE - 1)).toBe(false);
    expect(hasTimedOut(clock, MINUTE)).toBe(true);
    clock = passTurn(clock, MINUTE + 500);
    expect(clock.players[0]?.remainingMs).toBe(0);
    clock = passTurn(passTurn(clock, MINUTE + 600), MINUTE + 700);
    expect(clock.active).toBe(1);
    clock = passTurn(clock, 10 * MINUTE);
    expect(clock.active).toBe(2);
    clock = passTurn(clock, 20 * MINUTE);
    expect(clock.runningSince).toBeNull();
    expect(startClock(clock, 0)).toBe(clock);
  });

  it('survives a clock that goes back and seats that do not exist', () => {
    const clock = startClock(createClock(['Ana'], 0, -1), 5000);
    expect(clock).toMatchObject({ startMs: 1000, incrementMs: 0 });
    expect(remainingAt(clock, 0, 0)).toBe(1000);
    expect(remainingAt(clock, 9, 0)).toBe(0);
  });

  it('writes the time', () => {
    expect([0, 9_400, 9_999, 10_000, 750_000, 3_909_000].map(formatClock)).toEqual([
      '0:00', '9,4', '10,0', '0:10', '12:30', '1:05:09',
    ]);
  });
});

describe('score', () => {
  it('takes away the last round, but never the first', () => {
    const one = createScoreSheet('rounds', ['Ana', 'Leo']);
    const two = setScore(addScoreRound(one), 1, 0, 7);
    expect(removeScoreRound(two)).toEqual(one);
    expect(removeScoreRound(one)).toBe(one);
    const fixed = createScoreSheet('catan', ['Ana', 'Leo']);
    expect(removeScoreRound(fixed)).toBe(fixed);
  });
  it('tells how far each one is from the first', () => {
    const sheet = { ...createScoreSheet('free', ['Ana', 'Leo', 'Eva']), cells: [[10, 25, 25]] };
    expect(rankScores(sheet).map(({ behind }) => behind)).toEqual([0, 0, 15]);
    expect(rankScores({ ...sheet, lowestWins: true }).map(({ behind }) => behind)).toEqual([0, 15, 15]);
  });
  it('puts the counters back as they were at the beginning', () => {
    const board = createCounterBoard(['Ana', 'Leo'], ['Vidas', 'Oro'], 20);
    const [first] = board.players;
    const used = changeCounter(changeCounter(board, first?.id ?? '', 0, -20), first?.id ?? '', 1, 3);
    expect(used).not.toEqual(board);
    expect(restartCounters(used)).toEqual(board);
  });
  it('adds up and shares places on ties', () => {
    let sheet = createScoreSheet('carcassonne', ['Ana', 'Leo', 'Eva']);
    sheet = setScore(addScore(addScore(sheet, 0, 0, 5), 0, 0, 3), 1, 1, 8);
    expect(rankScores(sheet).map(({ player, total, place }) => [player.name, total, place])).toEqual([
      ['Ana', 8, 1], ['Leo', 8, 1], ['Eva', 0, 3],
    ]);
    expect(rankScores({ ...sheet, lowestWins: true })[0]?.player.name).toBe('Eva');
    expect(scoreSheetSchema.safeParse(sheet).success).toBe(true);
    expect(scoreSheetSchema.safeParse({ ...sheet, cells: [[1]] }).success).toBe(false);
    expect(scoreSheetSchema.safeParse({ ...sheet, cells: sheet.rows.map(() => [1]) }).success).toBe(false);
    // Rows without a cell count as nothing instead of breaking the total.
    expect(rankScores({ ...sheet, cells: [[1]] })[0]?.total).toBe(1);
  });

  it('knows when someone reaches the goal and refuses absurd numbers', () => {
    let sheet = createScoreSheet('catan', ['Ana', 'Leo']);
    sheet = setScore(sheet, 0, 1, 10);
    expect(rankScores(sheet).map(({ hasReachedGoal }) => hasReachedGoal)).toEqual([true, false]);
    sheet = setScore(setScore(sheet, 0, 0, 1e9), 1, 0, Number.NaN);
    expect(sheet.cells[0]?.[0]).toBe(99_999);
    expect(sheet.cells[1]?.[0]).toBe(0);
    expect(clearScores({ ...sheet, lowestWins: true })).toMatchObject({
      goal: 10, lowestWins: true, cells: sheet.rows.map(() => [0, 0]), players: sheet.players,
    });
  });

  it('adds rounds only where there are any, up to a limit', () => {
    const wonders = createScoreSheet('wonders', ['Ana']);
    expect(addScoreRound(wonders)).toBe(wonders);
    let rounds = createScoreSheet('rounds', ['Ana', 'Leo']);
    for (let time = 0; time < SCORE_ROWS_MAX + 3; time += 1) rounds = addScoreRound(rounds);
    expect(rounds.rows).toHaveLength(SCORE_ROWS_MAX);
    expect(rounds.rows[1]).toBe('Ronda 2');
    expect(scoreSheetSchema.safeParse(rounds).success).toBe(true);
    expect(clearScores(rounds).rows).toEqual(['Ronda 1']);
  });

  it('counts lives and resources', () => {
    let board = createCounterBoard(['Ana', 'Leo'], ['Vidas', 'Oro'], 20);
    expect(board.players[0]?.values).toEqual([20, 0]);
    board = changeCounter(changeCounter(board, 's1', 0, -3), 's1', 1, 99_999);
    expect(board.players.map(({ values }) => values)).toEqual([[17, 9999], [20, 0]]);
    expect(changeCounter(board, 's2', 0, -99_999).players[1]?.values[0]).toBe(-999);
    expect(counterBoardSchema.safeParse(board).success).toBe(true);
    expect(counterBoardSchema.safeParse({ ...board, labels: ['Vidas'] }).success).toBe(false);
  });

  it('never seats more people than there is room for', () => {
    expect(createSeats(Array.from({ length: 30 }, () => 'x'))).toHaveLength(SEATS_MAX);
  });
});

it('starts a new line of the deduction sheet blank', () => {
  const sheet: DeductionSheet = {
    text: '', rows: ['Cocina'], columns: ['Ana'], marks: { '0:0': 'no', '1:0': 'yes', '0:1': 'maybe' },
  };
  expect(addDeductionLine(sheet, 'rows', 'Patio')).toMatchObject({
    rows: ['Cocina', 'Patio'], marks: { '0:0': 'no', '0:1': 'maybe' },
  });
  expect(addDeductionLine(sheet, 'columns', 'Leo')).toMatchObject({
    columns: ['Ana', 'Leo'], marks: { '0:0': 'no', '1:0': 'yes' },
  });
});

it('moves each mark of the deduction sheet in circles', () => {
  let sheet: DeductionSheet = { text: '', rows: ['Cocina'], columns: ['Ana'], marks: {} };
  const seen = Array.from({ length: 5 }, () => {
    sheet = cycleMark(sheet, 0, 0);
    return markOf(sheet, 0, 0);
  });
  expect(seen).toEqual(['no', 'yes', 'maybe', '', 'no']);
  expect(markOf(sheet, 0, 1)).toBe('');
});
