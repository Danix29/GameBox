/** Calls after which someone else may have a notice waiting. */
export const NOTIFYING: ReadonlySet<string> = new Set([
  'request_friendship',
  'accept_friendship',
  'create_tinder_room',
  'cast_tinder_vote',
  'publish_tinder_deck',
  'resolve_tinder_tiebreak',
  'request_borrow',
  'transition_borrow_request',
  'log_play_session',
]);
const WAIT_MS = 1500;

/**
 * Asks the server to send what is pending: at once, because the app may be closed right after, and
 * once more for whatever else happens in the meantime. Nobody waits for the answer: a notice that
 * does not go out now stays in the inbox and goes with the next one.
 */
export function createPushNudge(dispatch: () => Promise<unknown>, wait = WAIT_MS) {
  let isWaiting = false;
  let hasMore = false;
  const send = (): void => {
    hasMore = false;
    isWaiting = true;
    void dispatch().catch(() => undefined);
    setTimeout(() => {
      isWaiting = false;
      if (hasMore) send();
    }, wait);
  };
  return (rpcName: string): void => {
    if (!NOTIFYING.has(rpcName)) return;
    if (isWaiting) hasMore = true;
    else send();
  };
}
