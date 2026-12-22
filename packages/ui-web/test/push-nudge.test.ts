import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPushNudge } from '../src/lib/push-nudge.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('asks once for a burst of calls that notify someone, and never for the rest', async () => {
  const dispatch = vi.fn(() => Promise.resolve());
  const nudge = createPushNudge(dispatch, 100);
  nudge('get_activity');
  await vi.advanceTimersByTimeAsync(200);
  expect(dispatch).not.toHaveBeenCalled();
  nudge('request_borrow');
  nudge('log_play_session');
  await vi.advanceTimersByTimeAsync(200);
  expect(dispatch).toHaveBeenCalledOnce();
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
