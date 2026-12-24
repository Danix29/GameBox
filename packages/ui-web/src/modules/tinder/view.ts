import { roomCodeSchema } from '@gamebox/core';
import { webLink } from '../../lib/web-link.ts';

export const NEW_ROOM_MODES = ['live', 'async', 'local'] as const;
export type NewRoomMode = (typeof NEW_ROOM_MODES)[number];

export type TinderView =
  | { name: 'home'; code: string }
  | { name: 'new'; mode: NewRoomMode }
  | { name: 'room'; id: string }
  | { name: 'local' };

const BASE = '#/tinder';

/** The address decides what is on the screen, so going back and reloading just work. */
export function parseView(hash: string): TinderView {
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  const mode = NEW_ROOM_MODES.find((option) => option === query.get('nueva'));
  if (mode) return { name: 'new', mode };
  const id = query.get('id');
  if (id !== null && /^[0-9a-f-]{36}$/.test(id)) return { name: 'room', id };
  if (query.has('movil')) return { name: 'local' };
  return { name: 'home', code: roomCodeSchema.safeParse(query.get('sala')).data ?? '' };
}

export function viewHash(view: TinderView): string {
  switch (view.name) {
    case 'home':
      return view.code ? `${BASE}?sala=${view.code}` : BASE;
    case 'new':
      return `${BASE}?nueva=${view.mode}`;
    case 'room':
      return `${BASE}?id=${view.id}`;
    case 'local':
      return `${BASE}?movil=1`;
  }
}

export function openView(view: TinderView): void {
  location.hash = viewHash(view);
}

/** Opens the app with the code already typed. Joining still takes a tap. */
export const inviteLink = (code: string): string =>
  webLink(viewHash({ name: 'home', code }));
