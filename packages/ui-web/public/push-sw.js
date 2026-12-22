// Added to the generated service worker with importScripts: shows Web Push notices.
(() => {
  const TINDER = ['tinder_invite', 'tinder_match'];
  const LOANS = ['borrow_request', 'borrow_update', 'borrow_due'];

  // Same as src/lib/notice-link.ts.
  function noticeHash(kind, payload) {
    if (kind === 'friend_request') return '#/grupos';
    if (TINDER.includes(kind)) {
      return /^[0-9a-f-]{36}$/.test(payload?.room_id) ? `#/tinder?id=${payload.room_id}` : '#/tinder';
    }
    if (LOANS.includes(kind)) return '#/partidas?ver=prestamos';
    if (kind === 'achievement') return '#/partidas?ver=logros';
    return '#/partidas?ver=historial';
  }

  function readNotice(data) {
    try {
      return data?.json() ?? {};
    } catch {
      return {};
    }
  }

  self.addEventListener('push', (event) => {
    const { id, kind, title, body, payload } = readNotice(event.data);
    // Browsers require every push to show something.
    event.waitUntil(
      self.registration.showNotification(String(title || 'GameBox'), {
        body: String(body || 'Tienes avisos nuevos.'),
        icon: `${self.registration.scope}icon-192.png`,
        lang: 'es',
        tag: id,
        data: { hash: noticeHash(kind, payload) },
      }),
    );
  });

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = `${self.registration.scope}${event.notification.data?.hash ?? ''}`;
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
        const [open] = windows;
        if (!open) return self.clients.openWindow(url);
        return open.focus().then((client) => client.navigate(url));
      }),
    );
  });
})();
