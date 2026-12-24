import {
  roomCodeSchema,
  tinderPoolSchema,
  tinderProgressSchema,
  tinderRoomSummarySchema,
  tinderRoomViewSchema,
  tinderVoteResultSchema,
  type AgeTier,
  type TinderFilterPatch,
  type TinderVoteKind,
} from '@gamebox/core';
import * as z from 'zod/mini';
import { networkFirst } from '../../lib/cache.ts';
import { check, rpc } from '../../lib/supabase.ts';

export interface RoomSettings {
  libraryProfileIds: string[];
  libraryGroupIds: string[];
  filters: TinderFilterPatch;
  thresholdPct: number;
  vetoes: number;
  guests: { name: string; age_tier: AgeTier; experience_level: number | null }[];
}

export interface NewRoom extends RoomSettings {
  mode: 'live' | 'async';
  groupId: string | null;
  closesAt: Date | null;
}

export const toCloseTime = (days: number, now: number) => new Date(now + days * 86_400_000);

const settingsArgs = (settings: RoomSettings) => ({
  library_profile_ids: settings.libraryProfileIds,
  library_group_ids: settings.libraryGroupIds,
  filters: settings.filters,
  threshold_pct: settings.thresholdPct,
  vetoes: settings.vetoes,
  guests: settings.guests,
});

export const createRoom = async (room: NewRoom): Promise<string> =>
  z.uuid().parse(
    await rpc('create_tinder_room', {
      room_mode: room.mode,
      target_group_id: room.groupId,
      closes_at: room.closesAt?.toISOString() ?? null,
      ...settingsArgs(room),
    }),
  );

export const updateRoom = (id: string, settings: RoomSettings) =>
  rpc('update_tinder_room', { room_id: id, ...settingsArgs(settings) });

export const joinRoom = async (code: string): Promise<string> =>
  z.uuid().parse(
    await rpc('join_tinder_room', {
      code: check(roomCodeSchema, code, 'El código tiene 10 letras y números. Revisa que esté completo.'),
    }),
  );

export const listRooms = () =>
  networkFirst('tinder-rooms', z.array(tinderRoomSummarySchema), () => rpc('list_my_tinder_rooms'));

export const getRoom = async (id: string) =>
  tinderRoomViewSchema.parse(await rpc('get_tinder_room', { room_id: id }));

export const getPool = async (id: string) =>
  tinderPoolSchema.parse(await rpc('get_tinder_room_pool', { room_id: id }));

export const getProgress = async (id: string) =>
  tinderProgressSchema.parse(await rpc('get_tinder_room_progress', { room_id: id }));

export const startRoom = (id: string) => rpc('start_tinder_room', { room_id: id });

/** Also used by the host to take someone out. */
export const removeParticipant = (participantId: string) =>
  rpc('remove_tinder_participant', { participant_id: participantId });

export const publishDeck = (id: string, deckVersion: number, gameIds: string[]) =>
  rpc('publish_tinder_deck', { room_id: id, deck_version: deckVersion, game_ids: gameIds });

export const castVote = async (id: string, gameId: string, vote: TinderVoteKind) =>
  tinderVoteResultSchema.parse(await rpc('cast_tinder_vote', { room_id: id, game_id: gameId, vote }));

export const proposeFilters = (id: string, patch: TinderFilterPatch, summary: string) =>
  rpc('propose_tinder_filter_change', { room_id: id, patch, summary });

export const voteProposal = (proposalId: string, approve: boolean) =>
  rpc('vote_tinder_filter_proposal', { proposal_id: proposalId, approve });

export const closeVoting = (id: string) => rpc('close_tinder_voting', { room_id: id });

export const relaxFilters = (id: string, patch: TinderFilterPatch) =>
  rpc('relax_tinder_filters', { room_id: id, patch });

export const chooseWinner = (id: string, gameId: string) =>
  rpc('resolve_tinder_tiebreak', { room_id: id, game_id: gameId });
