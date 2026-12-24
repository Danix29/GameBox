import * as z from 'zod/mini';
import { shuffle, type Random } from '../random.ts';
import { SEATS_MAX, seatSchema, type Seat } from '../table/seats.ts';
import { WEREWOLF_ROLES, type Secret, type WerewolfRole } from './secrets.ts';

const idSchema = z.string().check(z.minLength(1), z.maxLength(40));
export const NIGHT_STEPS = ['guard', 'seer', 'wolf', 'witch'] as const;
export type NightStep = (typeof NIGHT_STEPS)[number];

/** Run by whoever narrates, on one phone. It holds every role, so it must never be shared. */
export const werewolfSchema = z.object({
  players: z.array(z.extend(seatSchema, { role: z.enum(WEREWOLF_ROLES), isAlive: z.boolean() })).check(z.minLength(5), z.maxLength(SEATS_MAX)),
  phase: z.enum(['cards', 'night', 'dawn', 'day', 'over']),
  seen: z.int().check(z.gte(0), z.lte(SEATS_MAX)),
  night: z.int().check(z.gte(0)),
  step: z.nullable(z.enum(NIGHT_STEPS)),
  /** Choices of this night. */
  guardedId: z.nullable(idSchema),
  victimId: z.nullable(idSchema),
  /** The guard cannot choose the same person two nights in a row. */
  lastGuardedId: z.nullable(idSchema),
  hasHeal: z.boolean(),
  hasPoison: z.boolean(),
  isHealed: z.boolean(),
  poisonedId: z.nullable(idSchema),
  /** Who the seer looked at last. */
  watchedId: z.nullable(idSchema),
  /** Who died last night, or was voted out today. */
  fallenIds: z.array(idSchema),
  winner: z.nullable(z.enum(['wolves', 'village'])),
});
export type Werewolf = z.infer<typeof werewolfSchema>;
export type WerewolfAction =
  | { type: 'seen' }
  /** The guard, the seer or the wolves choose someone. */
  | { type: 'choose'; playerId: string }
  | { type: 'witch'; heals: boolean; poisonId: string | null }
  | { type: 'wake' }
  /** The village votes someone out, or nobody. */
  | { type: 'lynch'; playerId: string | null };

/** One wolf for every three or four people, and special roles as the village grows. */
export function balancedRoles(players: number): WerewolfRole[] {
  const wolves = players < 7 ? 1 : players < 12 ? 2 : players < 16 ? 3 : 4;
  const roles: WerewolfRole[] = [...Array<WerewolfRole>(wolves).fill('wolf'), 'seer'];
  if (players >= 6) roles.push('guard');
  if (players >= 8) roles.push('witch');
  return [...roles, ...Array<WerewolfRole>(Math.max(0, players - roles.length)).fill('villager')];
}

export const createWerewolf = (
  players: readonly Seat[],
  /** In the order of the players: dealt here or by the server. */
  roles: readonly WerewolfRole[],
  phase: 'cards' | 'night' = 'cards',
): Werewolf => {
  const state: Werewolf = {
    players: players.map((seat, index) => ({ ...seat, role: roles[index] ?? 'villager', isAlive: true })),
    phase: 'cards',
    seen: 0,
    night: 0,
    step: null,
    guardedId: null,
    victimId: null,
    lastGuardedId: null,
    hasHeal: true,
    hasPoison: true,
    isHealed: false,
    poisonedId: null,
    watchedId: null,
    fallenIds: [],
    winner: null,
  };
  return phase === 'night' ? startNight(state) : state;
};

export const dealWerewolf = (players: readonly Seat[], random: Random): Werewolf =>
  createWerewolf(players, shuffle(balancedRoles(players.length), random));

export const alive = ({ players }: Werewolf) => players.filter(({ isAlive }) => isAlive);
const isActive = (state: Werewolf, role: WerewolfRole) => alive(state).some((player) => player.role === role);

