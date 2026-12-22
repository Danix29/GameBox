import { supabase } from '../supabase.ts';

/**
 * Everything that phones tell each other. `room` comes from the server, and says to read again.
 * `sheet` asks whoever draws for what they have drawn so far.
 */
export const TABLE_EVENTS = ['room', 'state', 'action', 'hello', 'sheet', 'stroke', 'undo', 'clear'] as const;
export type TableEvent = (typeof TABLE_EVENTS)[number];

export interface TableListener {
  onmessage: (event: TableEvent, payload: unknown) => void;
  /** Members with the room open right now. */
  onpresence: (memberIds: string[]) => void;
  /** True after every (re)connection: whatever happened meanwhile was missed. */
  onconnection: (isConnected: boolean) => void;
}

export interface TableChannel {
  /** Lost without a connection: nothing goes through the database. */
  send: (event: TableEvent, payload: Record<string, unknown>) => void;
  close: () => void;
}

/** The private channel of a room. Its name changes when someone leaves, so they stop hearing it. */
export function joinTable(
  { id, channel_epoch }: { id: string; channel_epoch: number },
  memberId: string,
  listener: TableListener,
): TableChannel {
  const client = supabase();
  const channel = client.channel(`table:${id}:${channel_epoch}`, {
    config: { private: true, presence: { key: memberId }, broadcast: { self: false } },
  });
  let isOpen = true;
  let isConnected = false;

  for (const event of TABLE_EVENTS) {
    channel.on('broadcast', { event }, ({ payload }: { payload?: unknown }) => {
      if (isOpen) listener.onmessage(event, payload);
    });
  }
  channel.on('presence', { event: 'sync' }, () => {
    if (isOpen) listener.onpresence(Object.keys(channel.presenceState()));
  });

  void client.realtime
    .setAuth()
    .catch((error: unknown) => console.warn('Realtime without a fresh token', error))
    .then(() => {
      if (!isOpen) return;
      channel.subscribe((status) => {
        if (!isOpen) return;
        isConnected = status === 'SUBSCRIBED';
        listener.onconnection(isConnected);
        if (isConnected) void channel.track({});
      });
    });

  return {
    // Without the check the library would send it by HTTP, one request for each stroke.
    send: (event, payload) => {
      if (isOpen && isConnected) void channel.send({ type: 'broadcast', event, payload });
    },
    close: () => {
      isOpen = false;
      void client.removeChannel(channel);
    },
  };
}
