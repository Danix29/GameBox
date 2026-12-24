import {
  playedGameSchema,
  playSessionInputSchema,
  SESSION_PLAYERS_MAX,
  type PlaySession,
  type PlaySessionInput,
  type SessionPlayer,
  visibilitySchema,
} from '@gamebox/core';
import * as z from 'zod/mini';
import { UserError } from '../../lib/errors.ts';
import type { PlayDraft } from '../../lib/play-draft.ts';
import { toLocalInput } from '../../lib/dates.ts';

const playerRowSchema = z.object({
  key: z.string(),
  /** Null for guests, who are only a name. */
  profileId: z.nullable(z.string()),
  name: z.string(),
  isWinner: z.boolean(),
  rank: z.nullable(z.number()),
  score: z.nullable(z.number()),
  role: z.string(),
  fun: z.nullable(z.number()),
  weight: z.nullable(z.number()),
});
export type PlayerRow = z.infer<typeof playerRowSchema>;

export const playFieldsSchema = z.object({
  game: z.nullable(playedGameSchema),
  groupId: z.nullable(z.string()),
  /** Local time, as the date control wants it. */
  playedAt: z.string(),
  minutes: z.nullable(z.number()),
  isCoop: z.boolean(),
  coopWon: z.nullable(z.boolean()),
  difficulty: z.string(),
  notes: z.string(),
  visibility: visibilitySchema,
  players: z.array(playerRowSchema),
});
export type PlayFields = z.infer<typeof playFieldsSchema>;

export const makeRow = (
  { profileId, name }: Pick<PlayerRow, 'profileId' | 'name'>,
  key = profileId ?? crypto.randomUUID(),
): PlayerRow => ({
  key,
  profileId,
  name,
  isWinner: false,
  rank: null,
  score: null,
  role: '',
  fun: null,
  weight: null,
});

export function fromDraft(
  draft: PlayDraft | null,
  me: { id: string; name: string },
  now: Date,
): PlayFields {
  const players = draft?.players ?? [{ ...me, isGuest: false }];
  return {
    game: draft?.game ?? null,
    groupId: draft?.groupId ?? null,
    playedAt: toLocalInput(now),
    minutes: null,
    isCoop: false,
    coopWon: null,
    difficulty: '',
    notes: '',
    visibility: draft?.groupId ? 'group' : 'friends',
    players: players
      .slice(0, SESSION_PLAYERS_MAX)
      .map(({ id, name, isGuest, result }) => ({
        ...makeRow({ profileId: isGuest ? null : id, name }, id),
        ...(result && { ...result, isWinner: result.rank === 1 }),
      })),
  };
}

const toRow = (player: SessionPlayer): PlayerRow => ({
  key: player.id,
  profileId: player.profile_id,
  name: player.name,
  isWinner: player.is_winner,
  rank: player.rank,
  score: player.score,
  role: player.faction_or_role ?? '',
  fun: player.fun_rating,
  weight: player.perceived_weight,
});

export const fromSession = (session: PlaySession): PlayFields => ({
  game: session.game,
  groupId: session.group_id,
  playedAt: toLocalInput(new Date(session.played_at)),
  minutes: session.duration_actual_min,
  isCoop: session.is_coop,
  coopWon: session.coop_won,
  difficulty: session.difficulty_level ?? '',
  notes: session.notes ?? '',
  visibility: session.visibility,
  players: session.participants.map(toRow),
});

/**
 * People from a room whom I do not know go by their name: the server only accepts my friends and
 * the people of my groups.
 */
export const nameStrangers = (
  players: readonly PlayerRow[],
  knownIds: ReadonlySet<string>,
): PlayerRow[] =>
  players.map((player) =>
    player.profileId === null || knownIds.has(player.profileId)
      ? player
      : { ...player, profileId: null },
  );

