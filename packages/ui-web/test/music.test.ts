import 'fake-indexeddb/auto';
import type { GamePlaylist, MusicSearchResult, Track } from '@gamebox/core/music';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { player, type MusicGame } from '../src/lib/music/player.svelte.ts';
import { PlaylistDraft, type MusicSearch } from '../src/lib/music/playlist-draft.svelte.ts';
import { startMusic } from '../src/lib/music/playlists.ts';
import { YOUTUBE_ORIGIN, YoutubeRemote } from '../src/lib/music/youtube-remote.ts';
import { ProxyFailure } from '../src/lib/proxy.ts';
import { uuid } from './fixtures.ts';

const server = vi.hoisted(() => ({ rpc: vi.fn(), search: vi.fn() }));
vi.mock('../src/lib/supabase.ts', () => ({ rpc: server.rpc }));
vi.mock('../src/lib/proxy.ts', async (original) => ({
  ...(await original<typeof import('../src/lib/proxy.ts')>()), searchMusic: server.search,
}));

const track = (letter: string, changes: Partial<Track> = {}): Track => ({
  provider: 'youtube', external_id: letter.repeat(11), title: letter, channel_or_artist: null, duration_sec: 60, ...changes,
});
const game: MusicGame = { id: uuid(1), title: 'Catan', kind: 'board', motivations: ['estrategia_cerebro'] };
const SPOTIFY = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M';
const list = (changes: Partial<GamePlaylist> = {}): GamePlaylist => ({
  id: uuid(5), game_id: game.id, owner_group_id: null, source: 'mine', owner_name: null, visibility: 'private', title: 'Mía',
  spotify_url: null, youtube_music_url: null, melodice_slug: null, tracks: [track('a'), track('b')],
  updated_at: '2026-12-23T10:00:00+00:00', ...changes,
});
const found = (tracks: Track[], playlists: MusicSearchResult['playlists'] = []): MusicSearchResult => ({
  provider: 'youtube', isExact: true, tracks, playlists,
});

beforeEach(() => {
  player.close();
  player.table = null;
  server.rpc.mockReset();
  server.search.mockReset();
});

describe('player', () => {
  it('goes around the list and remembers the game of the table', () => {
    player.play(game, [track('a'), track('b')], 1);
    player.skip(1);
    expect(player.track?.title).toBe('a');
    player.skip(-1);
    expect(player.track?.title).toBe('b');
    player.close();
    expect(player).toMatchObject({ isOpen: false, track: null, game: null, table: game });
    player.skip(1);
    expect(player.index).toBe(0);
  });
  it('changes from songs to a Spotify list and back', () => {
    player.play(game, [track('a')]);
    player.playSpotify(game, SPOTIFY);
    expect(player).toMatchObject({ isOpen: true, track: null, spotifyUrl: SPOTIFY });
    player.play(game, [track('a')]);
    expect(player.spotifyUrl).toBeNull();
  });
});

describe('startMusic', () => {
  it('prefers a list that someone made and spends no search', async () => {
    server.rpc.mockResolvedValue([list({ source: 'shared', title: null }), list({ tracks: [track('c')] })]);
    await startMusic(game);
    expect(player.track?.title).toBe('c');
    expect(server.search).not.toHaveBeenCalled();
  });
  it('opens Spotify when the list is only there', async () => {
    server.rpc.mockResolvedValue([list({ tracks: [], spotify_url: SPOTIFY })]);
    await startMusic(game);
    expect(player.spotifyUrl).toBe(SPOTIFY);
  });
  it('looks for music and shares it; if sharing fails it sounds the same', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    server.rpc.mockImplementation((name: string) =>
      name === 'get_game_playlists' ? Promise.resolve([]) : Promise.reject(new Error('limit')));
    server.search.mockResolvedValue(found([track('d')]));
    await startMusic(game);
    expect(server.search).toHaveBeenCalledWith({ q: 'Catan', kind: 'board', mood: 'estrategia_cerebro' });
    expect(server.rpc).toHaveBeenCalledWith('cache_default_playlist', { target_game_id: game.id, tracks: [track('d')] });
    expect(player.track?.title).toBe('d');
  });
  it('says so when there is nothing', async () => {
    server.rpc.mockResolvedValue([]);
    server.search.mockResolvedValue(found([]));
    await expect(startMusic(game)).rejects.toThrow('No hemos encontrado música');
    expect(player.isOpen).toBe(false);
  });
});

