import { roomCodeSchema } from '@gamebox/core';
import { BUILTIN_SLUGS } from '@gamebox/core/constants';
import { CODENAMES_COLORS, CODENAMES_TEAMS, secretSchema } from '@gamebox/core/party/secrets';
import { packCardSchema, type PackCard, type PackTier } from '@gamebox/core/party/types';
import * as z from 'zod/mini';
import { check, rpc } from '../supabase.ts';

export const LIVE_TOOLS = ['dice', 'score', 'counters', 'clock'] as const;
export const LIVE_GAMES = [...LIVE_TOOLS, ...BUILTIN_SLUGS] as const;
export type LiveGame = (typeof LIVE_GAMES)[number];

const idSchema = z.uuid();
/** What the server lets everyone see of a round. Each game fills in its part. */
const publicStateSchema = z.object({
  starter_id: z.optional(idSchema),
  culprits: z.optional(z.int()),
  places: z.optional(z.array(z.string())),
  words: z.optional(z.array(z.string())),
  starts: z.optional(z.enum(CODENAMES_TEAMS)),
  revealed: z.optional(z.array(z.nullable(z.enum(CODENAMES_COLORS)))),
  red: z.optional(z.array(idSchema)),
  blue: z.optional(z.array(idSchema)),
});
export const liveViewSchema = z.object({
  room: z.object({
    id: idSchema,
    code: roomCodeSchema,
    group_id: z.nullable(idSchema),
    game: z.enum(LIVE_GAMES),
    round: z.int().check(z.gte(0)),
    channel_epoch: z.int().check(z.gte(0)),
    public_state: publicStateSchema,
    is_revealed: z.boolean(),
    expires_at: z.iso.datetime({ offset: true }),
  }),
  group_name: z.nullable(z.string()),
  is_host: z.boolean(),
  has_minor: z.boolean(),
  my_member_id: idSchema,
  my_secret: z.nullable(secretSchema),
  members: z.array(z.object({ id: idSchema, name: z.string(), is_host: z.boolean(), plays: z.boolean() })),
  secrets: z.nullable(z.record(z.string(), secretSchema)),
});
export type LiveView = z.infer<typeof liveViewSchema>;

export const createLiveTable = async (game: LiveGame, groupId: string | null) =>
  idSchema.parse(await rpc('create_live_table', { game, target_group_id: groupId }));

export const joinLiveTable = async (code: string) =>
  idSchema.parse(
    await rpc('join_live_table', {
      code: check(roomCodeSchema, code.trim().toUpperCase(), 'El código tiene 10 letras y números. Revisa que esté completo.'),
    }),
  );

export const getLiveTable = async (roomId: string) =>
  liveViewSchema.parse(await rpc('get_live_table', { room_id: roomId }));

export const removeMember = (memberId: string) => rpc('remove_live_table_member', { member_id: memberId });

export interface RoundSetup {
  tier: PackTier;
  cards: readonly PackCard[];
  options?: { impostors?: number; showsHint?: boolean; red?: string[]; blue?: string[] };
}
export const dealRound = (roomId: string, setup: RoundSetup) =>
  rpc('deal_table_round', { room_id: roomId, setup });
export const drawCard = async (roomId: string) =>
  packCardSchema.parse(await rpc('draw_table_card', { room_id: roomId }));
export const revealCard = async (roomId: string, index: number) =>
  z.enum(CODENAMES_COLORS).parse(await rpc('reveal_table_card', { room_id: roomId, card_index: index }));
export const revealRound = (roomId: string) => rpc('reveal_table_round', { room_id: roomId });
