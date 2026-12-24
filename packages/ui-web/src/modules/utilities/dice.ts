import { addRoll, diceRollSchema, diceStateSchema, type DiceState } from '@gamebox/core/table/dice';
import * as z from 'zod/mini';
import type { Logic } from '../../lib/board.svelte.ts';

const actionSchema = z.discriminatedUnion('type', [
  // Whoever rolls brings the result: nobody else could repeat it.
  z.object({ type: z.literal('roll'), roll: diceRollSchema }),
  z.object({ type: z.literal('clear') }),
]);

export const DICE: Logic<DiceState, z.infer<typeof actionSchema>> = {
  state: diceStateSchema,
  action: actionSchema,
  play: (state, action) => (action.type === 'roll' ? addRoll(state, action.roll) : { rolls: [] }),
};
