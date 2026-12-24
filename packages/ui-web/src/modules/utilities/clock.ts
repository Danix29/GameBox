import {
  clockStateSchema,
  passTurn,
  pauseClock,
  resetClock,
  startClock,
  type ClockState,
} from '@gamebox/core/table/clock';
import * as z from 'zod/mini';
import type { Logic } from '../../lib/board.svelte.ts';

const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('go') }),
  z.object({ type: z.literal('pause') }),
  /** `turn`: the one being passed, so two people at once do not skip someone. */
  z.object({ type: z.literal('pass'), turn: z.int().check(z.gte(0)) }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('start'), clock: clockStateSchema }),
]);

export const CLOCK: Logic<ClockState, z.infer<typeof actionSchema>> = {
  state: clockStateSchema,
  action: actionSchema,
  play(clock, action, { now }) {
    switch (action.type) {
      case 'go':
        return startClock(clock, now);
      case 'pause':
        return pauseClock(clock, now);
      case 'pass':
        return action.turn === clock.turns ? passTurn(clock, now) : clock;
      case 'reset':
        return resetClock(clock);
      case 'start':
        return action.clock;
    }
  },
  shift: (clock, ms) => (clock.runningSince === null ? clock : { ...clock, runningSince: clock.runningSince + ms }),
};
