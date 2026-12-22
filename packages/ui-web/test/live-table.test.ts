import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { rpc, supabase } from '../src/lib/supabase.ts';
import { LiveTable } from '../src/lib/live/table.svelte.ts';
import { ME, OTHER, uuid } from './fixtures.ts';

vi.mock('../src/lib/supabase.ts', async (original) => ({
  ...(await original<typeof import('../src/lib/supabase.ts')>()),
  supabase: vi.fn(),
  rpc: vi.fn(),
}));

const ROOM = uuid(0xd);
type Handler = (message: { payload?: unknown }) => void;
let handlers: Map<string, Handler>;
let onstatus: (status: string) => void;
const channel = {
  on: vi.fn((_: string, { event }: { event: string }, handler: Handler) => {
    handlers.set(event, handler);
    return channel;
  }),
  subscribe: vi.fn((callback: typeof onstatus) => (onstatus = callback)),
  track: vi.fn(() => Promise.resolve('ok')),
  send: vi.fn(() => Promise.resolve('ok')),
  presenceState: () => ({ [ME]: [{}] }),
};
const client = {
  channel: vi.fn(() => channel),
  removeChannel: vi.fn(() => Promise.resolve('ok')),
  realtime: { setAuth: vi.fn(() => Promise.resolve()) },
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const view = (channel_epoch = 0) => ({
  room: {
    id: ROOM, code: 'ABCDEFGH23', group_id: null, game: 'pictionary', round: 0, channel_epoch,
    public_state: { tier: 'kids' }, is_revealed: false, expires_at: '2026-12-23T00:00:00+00:00',
  },
  group_name: null, is_host: true, has_minor: false, my_member_id: ME, my_secret: null, secrets: null,
  members: [ME, OTHER].map((id) => ({ id, name: id.slice(-1), is_host: id === ME, plays: false })),
});

beforeEach(() => {
  handlers = new Map();
  vi.clearAllMocks();
  // Only these members of the client are used, and there is no page in these tests.
  vi.mocked(supabase).mockReturnValue(client as unknown as ReturnType<typeof supabase>);
  vi.mocked(rpc).mockResolvedValue(view());
  const target = { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible' };
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', target);
});

it('joins the private channel of the room and sends only once connected', async () => {
  const table = new LiveTable(ROOM);
  const close = table.open();
  await settle();
  expect(client.channel).toHaveBeenCalledWith(`table:${ROOM}:0`, {
    config: { private: true, presence: { key: ME }, broadcast: { self: false } },
  });
  table.send('stroke', { a: 1 });
  expect(channel.send).not.toHaveBeenCalled();
  onstatus('SUBSCRIBED');
  table.send('stroke', { a: 1 });
  expect(channel.send).toHaveBeenCalledExactlyOnceWith({ type: 'broadcast', event: 'stroke', payload: { a: 1 } });
  handlers.get('sync')?.({});
  expect(table.present).toEqual([ME]);
  close();
});

it('always leaves the channel, also before connecting', async () => {
  const table = new LiveTable(ROOM);
  const close = table.open();
  await settle();
  const listener = vi.fn();
  table.listen(listener);
  close();
  expect(client.removeChannel).toHaveBeenCalledExactlyOnceWith(channel);
  onstatus('SUBSCRIBED');
  handlers.get('stroke')?.({ payload: {} });
  expect(listener).not.toHaveBeenCalled();
  expect(table.isConnected).toBe(false);

  const early = new LiveTable(ROOM);
  early.open()();
  await settle();
  expect(client.channel).toHaveBeenCalledOnce();
});

it('moves to the new channel when someone is taken out', async () => {
  const table = new LiveTable(ROOM);
  const close = table.open();
  await settle();
  vi.mocked(rpc).mockResolvedValue(view(1));
  handlers.get('room')?.({});
  await settle();
  expect(client.removeChannel).toHaveBeenCalledOnce();
  expect(client.channel).toHaveBeenLastCalledWith(`table:${ROOM}:1`, expect.anything());
  close();
  expect(client.removeChannel).toHaveBeenCalledTimes(2);
});

it('knows when the room is gone', async () => {
  const table = new LiveTable(ROOM);
  const close = table.open();
  await settle();
  vi.mocked(rpc).mockRejectedValue(new Error('room_not_found'));
  await table.refresh();
  expect(table.isGone).toBe(true);
  expect(client.removeChannel).toHaveBeenCalledOnce();
  close();
});

it('keeps telling whoever listens after the room is opened again', async () => {
  const table = new LiveTable(ROOM);
  const listener = vi.fn();
  table.listen(listener);
  const close = table.open();
  await settle();
  close();
  const closeAgain = table.open();
  await settle();
  handlers.get('stroke')?.({ payload: { a: 1 } });
  expect(listener).toHaveBeenCalledWith('stroke', { a: 1 });
  closeAgain();
});
