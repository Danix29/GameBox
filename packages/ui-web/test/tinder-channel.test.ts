import { beforeEach, expect, it, vi } from 'vitest';
import { supabase } from '../src/lib/supabase.ts';
import { listenToRoom } from '../src/modules/tinder/channel.ts';

vi.mock('../src/lib/supabase.ts', () => ({ supabase: vi.fn() }));

type Handler = () => void;
let handlers: Map<string, Handler>;
let onstatus: (status: string) => void;
const channel = {
  on: vi.fn((type: string, { event }: { event: string }, handler: Handler) => {
    handlers.set(`${type}:${event}`, handler);
    return channel;
  }),
  subscribe: vi.fn((callback: typeof onstatus) => (onstatus = callback)),
  track: vi.fn(() => Promise.resolve('ok')),
  presenceState: () => ({ 'seat-1': [{}], 'seat-2': [{}] }),
};
const client = {
  channel: vi.fn(() => channel),
  removeChannel: vi.fn(() => Promise.resolve('ok')),
  realtime: { setAuth: vi.fn(() => Promise.resolve()) },
};
const listener = { onroom: vi.fn(), onprogress: vi.fn(), onpresence: vi.fn(), onconnection: vi.fn() };
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  handlers = new Map();
  vi.clearAllMocks();
  // The channel only needs these three members of the client.
  vi.mocked(supabase).mockReturnValue(client as unknown as ReturnType<typeof supabase>);
});

it('joins the private channel of the room once there is a token', async () => {
  listenToRoom('room', 'seat-1', listener);
  expect(client.channel).toHaveBeenCalledWith('tinder:room', {
    config: { private: true, presence: { key: 'seat-1' } },
  });
  expect(channel.subscribe).not.toHaveBeenCalled();
  await settle();
  onstatus('SUBSCRIBED');
  expect(listener.onconnection).toHaveBeenCalledWith(true);
  expect(channel.track).toHaveBeenCalledOnce();
  onstatus('CHANNEL_ERROR');
  expect(listener.onconnection).toHaveBeenLastCalledWith(false);
});

it('passes on what happens in the room', async () => {
  listenToRoom('room', 'seat-1', listener);
  await settle();
  for (const handler of handlers.values()) handler();
  expect(listener.onroom).toHaveBeenCalledOnce();
  expect(listener.onprogress).toHaveBeenCalledOnce();
  expect(listener.onpresence).toHaveBeenCalledWith(['seat-1', 'seat-2']);
});

it('leaves nothing behind, not even when it closes before joining', async () => {
  listenToRoom('room', 'seat-1', listener)();
  await settle();
  expect(client.removeChannel).toHaveBeenCalledWith(channel);
  expect(channel.subscribe).not.toHaveBeenCalled();

  const stop = listenToRoom('room', 'seat-1', listener);
  await settle();
  stop();
  onstatus('CLOSED');
  for (const handler of handlers.values()) handler();
  expect(client.removeChannel).toHaveBeenCalledTimes(2);
  for (const callback of Object.values(listener)) expect(callback).not.toHaveBeenCalled();
});

it('still tries when the token cannot be renewed', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  client.realtime.setAuth.mockRejectedValueOnce(new Error('offline'));
  listenToRoom('room', 'seat-1', listener);
  await settle();
  expect(channel.subscribe).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledOnce();
});
