import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openChannel } from '../src/lib/channel.ts';
import { listenToInbox } from '../src/lib/inbox-channel.ts';
import { supabase } from '../src/lib/supabase.ts';

vi.mock('../src/lib/supabase.ts', () => ({ supabase: vi.fn() }));

let onevent: (message: { payload?: unknown }) => void;
let onstatus: (status: string) => void;
const channel = {
  on: vi.fn((_type: string, _filter: unknown, handler: typeof onevent) => (onevent = handler)),
  subscribe: vi.fn((callback: typeof onstatus) => (onstatus = callback)),
  track: vi.fn(),
  send: vi.fn(),
};
const client = { channel: vi.fn(() => channel), removeChannel: vi.fn(), setAuth: vi.fn(() => Promise.resolve()) };
const realtime = vi.fn(() => Promise.resolve(client));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  vi.clearAllMocks();
  // Only this member is used.
  vi.mocked(supabase).mockReturnValue({ realtime } as unknown as ReturnType<typeof supabase>);
});
afterEach(() => vi.unstubAllGlobals());

it('says nothing about itself when nobody asks who is there', async () => {
  const onconnection = vi.fn();
  const { close } = openChannel('hangouts:me', { events: ['hangouts'], onevent: vi.fn(), onconnection });
  await settle();
  expect(client.channel).toHaveBeenCalledWith('hangouts:me', { config: { private: true } });
  onstatus('SUBSCRIBED');
  expect(onconnection).toHaveBeenCalledWith(true);
  expect(channel.track).not.toHaveBeenCalled();
  close();
});

it('asks for the code again when the connection comes back', async () => {
  const page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  realtime.mockRejectedValueOnce(new Error('offline'));
  const options = { events: ['room'], onevent: vi.fn(), onconnection: vi.fn() };
  const { close, send } = openChannel('a', options);
  await settle();
  expect(warn).toHaveBeenCalledOnce();
  send('room', {});
  expect(client.channel).not.toHaveBeenCalled();
  page.dispatchEvent(new Event('online'));
  await settle();
  expect(client.channel).toHaveBeenCalledOnce();
  close();

  realtime.mockRejectedValueOnce(new Error('offline'));
  const other = openChannel('b', options);
  await settle();
  other.close();
  page.dispatchEvent(new Event('online'));
  await settle();
  expect(client.channel).toHaveBeenCalledOnce();
});

it('connects the inbox when the page is idle, unless it closed before', async () => {
  const onchange = vi.fn();
  const onconnected = vi.fn();
  listenToInbox('me', onchange, onconnected)();
  await settle();
  expect(realtime).not.toHaveBeenCalled();

  let run = () => {};
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => (run = callback));
  const stop = listenToInbox('me', onchange, onconnected);
  await settle();
  expect(realtime).not.toHaveBeenCalled();
  run();
  await settle();
  onevent({});
  onstatus('SUBSCRIBED');
  onstatus('CLOSED');
  expect(onchange).toHaveBeenCalledOnce();
  expect(onconnected).toHaveBeenCalledOnce();
  stop();
  expect(client.removeChannel).toHaveBeenCalledOnce();
});
