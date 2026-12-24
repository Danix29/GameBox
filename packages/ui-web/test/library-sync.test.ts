import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { syncLibrary } from '../src/lib/library-db.ts';
import { librarySync } from '../src/lib/library-sync.svelte.ts';
import { syncPlays } from '../src/lib/plays-db.ts';

vi.mock('../src/lib/library-api.ts', () => ({ libraryRemote: {} }));
vi.mock('../src/lib/plays-api.ts', () => ({ playsRemote: {} }));
vi.mock('../src/lib/library-db.ts', () => ({ ensureOwner: () => Promise.resolve(), syncLibrary: vi.fn() }));
vi.mock('../src/lib/plays-db.ts', () => ({ syncPlays: vi.fn() }));

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const connection = { onLine: true, locks: { request: (_name: string, task: () => unknown) => task() } };
const rounds = () => [vi.mocked(syncLibrary).mock.calls.length, vi.mocked(syncPlays).mock.calls.length];
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const wakeUp = async () => {
  page.dispatchEvent(new Event('visibilitychange'));
  await settle();
};

let now = Date.now();
beforeAll(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.stubGlobal('document', page);
  vi.stubGlobal('navigator', connection);
  vi.stubGlobal('addEventListener', () => undefined);
});
afterAll(() => {
  librarySync.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(async () => {
  librarySync.stop();
  connection.onLine = true;
  vi.mocked(syncLibrary).mockReset().mockResolvedValue({ rejected: [] });
  vi.mocked(syncPlays).mockReset().mockResolvedValue({ rejected: [], unlocked: [] });
  await librarySync.start('me');
  await vi.waitFor(() => expect(librarySync.lastSync).not.toBeNull());
});

it('reads everything on opening, and not again a moment later', async () => {
  expect(rounds()).toEqual([1, 1]);
  await wakeUp();
  await librarySync.onconnected();
  expect(rounds()).toEqual([1, 1]);
  now += 10_000;
  await librarySync.onconnected();
  expect(rounds()).toEqual([2, 2]);
  now += 60_000;
  await wakeUp();
  expect(rounds()).toEqual([3, 3]);
});

it('sends an edit of the shelf at once, without asking for the matches', async () => {
  await librarySync.request('library');
  expect(rounds()).toEqual([2, 1]);
  await librarySync.request();
  expect(rounds()).toEqual([3, 2]);
  // An edit after a long while is a good moment to read the rest.
  now += 60_000;
  await librarySync.request('library');
  expect(rounds()).toEqual([4, 3]);
});

it('tries again on waking after a failure or without connection', async () => {
  vi.mocked(syncLibrary).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await librarySync.request();
  expect(librarySync.status).toBe('offline');
  await wakeUp();
  expect(librarySync.status).toBe('idle');
  const before = rounds();
  connection.onLine = false;
  await librarySync.request();
  expect([librarySync.status, rounds()]).toEqual(['offline', before]);
  connection.onLine = true;
  await wakeUp();
  expect(librarySync.status).toBe('idle');
});

it('joins what is asked during a round, and the widest request wins', async () => {
  await Promise.all([librarySync.request('library'), librarySync.request(), librarySync.request('library')]);
  // The first one had already started; the other two became one.
  expect(rounds()).toEqual([3, 2]);
});
