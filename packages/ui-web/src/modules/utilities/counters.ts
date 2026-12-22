import { changeCounter, COUNTERS_MAX, counterBoardSchema, type CounterBoard } from '@gamebox/core/table/score';
import { z } from 'zod';
import type { Logic } from '../../lib/board.svelte.ts';

const actionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('change'),
    playerId: z.string().max(40),
    counter: z.number().int().min(0).max(COUNTERS_MAX - 1),
    delta: z.number().int().min(-1000).max(1000),
  }),
  z.object({ type: z.literal('start'), board: counterBoardSchema }),
]);

export const COUNTERS: Logic<CounterBoard, z.infer<typeof actionSchema>> = {
  state: counterBoardSchema,
  action: actionSchema,
  play: (board, action) =>
    action.type === 'start' ? action.board : changeCounter(board, action.playerId, action.counter, action.delta),
};
