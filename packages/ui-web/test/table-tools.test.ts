import { createClock } from '@gamebox/core/table/clock';
import { createScoreSheet } from '@gamebox/core/table/score';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOCK } from '../src/modules/utilities/clock.ts';
import { DICE } from '../src/modules/utilities/dice.ts';
import { averageElo } from '../src/modules/utilities/elo.ts';
import { FingerPicker, HOLD_MS } from '../src/modules/utilities/fingers.ts';
import { SCORE } from '../src/modules/utilities/score.ts';
import { uuid } from './fixtures.ts';

const alone = { now: 1000, by: '' };

describe('fingers on the screen', () => {
  const onchange = vi.fn();
  let picker: FingerPicker;
  beforeEach(() => {
    vi.useFakeTimers();
    picker = new FingerPicker((count) => count - 1, onchange);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('chooses one when nobody has moved for a while', () => {
    picker.down(1);
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(picker.winnerId).toBeNull();
    picker.down(2);
    vi.advanceTimersByTime(HOLD_MS - 1);
    // Someone arrives just before: everybody waits again.
    picker.down(3);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(picker.winnerId).toBeNull();
    vi.advanceTimersByTime(1);
    expect(picker.winnerId).toBe(3);
    picker.up(3);
    expect(picker.fingers).toHaveLength(3);
  });

  it('gives each finger its own color and starts again after a result', () => {
    picker.down(1);
    picker.down(2);
    picker.down(2);
    picker.up(1);
    picker.down(5);
    expect(picker.fingers).toEqual([{ id: 2, color: 1 }, { id: 5, color: 0 }]);
    vi.advanceTimersByTime(HOLD_MS);
    expect(picker.winnerId).toBe(5);
    picker.down(7);
    expect(picker.winnerId).toBeNull();
    expect(picker.fingers).toEqual([{ id: 7, color: 0 }]);
  });

  it('does not choose when only one is left, nor after closing', () => {
    picker.down(1);
    picker.down(2);
    picker.up(2);
    vi.advanceTimersByTime(HOLD_MS);
    expect(picker.winnerId).toBeNull();
    picker.down(3);
    picker.close();
    vi.advanceTimersByTime(HOLD_MS);
    expect(picker.winnerId).toBeNull();
  });
});

it('weighs the level of each game by how much it was played', () => {
  const rating = (elo: number, games_played: number) => ({
    profile_id: uuid(1), game_id: uuid(elo), elo, games_played, wins: 0, coop_played: 0, coop_wins: 0,
    current_win_streak: 0, best_win_streak: 0, updated_at: '2026-12-22T00:00:00+00:00',
  });
  expect(averageElo([rating(1200, 1), rating(1000, 3), rating(2000, 0)])).toEqual(new Map([[uuid(1), 1050]]));
});

describe('what arrives from other phones', () => {
  it('is checked before it touches the table', () => {
    const sheet = createScoreSheet('free', ['Ana', 'Luis']);
    expect(SCORE.action.safeParse({ type: 'add', row: 0, player: 0, value: 1e9 }).success).toBe(false);
    expect(SCORE.action.safeParse({ type: 'eval', code: '1' }).success).toBe(false);
    expect(SCORE.play(sheet, { type: 'add', row: 99, player: 0, value: 1 }, alone)).toEqual(sheet);
    expect(DICE.action.safeParse({ type: 'roll', roll: { dice: '<b>' } }).success).toBe(false);
  });

  it('passes the same turn of the clock only once', () => {
    const clock = CLOCK.play(createClock(['Ana', 'Luis'], 60, 0), { type: 'go' }, alone);
    const passed = CLOCK.play(clock, { type: 'pass', turn: 0 }, { now: 2000, by: 'a' });
    expect(passed.turns).toBe(1);
    expect(CLOCK.play(passed, { type: 'pass', turn: 0 }, { now: 2001, by: 'b' })).toBe(passed);
    expect(CLOCK.shift?.(passed, 500).runningSince).toBe(2500);
  });
});
