import {
  achievementMetricsSchema,
  type Achievement,
  type AchievementMetrics,
  type AppNotification,
  type BorrowRequest,
  type PlayerRating,
  type UnlockedAchievement,
} from '@gamebox/core';
import { liveQuery } from 'dexie';
import { db } from './db.ts';
import { shareView } from './shared-view.ts';

async function readMetrics(): Promise<Partial<AchievementMetrics>> {
  const stored = await db.meta.get('metrics');
  return achievementMetricsSchema.safeParse(JSON.parse(stored?.value ?? '{}')).data ?? {};
}

const newestFirst = <T extends { created_at: string }>(rows: readonly T[]): T[] =>
  rows
    .map((row) => ({ row, at: Date.parse(row.created_at) }))
    .sort((a, b) => b.at - a.at)
    .map(({ row }) => row);

const onError = (error: unknown) => console.error(error);

/** Live view of ratings, achievements, loans and notices on this device. */
class ActivityView {
  ratings = $state.raw<readonly PlayerRating[]>([]);
  metrics = $state.raw<Partial<AchievementMetrics>>({});
  achievements = $state.raw<readonly Achievement[]>([]);
  unlocked = $state.raw<readonly UnlockedAchievement[]>([]);
  /** Null until they have been read. */
  loans = $state.raw<readonly BorrowRequest[] | null>(null);
  notices = $state.raw<readonly AppNotification[]>([]);

  /** Only the notices, which are always on the screen. */
  readonly connectNotices = shareView(() => {
    const subscription = liveQuery(() => db.notification_inbox.toArray()).subscribe(
      (rows) => (this.notices = newestFirst(rows)),
      onError,
    );
    return () => subscription.unsubscribe();
  });

  /** Call from an effect: returns the function that stops listening. */
  readonly connect = shareView(() => {
    const subscriptions = [
      liveQuery(() => db.player_ratings.toArray()).subscribe((rows) => (this.ratings = rows), onError),
      liveQuery(readMetrics).subscribe((metrics) => (this.metrics = metrics), onError),
      liveQuery(() => db.achievements.toArray()).subscribe(
        (rows) => (this.achievements = rows),
        onError,
      ),
      liveQuery(() => db.user_achievements.toArray()).subscribe(
        (rows) => (this.unlocked = rows),
        onError,
      ),
      liveQuery(() => db.borrow_requests.toArray()).subscribe(
        (rows) => (this.loans = newestFirst(rows)),
        onError,
      ),
    ];
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  });
}

export const activity = new ActivityView();
