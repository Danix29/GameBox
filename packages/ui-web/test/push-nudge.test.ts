import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPushNudge, NOTIFYING } from '../src/lib/push-nudge.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('asks at once, once more for the rest of a burst, and never for calls that notify nobody', async () => {
  const dispatch = vi.fn(() => Promise.resolve());
  const nudge = createPushNudge(dispatch, 100);
  nudge('get_activity');
  await vi.advanceTimersByTimeAsync(200);
  expect(dispatch).not.toHaveBeenCalled();
  nudge('request_borrow');
  expect(dispatch).toHaveBeenCalledOnce();
  nudge('log_play_session');
  nudge('log_play_session');
  expect(dispatch).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(500);
  expect(dispatch).toHaveBeenCalledTimes(2);
});

it('forgets a failure: the notice is still in the inbox', async () => {
  const dispatch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
  const nudge = createPushNudge(dispatch, 100);
  nudge('request_borrow');
  await vi.advanceTimersByTimeAsync(200);
  nudge('request_borrow');
  await vi.advanceTimersByTimeAsync(200);
  expect(dispatch).toHaveBeenCalledTimes(2);
});

it('listens to calls that exist, including every one that can end a room with a match', () => {
  const migrations = Object.values(
    import.meta.glob<string>('../../../supabase/migrations/*.sql', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).join('\n');
  expect([...NOTIFYING].filter((name) => !migrations.includes(`function public.${name}(`))).toEqual([]);
  for (const name of ['cast_tinder_vote', 'publish_tinder_deck', 'resolve_tinder_tiebreak']) {
    expect(NOTIFYING).toContain(name);
  }
});