/** Roles nobody has any more are not called. */
const nextStep = (state: Werewolf, after: NightStep | null): NightStep | null =>
  NIGHT_STEPS.slice(after === null ? 0 : NIGHT_STEPS.indexOf(after) + 1).find((step) => isActive(state, step)) ??
  null;

function startNight(state: Werewolf): Werewolf {
  const next: Werewolf = {
    ...state,
    phase: 'night',
    night: state.night + 1,
    lastGuardedId: state.guardedId,
    guardedId: null,
    victimId: null,
    isHealed: false,
    poisonedId: null,
    watchedId: null,
    fallenIds: [],
  };
  return { ...next, step: nextStep(next, null) };
}

/** What each person sees on their card. Wolves know each other. */
export function werewolfSecret({ players }: Werewolf, playerId: string): Secret {
  const role = players.find(({ id }) => id === playerId)?.role ?? 'villager';
  const partners = players.filter((other) => role === 'wolf' && other.role === 'wolf' && other.id !== playerId);
  return { game: 'hombres_lobo', role, partners: partners.map(({ id }) => id) };
}

export const canChoose = (state: Werewolf, playerId: string): boolean => {
  const player = alive(state).find(({ id }) => id === playerId);
  if (!player) return false;
  if (state.step === 'wolf') return player.role !== 'wolf';
  if (state.step === 'seer') return player.role !== 'seer';
  return state.step === 'guard' && playerId !== state.lastGuardedId;
};

const kill = (state: Werewolf, fallenIds: string[]): Werewolf => {
  const players = state.players.map((player) =>
    fallenIds.includes(player.id) ? { ...player, isAlive: false } : player,
  );
  const standing = players.filter(({ isAlive }) => isAlive);
  const wolves = standing.filter(({ role }) => role === 'wolf').length;
  const winner = wolves === 0 ? 'village' : wolves * 2 >= standing.length ? 'wolves' : null;
  return { ...state, players, fallenIds, winner };
};

function moveOn(state: Werewolf): Werewolf {
  const step = nextStep(state, state.step);
  if (step !== null) return { ...state, step };
  const isSaved = state.isHealed || state.victimId === state.guardedId;
  const fallenIds = [isSaved ? null : state.victimId, state.poisonedId].filter((id) => id !== null);
  return { ...kill(state, [...new Set(fallenIds)]), step: null, phase: 'dawn' };
}

export function playWerewolf(state: Werewolf, action: WerewolfAction): Werewolf {
  switch (action.type) {
    case 'seen': {
      if (state.phase !== 'cards') return state;
      const seen = state.seen + 1;
      return seen < state.players.length ? { ...state, seen } : startNight({ ...state, seen });
    }
    case 'choose': {
      if (state.phase !== 'night' || !canChoose(state, action.playerId)) return state;
      if (state.step === 'guard') return moveOn({ ...state, guardedId: action.playerId });
      if (state.step === 'wolf') return moveOn({ ...state, victimId: action.playerId });
      // The seer needs to be told before going on.
      return state.watchedId === null ? { ...state, watchedId: action.playerId } : state;
    }
    case 'witch': {
      if (state.step !== 'witch') return state;
      const isHealed = action.heals && state.hasHeal;
      const target = alive(state).find(({ id }) => id === action.poisonId);
      const poisonedId = state.hasPoison ? (target?.id ?? null) : null;
      return moveOn({
        ...state,
        isHealed,
        poisonedId,
        hasHeal: state.hasHeal && !isHealed,
        hasPoison: state.hasPoison && poisonedId === null,
      });
    }
    case 'wake':
      if (state.step === 'seer' && state.watchedId !== null) return moveOn(state);
      if (state.phase !== 'dawn') return state;
      return { ...state, phase: state.winner === null ? 'day' : 'over' };
    case 'lynch': {
      if (state.phase !== 'day') return state;
      const target = alive(state).find(({ id }) => id === action.playerId);
      const next = kill(state, target ? [target.id] : []);
      return next.winner === null ? startNight(next) : { ...next, phase: 'over' };
    }
  }
}
