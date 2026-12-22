import { REQUEST_TIMEOUT_MS, type DispatchDeps, type DispatchEnv } from './env.ts';
import { buildPushRequest, type PushTarget, type VapidKeys } from './web-push.ts';

const BATCH_SIZE = 100;
const PARALLEL_SENDS = 20;

/** Which preference rules each kind. Same table as PUSH_CATEGORY_OF in packages/core. */
export const CATEGORY_OF: Readonly<Record<string, string>> = {
  friend_request: 'friends',
  session_logged: 'friends',
  tinder_invite: 'tinder',
  tinder_match: 'tinder',
  borrow_request: 'borrows',
  borrow_update: 'borrows',
  borrow_due: 'borrows',
  achievement: 'achievements',
};

export interface PushDevice extends PushTarget {
  id: string;
  prefs: Record<string, unknown>;
}

/** Row of claim_push_notifications(). */
export interface PendingNotice {
  id: string;
  kind: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  subscriptions: PushDevice[];
}

export interface DispatchSummary {
  sent: number;
  expired: number;
  retried: number;
}

type Outcome = 'sent' | 'expired' | 'retry' | 'refused';

/** Anything but an explicit no is a yes: a new category reaches everybody until they say so. */
export const wantsNotice = ({ prefs }: Pick<PushDevice, 'prefs'>, kind: string): boolean => {
  const category = CATEGORY_OF[kind];
  return category !== undefined && prefs[category] !== false;
};

async function callDatabase(
  name: string,
  args: object,
  env: DispatchEnv,
  deps: DispatchDeps,
): Promise<unknown> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const response = await deps.fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.status === 204 ? null : response.json();
}

async function send(
  device: PushDevice,
  message: string,
  keys: VapidKeys,
  deps: DispatchDeps,
): Promise<Outcome> {
  try {
    const request = await buildPushRequest(device, message, keys, deps.now());
    const { ok, status } = await deps.fetch(request, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (ok) return 'sent';
    if (status === 404 || status === 410) return 'expired';
    // Never the address: it is enough to write to that device.
    deps.log('push_failed', { status, service: new URL(device.endpoint).hostname });
    return status === 429 || status >= 500 ? 'retry' : 'refused';
  } catch (error) {
    if (error instanceof Error && error.message === 'invalid_endpoint') {
      deps.log('push_failed', { error: 'invalid_endpoint' });
      return 'refused';
    }
    deps.log('push_failed', { error: error instanceof Error ? error.name : 'unknown' });
    return 'retry';
  }
}

/** Without the id of whoever caused it: the service worker has no use for it. */
const writeMessage = ({ id, kind, title, body, payload }: PendingNotice): string =>
  JSON.stringify({
    id,
    kind,
    title,
    body,
    payload: Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'actor_id')),
  });

/** Sends what is pending in every inbox and writes down how it went. O(notices × devices). */
export async function dispatchPending(
  env: DispatchEnv,
  keys: VapidKeys,
  deps: DispatchDeps,
): Promise<DispatchSummary> {
  const notices = (await callDatabase(
    'claim_push_notifications',
    { batch_size: BATCH_SIZE },
    env,
    deps,
  )) as PendingNotice[];

  const jobs = notices.flatMap((notice) =>
    notice.subscriptions
      .filter((device) => wantsNotice(device, notice.kind))
      .map((device) => ({ notice, device })),
  );
  const outcomes = new Map<string, Set<Outcome>>();
  const expired = new Set<string>();
  let sent = 0;
  for (let start = 0; start < jobs.length; start += PARALLEL_SENDS) {
    await Promise.all(
      jobs.slice(start, start + PARALLEL_SENDS).map(async ({ notice, device }) => {
        const outcome = expired.has(device.id)
          ? 'expired'
          : await send(device, writeMessage(notice), keys, deps);
        if (outcome === 'expired') expired.add(device.id);
        if (outcome === 'sent') sent += 1;
        outcomes.set(notice.id, (outcomes.get(notice.id) ?? new Set()).add(outcome));
      }),
    );
  }

  // If it reached one device, trying again would repeat it there.
  const retry = [...outcomes]
    .filter(([, results]) => results.has('retry') && !results.has('sent'))
    .map(([id]) => id);
  if (expired.size > 0 || retry.length > 0) {
    await callDatabase(
      'settle_push_notifications',
      { expired_subscription_ids: [...expired], retry_ids: retry },
      env,
      deps,
    );
  }
  return { sent, expired: expired.size, retried: retry.length };
}
