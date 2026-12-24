import {
  activitySchema,
  loggedSessionSchema,
  playHistorySchema,
  type AchievementInput,
  type BorrowStatus,
} from '@gamebox/core';
import * as z from 'zod/mini';
import type { PlaysRemote } from './plays-db.ts';
import { rpc } from './supabase.ts';

export const playsRemote: PlaysRemote = {
  log: async (payload) => loggedSessionSchema.parse(await rpc('log_play_session', { payload })),
  update: (session_id, payload) => rpc('update_play_session', { session_id, payload }),
  history: async (since) => playHistorySchema.parse(await rpc('get_play_history', { since })),
  activity: async () => activitySchema.parse(await rpc('get_activity')),
};

export const deletePlay = (sessionId: string) =>
  rpc('delete_play_session', { session_id: sessionId });

export const ratePlay = (sessionId: string, fun: number | null, weight: number | null) =>
  rpc('rate_play_session', { session_id: sessionId, fun_rating: fun, perceived_weight: weight });

// Loans ----------------------------------------------------------------------

export const requestBorrow = (itemId: string, dueDate: string | null, notes: string | null) =>
  rpc('request_borrow', { library_item_id: itemId, due_date: dueDate, notes });

export const moveBorrow = (requestId: string, status: BorrowStatus, dueDate: string | null = null) =>
  rpc('transition_borrow_request', {
    request_id: requestId,
    next_status: status,
    due_date: dueDate,
  });

// Achievements ---------------------------------------------------------------

export const createAchievement = async (payload: AchievementInput): Promise<string> =>
  z.uuid().parse(await rpc('create_achievement', { payload }));

export const deleteAchievement = (id: string) => rpc('delete_achievement', { achievement_id: id });

// Inbox ----------------------------------------------------------------------

/** Without ids, all of them. */
export const markRead = (ids: string[] | null = null) =>
  rpc('mark_notifications_read', { notification_ids: ids });

/** Also counts what does not come from a match, like the library. Returns the ones just won. */
export const evaluateAchievements = async (): Promise<string[]> =>
  z.array(z.uuid()).parse(await rpc('evaluate_my_achievements'));
