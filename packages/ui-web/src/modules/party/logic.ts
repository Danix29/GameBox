import {
  CARD_OUTCOMES,
  cardRoundSchema,
  performerOf,
  playCardRound,
  type CardRound,
} from '@gamebox/core/party/card-round';
import { codenamesBoardSchema, playCodenames, type CodenamesBoard } from '@gamebox/core/party/codenames';
import { timeLeft, type Countdown } from '@gamebox/core/party/countdown';
import { CODENAMES_COLORS } from '@gamebox/core/party/secrets';
import { playSecretRound, secretRoundSchema, type SecretRound } from '@gamebox/core/party/secret-round';
import { playWerewolf, werewolfSchema, type Werewolf } from '@gamebox/core/party/werewolf';
import { playWhoAmI, whoAmISchema, type WhoAmI } from '@gamebox/core/party/who-am-i';
import * as z from 'zod/mini';
import type { Logic } from '../../lib/board.svelte.ts';

const idSchema = z.string().check(z.minLength(1), z.maxLength(40));

const shiftTimer = (timer: Countdown, ms: number): Countdown =>
  timer.runningSince === null ? timer : { ...timer, runningSince: timer.runningSince + ms };

const secretActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('seen'), playerId: idSchema }),
  z.object({ type: z.literal('open_vote') }),
  z.object({ type: z.literal('vote'), playerId: idSchema, targetId: idSchema }),
  z.object({ type: z.literal('guess'), isRight: z.boolean() }),
]);
export type SecretAction = z.infer<typeof secretActionSchema>;
export const SECRET: Logic<SecretRound, SecretAction> = {
  state: secretRoundSchema,
  action: secretActionSchema,
  play(state, action, { now, by }) {
    // In a room nobody looks or votes for someone else.
    if (by !== '' && 'playerId' in action && action.playerId !== by) return state;
    return playSecretRound(state, action.type === 'seen' || action.type === 'open_vote' ? { ...action, now } : action);
  },
  shift: (state, ms) => ({ ...state, timer: shiftTimer(state.timer, ms) }),
};

const cardActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('mark'), text: z.string().check(z.maxLength(160)), outcome: z.enum(CARD_OUTCOMES) }),
  z.object({ type: z.literal('stop') }),
  z.object({ type: z.literal('correct'), index: z.int().check(z.gte(0), z.lte(100)) }),
  z.object({ type: z.literal('next') }),
]);
export type CardAction = z.infer<typeof cardActionSchema>;
export const CARDS: Logic<CardRound, CardAction> = {
  state: cardRoundSchema,
  action: cardActionSchema,
  play(state, action, { now, by }) {
    if (action.type === 'correct' || action.type === 'next') return playCardRound(state, action);
    const isMyTurn = by === '' || performerOf(state).player.id === by;
    // Whoever performs may have run out of battery: once the time is over, anyone can go on.
    const canStop = action.type === 'stop' && timeLeft(state.timer, now) === 0;
    return isMyTurn || canStop ? playCardRound(state, { ...action, now }) : state;
  },
  shift: (state, ms) => ({ ...state, timer: shiftTimer(state.timer, ms) }),
};

const whoActionSchema = z.object({ type: z.enum(['seen', 'pass', 'solve', 'finish']) });
export type WhoAction = z.infer<typeof whoActionSchema>;
export const WHO: Logic<WhoAmI, WhoAction> = { state: whoAmISchema, action: whoActionSchema, play: playWhoAmI };

const boardActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('clue'), text: z.string().check(z.trim(), z.minLength(1), z.maxLength(40)), count: z.int().check(z.gte(0), z.lte(9)) }),
  z.object({ type: z.literal('reveal'), index: z.int().check(z.gte(0), z.lte(24)), color: z.enum(CODENAMES_COLORS) }),
  z.object({ type: z.literal('pass') }),
]);
export type BoardAction = z.infer<typeof boardActionSchema>;
export const CODENAMES: Logic<CodenamesBoard, BoardAction> = {
  state: codenamesBoardSchema,
  action: boardActionSchema,
  play: playCodenames,
};

const wolfActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('seen') }),
  z.object({ type: z.literal('choose'), playerId: idSchema }),
  z.object({ type: z.literal('witch'), heals: z.boolean(), poisonId: z.nullable(idSchema) }),
  z.object({ type: z.literal('wake') }),
  z.object({ type: z.literal('lynch'), playerId: z.nullable(idSchema) }),
]);
export type WolfAction = z.infer<typeof wolfActionSchema>;
/** Holds every role: only for the phone of whoever narrates. */
export const WOLVES: Logic<Werewolf, WolfAction> = { state: werewolfSchema, action: wolfActionSchema, play: playWerewolf };

const villageSchema = z.object({
  phase: z.enum(['night', 'day', 'over']),
  outIds: z.array(idSchema).check(z.maxLength(20)),
  winner: z.nullable(z.enum(['wolves', 'village'])),
});
export type Village = z.infer<typeof villageSchema>;
/** What the narrator tells the other phones: who is out, never what anyone is. */
export const VILLAGE: Logic<Village, never> = { state: villageSchema, action: z.never(), play: (state) => state };
export const toVillage = ({ phase, players, winner }: Werewolf): Village => ({
  phase: phase === 'day' ? 'day' : phase === 'over' ? 'over' : 'night',
  // The deaths of the night are told at dawn, not before.
  outIds: phase === 'dawn' ? [] : players.filter(({ isAlive }) => !isAlive).map(({ id }) => id),
  winner: phase === 'over' ? winner : null,
});
