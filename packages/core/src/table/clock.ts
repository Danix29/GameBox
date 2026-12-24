import * as z from 'zod/mini';
import { createSeats, SEATS_MAX, seatSchema } from './seats.ts';

const HOUR = 3_600_000;
export const CLOCK_MINUTES_MAX = 600;

export const clockStateSchema = z.object({
  players: z.array(z.extend(seatSchema, { remainingMs: z.number().check(z.gte(0), z.lte(24 * HOUR)) })).check(z.minLength(1), z.maxLength(SEATS_MAX)),
  startMs: z.int().check(z.gte(1000), z.lte(CLOCK_MINUTES_MAX * 60_000)),
  incrementMs: z.int().check(z.gte(0), z.lte(HOUR)),
  active: z.int().check(z.gte(0), z.lte(SEATS_MAX - 1)),
  /** When the current turn started to count. Null while paused. */
  runningSince: z.nullable(z.number()),
  turns: z.int().check(z.gte(0)),
});
export type ClockState = z.infer<typeof clockStateSchema>;

export function createClock(names: readonly string[], minutes: number, incrementSeconds: number): ClockState {
  const startMs = Math.min(CLOCK_MINUTES_MAX * 60_000, Math.max(1000, Math.round(minutes * 60_000)));
  return {
    players: createSeats(names).map((seat) => ({ ...seat, remainingMs: startMs })),
    startMs,
    incrementMs: Math.min(HOUR, Math.max(0, Math.round(incrementSeconds * 1000))),
    active: 0,
    runningSince: null,
    turns: 0,
  };
}

/** What each player has left right now. The clock stores moments, not ticks, so it never drifts. */
export function remainingAt(clock: ClockState, index: number, now: number): number {
  const left = clock.players[index]?.remainingMs ?? 0;
  if (index !== clock.active || clock.runningSince === null) return left;
  return Math.max(0, left - Math.max(0, now - clock.runningSince));
}

export const hasTimedOut = (clock: ClockState, now: number): boolean =>
  remainingAt(clock, clock.active, now) === 0;

export const startClock = (clock: ClockState, now: number): ClockState =>
  clock.runningSince !== null || hasTimedOut(clock, now) ? clock : { ...clock, runningSince: now };

/** Writes down the time already spent. */
const settle = (clock: ClockState, now: number): ClockState => ({
  ...clock,
  players: clock.players.map((player, index) => ({ ...player, remainingMs: remainingAt(clock, index, now) })),
});

export const pauseClock = (clock: ClockState, now: number): ClockState => ({
  ...settle(clock, now),
  runningSince: null,
});

/** Ends the turn: whoever finishes in time gets the increment, and those without time are skipped. */
export function passTurn(clock: ClockState, now: number): ClockState {
  if (clock.runningSince === null) return clock;
  const settled = settle(clock, now);
  const players = settled.players.map((player, index) =>
    index === clock.active && player.remainingMs > 0
      ? { ...player, remainingMs: player.remainingMs + clock.incrementMs }
      : player,
  );
  const next = players
    .map((_, step) => (clock.active + 1 + step) % players.length)
    .find((index) => remainingAt({ ...settled, players, runningSince: null }, index, now) > 0);
  if (next === undefined) return { ...settled, runningSince: null };
  return { ...settled, players, active: next, runningSince: now, turns: clock.turns + 1 };
}

export const resetClock = (clock: ClockState): ClockState => ({
  ...clock,
  players: clock.players.map((player) => ({ ...player, remainingMs: clock.startMs })),
  active: 0,
  runningSince: null,
  turns: 0,
});

/** 1:05:09, 12:30 or, in the last ten seconds, 9,4. */
export function formatClock(ms: number): string {
  if (ms > 0 && ms < 10_000) return (Math.ceil(ms / 100) / 10).toFixed(1).replace('.', ',');
  const total = Math.ceil(ms / 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}
