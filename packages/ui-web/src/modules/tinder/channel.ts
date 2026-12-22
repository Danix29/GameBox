import { supabase } from '../../lib/supabase.ts';

export interface RoomListener {
  /** Something in the room changed: people, filters, deck or result. */
  onroom: () => void;
  /** Someone voted. */
  onprogress: () => void;
  /** Participants with the room open right now. */
  onpresence: (participantIds: string[]) => void;
  /** True after every (re)connection: whatever happened meanwhile was missed. */
  onconnection: (isConnected: boolean) => void;
}

/**
 * Listens to the private channel of a room, which the database feeds. Messages carry no data:
 * they only say that there is something to read. Returns how to stop.
 */
export function listenToRoom(
  roomId: string,
  participantId: string,
  listener: RoomListener,
): () => void {
  const client = supabase();
  const channel = client.channel(`tinder:${roomId}`, {
    config: { private: true, presence: { key: participantId } },
  });
  let isOpen = true;

  channel
    .on('broadcast', { event: 'room' }, () => isOpen && listener.onroom())
    .on('broadcast', { event: 'progress' }, () => isOpen && listener.onprogress())
    .on('presence', { event: 'sync' }, () => {
      if (isOpen) listener.onpresence(Object.keys(channel.presenceState()));
    });

  void client.realtime
    .setAuth()
    .catch((error: unknown) => console.warn('Realtime without a fresh token', error))
    .then(() => {
      if (!isOpen) return;
      channel.subscribe((status) => {
        if (!isOpen) return;
        const isConnected = status === 'SUBSCRIBED';
        listener.onconnection(isConnected);
        if (isConnected) void channel.track({});
      });
    });

  return () => {
    isOpen = false;
    void client.removeChannel(channel);
  };
}
