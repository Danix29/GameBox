import { z } from 'zod';
import { achievementMetricsSchema, achievementSchema } from './achievements.ts';
import { borrowRequestSchema } from './loans.ts';

export const NOTIFICATION_KINDS = [
  'friend_request',
  'tinder_invite',
  'tinder_match',
  'borrow_request',
  'borrow_update',
  'borrow_due',
  'achievement',
  'session_logged',
] as const;
export const PUSH_CATEGORIES = ['tinder', 'borrows', 'friends', 'achievements'] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

/** Which preference decides whether a notice also reaches the phone. */
export const PUSH_CATEGORY_OF: Readonly<Record<NotificationKind, PushCategory>> = {
  friend_request: 'friends',
  session_logged: 'friends',
  tinder_invite: 'tinder',
  tinder_match: 'tinder',
  borrow_request: 'borrows',
  borrow_update: 'borrows',
  borrow_due: 'borrows',
  achievement: 'achievements',
};

export const pushPrefsSchema = z.strictObject({
  tinder: z.boolean(),
  borrows: z.boolean(),
  friends: z.boolean(),
  achievements: z.boolean(),
});
export type PushPrefs = z.infer<typeof pushPrefsSchema>;
export const DEFAULT_PUSH_PREFS: Readonly<PushPrefs> = {
  tinder: true,
  borrows: true,
  friends: true,
  achievements: true,
};

const countSchema = z.number().int().min(0);
const timestampSchema = z.iso.datetime({ offset: true });

export const notificationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(NOTIFICATION_KINDS),
  title: z.string(),
  body: z.string(),
  payload: z.record(z.string(), z.unknown()),
  read_at: timestampSchema.nullable(),
  created_at: timestampSchema,
});

export const playerRatingSchema = z.object({
  profile_id: z.uuid(),
  game_id: z.uuid(),
  elo: z.number().int(),
  games_played: countSchema,
  wins: countSchema,
  coop_played: countSchema,
  coop_wins: countSchema,
  current_win_streak: countSchema,
  best_win_streak: countSchema,
  updated_at: timestampSchema,
});

export const unlockedAchievementSchema = z.object({
  achievement_id: z.uuid(),
  unlocked_at: timestampSchema,
  source_session_id: z.uuid().nullable(),
});

/** Result of get_activity(). */
export const activitySchema = z.object({
  ratings: z.array(playerRatingSchema),
  metrics: achievementMetricsSchema,
  achievements: z.array(achievementSchema),
  unlocked: z.array(unlockedAchievementSchema),
  borrow_requests: z.array(borrowRequestSchema),
  notifications: z.array(notificationSchema),
});

export type AppNotification = z.infer<typeof notificationSchema>;
export type PlayerRating = z.infer<typeof playerRatingSchema>;
export type UnlockedAchievement = z.infer<typeof unlockedAchievementSchema>;
export type Activity = z.infer<typeof activitySchema>;
