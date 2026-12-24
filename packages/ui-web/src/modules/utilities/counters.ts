import { changeCounter, COUNTERS_MAX, counterBoardSchema, type CounterBoard } from '@gamebox/core/table/score';
import * as z from 'zod/mini';
import type { Logic } from '../../lib/board.svelte.ts';

const actionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('change'),
    playerId: z.string().check(z.maxLength(40)),
    counter: z.int().check(z.gte(0), z.lte(COUNTERS_MAX - 1)),
    delta: z.int().check(z.gte(-1000), z.lte(1000)),
  }),
  z.object({ type: z.literal('start'), board: counterBoardSchema }),
]);

export const COUNTERS: Logic<CounterBoard, z.infer<typeof actionSchema>> = {
  state: counterBoardSchema,
  action: actionSchema,
  play: (board, action) =>
    action.type === 'start' ? action.board : changeCounter(board, action.playerId, action.counter, action.delta),
};