describe('PlaylistDraft', () => {
  const ID = 'dQw4w9WgXcQ';
  const open = (from: GamePlaylist | null, lists: GamePlaylist[] = [], changes: Partial<MusicSearch> = {}) => {
    const services = {
      search: vi.fn<MusicSearch['search']>(() => Promise.resolve(found([track('z')]))),
      describe: vi.fn<MusicSearch['describe']>((id) => Promise.resolve(found([track('v', { external_id: id, title: 'Vídeo' })]))),
    };
    Object.assign(services, changes);
    return { draft: new PlaylistDraft(lists, from, 'friends', services), services };
  };

  it('starts from the list of someone else without taking its name', () => {
    const { draft } = open(list({ source: 'friend', owner_name: 'Ana', spotify_url: SPOTIFY }));
    expect(draft.toInput(game.id)).toEqual({
      game_id: game.id, owner_group_id: null, visibility: 'friends', title: null,
      spotify_url: SPOTIFY, youtube_music_url: null, melodice_slug: null, tracks: [track('a'), track('b')],
    });
    expect(draft.existing).toBeNull();
  });
  it('changes the list of the group instead of writing over it', () => {
    const theirs = list({ id: uuid(6), source: 'group', owner_group_id: uuid(7), title: 'Casa', visibility: 'group', tracks: [track('g')] });
    const { draft } = open(list(), [list(), theirs]);
    expect(draft).toMatchObject({ title: 'Mía', visibility: 'private' });
    draft.setOwner(uuid(7));
    expect(draft.existing?.id).toBe(uuid(6));
    expect(draft.toInput(game.id)).toMatchObject({ owner_group_id: uuid(7), visibility: 'group', title: 'Casa', tracks: [track('g')] });
    // A group without a list keeps what is on the screen.
    draft.setOwner(uuid(8));
    expect(draft.tracks).toEqual([track('g')]);
  });
  it('takes any link in the same field', async () => {
    const { draft, services } = open(null);
    await draft.submit(`https://music.youtube.com/watch?v=${ID}&si=1`);
    expect(draft.tracks).toEqual([track('v', { provider: 'youtube_music', external_id: ID, title: 'Vídeo' })]);
    await draft.submit(`https://youtu.be/${ID}`);
    expect(draft.tracks).toHaveLength(1);
    expect(draft.notice).toBe('Ya estaba en la lista.');
    await draft.submit(`${SPOTIFY}?si=1`);
    await draft.submit('https://music.youtube.com/playlist?list=PLabcdefghijk');
    await draft.submit('https://melodice.org/playlist/catan-1995/');
    expect(draft.links).toEqual({
      spotify_url: SPOTIFY, youtube_music_url: 'https://music.youtube.com/playlist?list=PLabcdefghijk', melodice_slug: 'catan-1995',
    });
    await draft.submit('https://open.spotify.com/track/0Lr4kGOYn9l83EjuK6cZFQ');
    expect(() => { draft.nameSpotifyTrack(' '); }).toThrow('nombre');
    draft.nameSpotifyTrack('Tema');
    expect(draft.tracks[1]).toMatchObject({ provider: 'spotify', title: 'Tema' });
    expect(draft.unnamed).toBeNull();
    expect(services.search).not.toHaveBeenCalled();
  });
  it.each(['javascript:alert(1)', 'data:text/html,x', 'https://evil.example/watch?v=dQw4w9WgXcQ'])('refuses %s', async (text) => {
    const { draft, services } = open(null);
    await expect(draft.submit(text)).rejects.toThrow('Solo sirven enlaces');
    expect(services.search).not.toHaveBeenCalled();
  });
  it('searches by words, also with a colon', async () => {
    const { draft, services } = open(null);
    await draft.submit('Zelda: main theme');
    expect(services.search).toHaveBeenCalledWith({ q: 'Zelda: main theme', kind: 'any' });
    expect(draft.results?.tracks).toHaveLength(1);
    services.search.mockResolvedValue(found([]));
    await expect(draft.submit('nada')).rejects.toThrow('No hay resultados');
  });
  it('makes lists with links even without the search service', async () => {
    const off = () => Promise.reject(new ProxyFailure({ code: 'PROVIDER_NOT_CONFIGURED', provider: 'youtube' }));
    const { draft } = open(null, [], { describe: off });
    await draft.submit(`https://youtu.be/${ID}`);
    expect(draft.tracks[0]).toMatchObject({ external_id: ID, title: 'Vídeo de YouTube' });
    const gone = open(null, [], { describe: () => Promise.resolve(found([])) });
    await expect(gone.draft.submit(`https://youtu.be/${ID}`)).rejects.toThrow('no existe');
    const down = open(null, [], { describe: () => Promise.reject(new ProxyFailure({ code: 'PROVIDER_ERROR', provider: 'youtube' })) });
    await expect(down.draft.submit(`https://youtu.be/${ID}`)).rejects.toThrow('YouTube');
  });
  it('sorts, removes and has a maximum', () => {
    const { draft } = open(list({ tracks: [track('a'), track('b'), track('c')] }));
    draft.move(2, -1);
    draft.move(0, -1);
    draft.remove(0);
    expect(draft.tracks.map(({ title }) => title)).toEqual(['c', 'b']);
    draft.tracks = Array.from({ length: 100 }, (_, i) => track('x', { external_id: String(i).padStart(11, '0') }));
    draft.add(track('n'));
    expect(draft.tracks).toHaveLength(100);
    expect(draft.notice).toContain('100');
  });
});

