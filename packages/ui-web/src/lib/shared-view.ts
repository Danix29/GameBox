/** Going from one section to another takes less than this, and nothing has to be read again. */
const LINGER_MS = 60_000;

/**
 * One reading of the database for every screen that asks for it. It goes on for a while after the
 * last one leaves, because the next section usually needs the same. Returns `connect`, to be
 * called from an effect, which gives back how to leave.
 */
export function shareView(start: () => () => void, lingerMs = LINGER_MS): () => () => void {
  let users = 0;
  let stop: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  return () => {
    users += 1;
    clearTimeout(timer);
    stop ??= start();
    let isIn = true;
    return () => {
      if (!isIn) return;
      isIn = false;
      users -= 1;
      if (users > 0) return;
      timer = setTimeout(() => {
        stop?.();
        stop = undefined;
      }, lingerMs);
    };
  };
}
