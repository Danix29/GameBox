import type { RealtimeChannel } from '@supabase/realtime-js';
import { supabase } from './supabase.ts';

interface ChannelOptions<Event extends string> {
  events: readonly Event[];
  onevent: (event: Event, payload: unknown) => void;
  /** True after every (re)connection: whatever happened meanwhile was missed. */
  onconnection: (isConnected: boolean) => void;
  /** Who else is there right now. Each one shows up under their own key. */
  presence?: { key: string; onchange: (keys: string[]) => void };
}

export interface Channel<Event extends string> {
  /** Lost without a connection: nothing goes through the database. */
  send: (event: Event, payload: Record<string, unknown>) => void;
  close: () => void;
}

/** Joins a private channel. The code that speaks to it arrives with the first one. */
export function openChannel<Event extends string>(
  name: string,
  { events, onevent, onconnection, presence }: ChannelOptions<Event>,
): Channel<Event> {
  let isOpen = true;
  let isConnected = false;
  let channel: RealtimeChannel | undefined;
  let leave = () => {};

  const join = async () => {
    const client = await supabase().realtime();
    if (!isOpen) return;
    const joined = client.channel(name, {
      config: { private: true, ...(presence && { presence: { key: presence.key } }) },
    });
    channel = joined;
    leave = () => void client.removeChannel(joined);
    for (const event of events) {
      joined.on('broadcast', { event }, ({ payload }: { payload?: unknown }) => {
        if (isOpen) onevent(event, payload);
      });
    }
    if (presence) {
      joined.on('presence', { event: 'sync' }, () => {
        if (isOpen) presence.onchange(Object.keys(joined.presenceState()));
      });
    }
    await client.setAuth().catch((error: unknown) => console.warn('Realtime without a fresh token', error));
    if (!isOpen) return;
    joined.subscribe((status) => {
      if (!isOpen) return;
      isConnected = status === 'SUBSCRIBED';
      onconnection(isConnected);
      if (isConnected && presence) void joined.track({});
    });
  };
  const start = () =>
    void join().catch((error: unknown) => {
      // The code did not arrive. With the connection back it is asked for again.
      console.warn('Realtime is not available', error);
      if (isOpen) addEventListener('online', start, { once: true });
    });
  start();

  return {
    // Without the check the library would send it by HTTP, one request for each stroke.
    send: (event, payload) => {
      if (isOpen && isConnected) void channel?.send({ type: 'broadcast', event, payload });
    },
    close: () => {
      isOpen = false;
      if (typeof removeEventListener === 'function') removeEventListener('online', start);
      leave();
    },
  };
}