describe('YoutubeRemote', () => {
  const connect = () => {
    const frame = { postMessage: vi.fn<(message: string, origin: string) => void>() };
    const events = { onready: vi.fn(), onstate: vi.fn(), onerror: vi.fn() };
    const remote = new YoutubeRemote(() => frame, events);
    const say = (data: unknown, origin = YOUTUBE_ORIGIN, source: unknown = frame) => {
      remote.receive({ origin, source: source as MessageEventSource, data: typeof data === 'string' ? data : JSON.stringify(data) });
    };
    return { frame, events, remote, say };
  };
  it('greets until someone answers and then listens', () => {
    vi.useFakeTimers();
    const { frame, events, remote, say } = connect();
    remote.greet();
    vi.advanceTimersByTime(500);
    expect(frame.postMessage).toHaveBeenCalledTimes(3);
    expect(frame.postMessage.mock.calls.every(([, origin]) => origin === YOUTUBE_ORIGIN)).toBe(true);
    say({ event: 'onReady' });
    expect(events.onready).toHaveBeenCalledTimes(1);
    expect(remote.isReady).toBe(true);
    const sent = frame.postMessage.mock.calls.length;
    vi.advanceTimersByTime(5000);
    expect(frame.postMessage).toHaveBeenCalledTimes(sent);
    vi.useRealTimers();
  });
  it('gives up in silence: the video keeps its own buttons', () => {
    vi.useFakeTimers();
    const { frame, remote } = connect();
    remote.greet();
    vi.advanceTimersByTime(60_000);
    expect(frame.postMessage).toHaveBeenCalledTimes(40);
    expect(remote.isReady).toBe(false);
    vi.useRealTimers();
  });
  it('tells each state once, from either of the two messages', () => {
    const { events, say } = connect();
    say({ event: 'infoDelivery', info: { playerState: 1, currentTime: 3 } });
    say({ event: 'onStateChange', info: 1 });
    say({ event: 'infoDelivery', info: { currentTime: 4 } });
    say({ event: 'onStateChange', info: 0 });
    say({ event: 'onError', info: 150 });
    expect(events.onstate.mock.calls).toEqual([[1], [0]]);
    expect(events.onerror).toHaveBeenCalledWith(150);
  });
  it('ignores everyone else', () => {
    const { events, say } = connect();
    const ended = { event: 'onStateChange', info: 0 };
    say(ended, 'https://evil.example');
    say(ended, YOUTUBE_ORIGIN, {});
    say(ended, YOUTUBE_ORIGIN, null);
    say('not json');
    say({ event: 'alert', info: 1 });
    expect(events.onready).not.toHaveBeenCalled();
    expect(events.onstate).not.toHaveBeenCalled();
  });
  it('sends orders only to YouTube', () => {
    const { frame, remote } = connect();
    remote.command('loadVideoById', 'dQw4w9WgXcQ');
    expect(frame.postMessage).toHaveBeenCalledWith('{"event":"command","func":"loadVideoById","args":["dQw4w9WgXcQ"]}', YOUTUBE_ORIGIN);
    new YoutubeRemote(() => null, { onready: vi.fn(), onstate: vi.fn(), onerror: vi.fn() }).command('playVideo');
  });
});
