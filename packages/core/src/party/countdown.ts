import { z } from 'zod';

/** Moments instead of ticks: a phone that sleeps for a while still tells the right time. */
export const countdownSchema = z.object({
  totalMs: z.number().int().min(1000).max(3_600_000),
  remainingMs: z.number().min(0).max(3_600_000),
  /** Null while it is stopped. */
  runningSince: z.number().nullable(),
});
export type Countdown = z.infer<typeof countdownSchema>;

export const createCountdown = (seconds: number): Countdown => {
  const totalMs = Math.min(3_600_000, Math.max(1000, Math.round(seconds * 1000)));
  return { totalMs, remainingMs: totalMs, runningSince: null };
};

export const timeLeft = ({ remainingMs, runningSince }: Countdown, now: number): number =>
  runningSince === null ? remainingMs : Math.max(0, remainingMs - Math.max(0, now - runningSince));

export const runCountdown = (timer: Countdown, now: number): Countdown =>
  timer.runningSince === null ? { ...timer, runningSince: now } : timer;

export const stopCountdown = (timer: Countdown, now: number): Countdown => ({
  ...timer,
  remainingMs: timeLeft(timer, now),
  runningSince: null,
});
