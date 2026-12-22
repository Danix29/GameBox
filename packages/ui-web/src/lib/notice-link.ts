import type { AppNotification } from '@gamebox/core';

/** Where a notice leads. `public/push-sw.js` repeats it for the ones that reach the phone. */
export function noticeHash({ kind, payload }: Pick<AppNotification, 'kind' | 'payload'>): string {
  switch (kind) {
    case 'friend_request':
      return '#/grupos';
    case 'tinder_invite':
    case 'tinder_match':
      return /^[0-9a-f-]{36}$/.test(String(payload['room_id']))
        ? `#/tinder?id=${String(payload['room_id'])}`
        : '#/tinder';
    case 'borrow_request':
    case 'borrow_update':
    case 'borrow_due':
      return '#/partidas?ver=prestamos';
    case 'achievement':
      return '#/partidas?ver=logros';
    case 'session_logged':
      return '#/partidas?ver=historial';
  }
}
