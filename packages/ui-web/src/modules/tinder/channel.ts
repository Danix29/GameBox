import { openChannel } from '../../lib/channel.ts';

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
export const listenToRoom = (roomId: string, participantId: string, listener: RoomListener): (() => void) =>
  openChannel(`tinder:${roomId}`, {
    events: ['room', 'progress'],
    onevent: (event) => (event === 'room' ? listener.onroom() : listener.onprogress()),
    onconnection: listener.onconnection,
    presence: { key: participantId, onchange: listener.onpresence },
  }).close;
