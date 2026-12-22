import { z } from 'zod';

export const SEATS_MAX = 20;
export const seatSchema = z.object({ id: z.string().min(1).max(40), name: z.string().min(1).max(40) });
export type Seat = z.infer<typeof seatSchema>;

/** Seats with ids that do not depend on the name: two people can have the same one. */
export const createSeats = (names: readonly string[]): Seat[] =>
  names.slice(0, SEATS_MAX).map((name, index) => ({
    id: `s${index + 1}`,
    name: name.trim().slice(0, 40) || `Jugador ${index + 1}`,
  }));
