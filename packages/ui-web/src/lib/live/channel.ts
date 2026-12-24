import { openChannel, type Channel } from '../channel.ts';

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

export type TableChannel = Channel<TableEvent>;

/** The private channel of a room. Its name changes when someone leaves, so they stop hearing it. */
export const joinTable = (
  { id, channel_epoch }: { id: string; channel_epoch: number },
  memberId: string,
  listener: TableListener,
): TableChannel =>
  openChannel(`table:${id}:${channel_epoch}`, {
    events: TABLE_EVENTS,
    onevent: listener.onmessage,
    onconnection: listener.onconnection,
    presence: { key: memberId, onchange: listener.onpresence },
  });
