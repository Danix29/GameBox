import { roomCodeSchema } from '@gamebox/core';
import { BUILTIN_SLUGS } from '@gamebox/core/constants';
import { CODENAMES_COLORS, CODENAMES_TEAMS, secretSchema } from '@gamebox/core/party/secrets';
import { packCardSchema, type PackCard, type PackTier } from '@gamebox/core/party/types';
import { z } from 'zod';
import { check, rpc } from '../supabase.ts';

export const LIVE_TOOLS = ['dice', 'score', 'counters', 'clock'] as const;
export const LIVE_GAMES = [...LIVE_TOOLS, ...BUILTIN_SLUGS] as const;
export type LiveGame = (typeof LIVE_GAMES)[number];

const idSchema = z.uuid();
/** What the server lets everyone see of a round. Each game fills in its part. */
const publicStateSchema = z.object({
  starter_id: idSchema.optional(),
  culprits: z.number().int().optional(),
  places: z.array(z.string()).optional(),
  words: z.array(z.string()).optional(),
  starts: z.enum(CODENAMES_TEAMS).optional(),
  revealed: z.array(z.enum(CODENAMES_COLORS).nullable()).optional(),
  red: z.array(idSchema).optional(),
  blue: z.array(idSchema).optional(),
});
export const liveViewSchema = z.object({
  room: z.object({
    id: idSchema,
    code: roomCodeSchema,
    group_id: idSchema.nullable(),
    game: z.enum(LIVE_GAMES),
    round: z.number().int().min(0),
    channel_epoch: z.number().int().min(0),
    public_state: publicStateSchema,
    is_revealed: z.boolean(),
    expires_at: z.iso.datetime({ offset: true }),
  }),
  group_name: z.string().nullable(),
  is_host: z.boolean(),
  has_minor: z.boolean(),
  my_member_id: idSchema,
  my_secret: secretSchema.nullable(),
  members: z.array(z.object({ id: idSchema, name: z.string(), is_host: z.boolean(), plays: z.boolean() })),
  secrets: z.record(z.string(), secretSchema).nullable(),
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
