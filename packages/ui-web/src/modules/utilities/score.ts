import { SEATS_MAX } from '@gamebox/core/table/seats';
import {
  addScore,
  addScoreRound,
  clearScores,
  SCORE_ROWS_MAX,
  scoreSheetSchema,
  setScore,
  type ScoreSheet,
} from '@gamebox/core/table/score';
import { z } from 'zod';
import type { Logic } from '../../lib/board.svelte.ts';

const cell = {
  row: z.number().int().min(0).max(SCORE_ROWS_MAX - 1),
  player: z.number().int().min(0).max(SEATS_MAX - 1),
  value: z.number().int().min(-99_999).max(99_999),
};
const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('add'), ...cell }),
  z.object({ type: z.literal('set'), ...cell }),
  z.object({ type: z.literal('round') }),
  z.object({ type: z.literal('clear') }),
  z.object({ type: z.literal('start'), sheet: scoreSheetSchema }),
]);

export const SCORE: Logic<ScoreSheet, z.infer<typeof actionSchema>> = {
  state: scoreSheetSchema,
  action: actionSchema,
  play(sheet, action) {
    switch (action.type) {
      case 'add':
        return addScore(sheet, action.row, action.player, action.value);
      case 'set':
        return setScore(sheet, action.row, action.player, action.value);
      case 'round':
        return addScoreRound(sheet);
      case 'clear':
        return clearScores(sheet);
      case 'start':
        return action.sheet;
    }
  },
};
