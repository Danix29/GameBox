/** Calls after which someone else may have a notice waiting. */
const NOTIFYING: ReadonlySet<string> = new Set([
  'request_friendship',
  'accept_friendship',
  'create_tinder_room',
  'cast_tinder_vote',
  'choose_tinder_winner',
  'request_borrow',
  'transition_borrow_request',
  'log_play_session',
]);
const WAIT_MS = 1500;

/**
 * Asks the server to send what is pending, once for each burst of calls and without waiting for
 * the answer: a notice that does not go out now stays in the inbox and goes with the next one.
 */
export function createPushNudge(dispatch: () => Promise<unknown>, wait = WAIT_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (rpcName: string): void => {
    if (!NOTIFYING.has(rpcName)) return;
    clearTimeout(timer);
    timer = setTimeout(() => void dispatch().catch(() => undefined), wait);
  };
}
