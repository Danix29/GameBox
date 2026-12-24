import { openChannel } from './channel.ts';
import { whenIdle } from './idle.ts';

/**
 * Listens to my private channel, which the database feeds. Messages carry no data: they only say
 * that there is something to read. `onconnected` runs after every (re)connection. Returns how to stop.
 */
export function listenToInbox(profileId: string, onchange: () => void, onconnected: () => void): () => void {
  let isOpen = true;
  let close = () => {};
  // Notices can wait for the library to be on the screen.
  void whenIdle().then(() => {
    if (!isOpen) return;
    ({ close } = openChannel(`inbox:${profileId}`, {
      events: ['inbox'],
      onevent: onchange,
      onconnection: (isConnected) => isConnected && onconnected(),
    }));
  });
  return () => {
    isOpen = false;
    close();
  };
}
