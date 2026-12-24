import { playFieldsSchema, type PlayFields } from './form.ts';

const keyOf = (profileId: string) => `gamebox:unfinished-play:${profileId}`;

/**
 * A match half written down. It lives as long as the tab: enough for a call, a wrong tap or a
 * reload, and not so much that last week's match comes back.
 */
export function readUnfinished(storage: Pick<Storage, 'getItem'>, profileId: string): PlayFields | null {
  try {
    return playFieldsSchema.safeParse(JSON.parse(storage.getItem(keyOf(profileId)) ?? 'null')).data ?? null;
  } catch {
    return null;
  }
}

export function keepUnfinished(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  profileId: string,
  fields: PlayFields | null,
): void {
  try {
    if (fields) storage.setItem(keyOf(profileId), JSON.stringify(fields));
    else storage.removeItem(keyOf(profileId));
  } catch {
    // Without storage the form works the same, only that leaving loses it.
  }
}