/** Places by points, the highest first unless fewer is better. Equal points share the place. */
export function rankByScore(players: readonly PlayerRow[], lowestWins = false): PlayerRow[] {
  const isBetter = (one: number, other: number) => (lowestWins ? one < other : one > other);
  return players.map((player) => {
    if (player.score === null) return { ...player, rank: null, isWinner: false };
    const { score } = player;
    const rank = 1 + players.filter((other) => other.score !== null && isBetter(other.score, score)).length;
    return { ...player, rank, isWinner: rank === 1 };
  });
}

/** Those of the last match who are not here yet, as they were named then. */
export function lastCompany(sessions: readonly PlaySession[], players: readonly PlayerRow[]): PlayerRow[] {
  const keyOf = (id: string | null, name: string) => id ?? name.trim().toLowerCase();
  const present = new Set(players.map(({ profileId, name }) => keyOf(profileId, name)));
  return (sessions[0]?.participants ?? [])
    .filter(({ profile_id, name }) => !present.has(keyOf(profile_id, name)))
    .map(({ profile_id, name }) => makeRow({ profileId: profile_id, name }));
}

/** Adds the people who are missing, or takes them all out when nobody is. */
export function togglePeople(
  players: readonly PlayerRow[],
  people: readonly { id: string; name: string }[],
): PlayerRow[] {
  const present = new Set(players.map(({ profileId }) => profileId));
  const missing = people.filter(({ id }) => !present.has(id));
  if (missing.length === 0) {
    const leaving = new Set<string | null>(people.map(({ id }) => id));
    return players.filter(({ profileId }) => !leaving.has(profileId));
  }
  return [...players, ...missing.map(({ id, name }) => makeRow({ profileId: id, name }))];
}

const orNull = (text: string): string | null => text.trim() || null;

/** What goes to the server. Says in words what is missing. */
export function toInput(clientId: string, fields: PlayFields, now: Date): PlaySessionInput {
  const { game, players, isCoop } = fields;
  if (!game) throw new UserError('Elige a qué habéis jugado.');
  if (players.length === 0) throw new UserError('Añade al menos a una persona.');
  if (players.length > SESSION_PLAYERS_MAX) {
    throw new UserError(`En una partida caben ${SESSION_PLAYERS_MAX} personas.`);
  }
  const playedAt = new Date(fields.playedAt);
  if (Number.isNaN(playedAt.getTime())) throw new UserError('Indica qué día jugasteis.');
  // The control has no seconds, so «now» may be up to a minute ahead.
  if (playedAt.getTime() > now.getTime() + 60_000) {
    throw new UserError('Esa fecha todavía no ha llegado.');
  }
  const parsed = playSessionInputSchema.safeParse({
    client_id: clientId,
    game_id: game.id,
    group_id: fields.groupId,
    played_at: playedAt.toISOString(),
    duration_actual_min: fields.minutes,
    difficulty_level: isCoop ? orNull(fields.difficulty) : null,
    is_coop: isCoop,
    coop_won: isCoop ? fields.coopWon : null,
    notes: orNull(fields.notes),
    visibility: fields.visibility === 'group' && !fields.groupId ? 'friends' : fields.visibility,
    participants: players.map((player) => ({
      profile_id: player.profileId,
      guest_name: player.profileId === null ? player.name : null,
      rank: isCoop ? null : player.rank,
      score: player.score,
      is_winner: !isCoop && player.isWinner,
      faction_or_role: orNull(player.role),
      fun_rating: player.fun,
      perceived_weight: player.weight,
    })),
  });
  if (parsed.success) return parsed.data;
  const field = parsed.error.issues[0]?.path.join(' ') ?? '';
  if (field.includes('duration')) throw new UserError('La duración tiene que estar entre 1 minuto y 24 horas.');
  if (field.includes('rank')) throw new UserError('Los puestos son números enteros a partir de 1.');
  throw new UserError('Hay algún dato que no es válido. Revisa los nombres, los puestos y los puntos.');
}
