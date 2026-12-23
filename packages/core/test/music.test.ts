import { describe, expect, it } from 'vitest';
import {
  addTracks,
  formatDuration,
  gamePlaylistSchema,
  isGameMusic,
  isPlayable,
  isSameSong,
  melodiceUrl,
  moveTrack,
  musicQueries,
  musicSearchQuerySchema,
  namesGame,
  parseMusicLink,
  pickPlaylist,
  removeTrack,
  spotifyEmbedUrl,
  spotifyUrlSchema,
  trackSchema,
  trackUrl,
  TRACKS_MAX,
  youtubeEmbedUrl,
  youtubeMusicUrlSchema,
  type GamePlaylist,
  type Track,
} from '../src/music.ts';
import { uuid } from './fixtures.ts';

const VIDEO = 'dQw4w9WgXcQ';
const SONG = '0Lr4kGOYn9l83EjuK6cZFQ';
const LIST = 'PLabcdefghijklmnop';

const track = (changes: Partial<Track> = {}): Track => ({
  provider: 'youtube', external_id: VIDEO, title: 'Tema', channel_or_artist: null, duration_sec: 212, ...changes,
});
const queue = ['a', 'b', 'c'].map((letter) => track({ external_id: letter.repeat(11), title: letter }));
const names = (tracks: readonly Track[]) => tracks.map(({ title }) => title).join('');

describe('parseMusicLink', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${VIDEO}`, 'youtube'],
    [`  https://youtu.be/${VIDEO}?si=abc%20d#t=3 `, 'youtube'],
    [`https://m.youtube.com/watch?app=desktop&v=${VIDEO}&list=${LIST}`, 'youtube'],
    [`https://youtube.com/live/${VIDEO}`, 'youtube'],
    [`https://www.youtube.com/shorts/${VIDEO}`, 'youtube'],
    [`https://www.youtube-nocookie.com/embed/${VIDEO}`, 'youtube'],
    [`https://music.youtube.com/watch?v=${VIDEO}&si=x`, 'youtube_music'],
  ])('reads the video of %s', (url, provider) => {
    expect(parseMusicLink(url)).toEqual({ type: 'track', provider, externalId: VIDEO });
  });
  it.each([
    [`https://www.youtube.com/playlist?list=${LIST}&si=1`, `https://www.youtube.com/playlist?list=${LIST}`],
    [`https://music.youtube.com/playlist?list=${LIST}`, `https://music.youtube.com/playlist?list=${LIST}`],
    [`https://m.youtube.com/playlist/?list=${LIST}`, `https://www.youtube.com/playlist?list=${LIST}`],
  ])('reads the list of %s', (from, url) => {
    expect(parseMusicLink(from)).toEqual({ type: 'list', service: 'youtube_music', url });
    expect(youtubeMusicUrlSchema.safeParse(url).success).toBe(true);
  });
  it('reads Spotify, also with a language in the address', () => {
    expect(parseMusicLink(`https://open.spotify.com/intl-es/track/${SONG}?si=1`)).toEqual({ type: 'track', provider: 'spotify', externalId: SONG });
    expect(parseMusicLink(`https://open.spotify.com/playlist/${SONG}?si=1`)).toEqual({ type: 'list', service: 'spotify', url: `https://open.spotify.com/playlist/${SONG}` });
  });
  it('reads Melodice', () => {
    expect(parseMusicLink('https://melodice.org/playlist/catan-1995/')).toEqual({ type: 'melodice', slug: 'catan-1995' });
    expect(parseMusicLink('https://www.melodice.org/playlist/catan-1995')).toEqual({ type: 'melodice', slug: 'catan-1995' });
  });
  it.each([
    '', 'catan', 'javascript:alert(1)', 'data:text/html,<script>', `http://www.youtube.com/watch?v=${VIDEO}`,
    `https://evil.example/watch?v=${VIDEO}`, `https://www.youtube.com.evil.example/watch?v=${VIDEO}`,
    `https://www.youtube.com@evil.example/watch?v=${VIDEO}`, `https://www.youtube.com:8443/watch?v=${VIDEO}`,
    `https://evil.example/https://youtu.be/${VIDEO}`, 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/watch?v',
    'https://youtu.be/', `https://www.youtube.com/channel/${VIDEO}`, 'https://www.youtube.com/playlist?list=a"onload=x',
    'https://www.youtube.com/playlist', `https://open.spotify.com/user/${SONG}`, 'https://open.spotify.com/track/..%2F..',
    `https://open.spotify.com.evil.example/track/${SONG}`, 'https://melodice.org/', 'https://melodice.org/playlist/../x',
    'https://melodice.org/playlist/Mayúsculas/',
  ])('refuses %s', (url) => {
    expect(parseMusicLink(url)).toBeNull();
  });
});

describe('addresses', () => {
  it('opens each song in its service', () => {
    expect(trackUrl(track())).toBe(`https://www.youtube.com/watch?v=${VIDEO}`);
    expect(trackUrl(track({ provider: 'youtube_music' }))).toBe(`https://music.youtube.com/watch?v=${VIDEO}`);
    expect(trackUrl(track({ provider: 'spotify', external_id: SONG }))).toBe(`https://open.spotify.com/track/${SONG}`);
  });
  it('builds the players only from what is valid', () => {
    expect(youtubeEmbedUrl(VIDEO, 'https://localhost')).toBe(
      `https://www.youtube-nocookie.com/embed/${VIDEO}?enablejsapi=1&playsinline=1&rel=0&autoplay=1&origin=https%3A%2F%2Flocalhost`,
    );
    expect(() => youtubeEmbedUrl('../../evil', 'x')).toThrow();
    expect(spotifyEmbedUrl(`https://open.spotify.com/playlist/${SONG}`)).toBe(`https://open.spotify.com/embed/playlist/${SONG}`);
    expect(() => spotifyEmbedUrl('https://evil.example/')).toThrow();
    expect(spotifyUrlSchema.safeParse(`https://open.spotify.com/playlist/${SONG}\n`).success).toBe(false);
  });
  it('opens the page of Melodice', () => {
    expect(melodiceUrl('catan-1995')).toBe('https://melodice.org/playlist/catan-1995/');
    expect(() => melodiceUrl('../x')).toThrow();
  });
});

describe('trackSchema', () => {
  it.each([
    [track(), true],
    [track({ provider: 'spotify', external_id: SONG }), true],
    [track({ provider: 'spotify' }), false],
    [track({ external_id: SONG }), false],
    [track({ external_id: `${VIDEO}"` }), false],
    [track({ title: ' ' }), false],
    [track({ duration_sec: 0 }), false],
    [track({ duration_sec: 43_201 }), false],
  ])('%j is %s', (value, isValid) => {
    expect(trackSchema.safeParse(value).success).toBe(isValid);
  });
});

describe('queue', () => {
  it('moves songs both ways and ignores what is out of range', () => {
    expect(names(moveTrack(queue, 0, 2))).toBe('bca');
    expect(names(moveTrack(queue, 2, 0))).toBe('cab');
    expect(names(moveTrack(queue, 1, 1))).toBe('abc');
    expect(names(moveTrack(queue, 0, 3))).toBe('abc');
    expect(names(moveTrack(queue, 5, 0))).toBe('abc');
    expect(names(moveTrack(queue, 0, -1))).toBe('abc');
    expect(names(queue)).toBe('abc');
  });
  it('removes one', () => {
    expect(names(removeTrack(queue, 1))).toBe('ac');
  });
  it('never repeats a song, whichever YouTube it comes from', () => {
    const again = track({ provider: 'youtube_music', external_id: 'a'.repeat(11), title: 'x' });
    expect(names(addTracks(queue, [again, track({ title: 'd' }), track({ title: 'd' })]))).toBe('abcd');
    const other = track({ provider: 'spotify', external_id: 'a'.repeat(22) });
    expect(isSameSong(queue[0] ?? other, again)).toBe(true);
    expect(isSameSong(other, again)).toBe(false);
  });
  it('has a maximum', () => {
    const many = Array.from({ length: TRACKS_MAX + 5 }, (_, i) => track({ external_id: String(i).padStart(11, '0') }));
    expect(addTracks([], many)).toHaveLength(TRACKS_MAX);
  });
});

describe('pickPlaylist', () => {
  const list = (changes: Partial<GamePlaylist>): GamePlaylist =>
    gamePlaylistSchema.parse({
      id: uuid(1), game_id: uuid(2), owner_group_id: null, source: 'mine', owner_name: null, visibility: 'friends',
      title: null, spotify_url: null, youtube_music_url: null, melodice_slug: null, tracks: [track()],
      updated_at: '2026-12-23T10:00:00+00:00', ...changes,
    });
  it('prefers mine, then my group, the shared one and a friend', () => {
    const all = (['friend', 'shared', 'group', 'mine'] as const).map((source) => list({ source }));
    expect(pickPlaylist(all)?.source).toBe('mine');
    expect(pickPlaylist(all.slice(0, 3))?.source).toBe('group');
    expect(pickPlaylist(all.slice(0, 2))?.source).toBe('shared');
    expect(pickPlaylist(all.slice(0, 1))?.source).toBe('friend');
    expect(pickPlaylist([])).toBeNull();
  });
  it('skips the ones that cannot sound here', () => {
    const empty = list({ tracks: [], youtube_music_url: `https://music.youtube.com/playlist?list=${LIST}` });
    expect(pickPlaylist([empty, list({ source: 'friend' })])?.source).toBe('friend');
    expect(isPlayable(list({ tracks: [], spotify_url: `https://open.spotify.com/album/${SONG}` }))).toBe(true);
  });
});

describe('search', () => {
  it('cleans the text', () => {
    expect(musicSearchQuerySchema.parse({ q: ' "Catan"|-x  ', kind: 'board' })).toEqual({ q: 'Catan x', kind: 'board' });
    for (const value of [{ q: '"', kind: 'board' }, { q: 'Catan', kind: 'x' }, { q: 'Catan', kind: 'board', mood: 'x' }, { q: 'Catan', kind: 'board', extra: 1 }]) {
      expect(musicSearchQuerySchema.safeParse(value).success).toBe(false);
    }
  });
  it('asks for the game, and for its mood as a second choice', () => {
    expect(musicQueries({ q: 'Catan', kind: 'board', mood: 'cozy_relax' })).toEqual({ exact: 'Catan board game music', themed: 'cozy relaxing instrumental music' });
    expect(musicQueries({ q: 'Hades', kind: 'video' }).exact).toBe('Hades original soundtrack');
    expect(musicQueries({ q: 'Tabú', kind: 'party' })).toEqual({ exact: null, themed: 'fun party game background music' });
    expect(musicQueries({ q: 'Dados', kind: 'utility' }).exact).toBeNull();
    expect(musicQueries({ q: 'lofi jazz', kind: 'any' })).toEqual({ exact: 'lofi jazz', themed: null });
  });
  it('knows if a video is about the game', () => {
    expect(namesGame('CATÁN – Music to play (1 hour)', 'Catan')).toBe(true);
    expect(namesGame('Catania by night', 'Catan')).toBe(false);
    expect(namesGame('Brass band', 'Brass: Birmingham')).toBe(false);
  });
  it('leaves out of the name what only says that it is a game', () => {
    expect(musicQueries({ q: 'Catan: El Juego', kind: 'board' }).exact).toBe('Catan board game music');
    expect(musicQueries({ q: 'Dune - The Board Game', kind: 'board' }).exact).toBe('Dune board game music');
    expect(musicQueries({ q: 'Brass: Birmingham', kind: 'board' }).exact).toBe('Brass: Birmingham board game music');
    expect(musicQueries({ q: 'The Game', kind: 'board' }).exact).toBe('The Game board game music');
    expect(namesGame('Catan music', 'Catan: El Juego')).toBe(true);
  });
  it.each([
    ['CATÁN – Music to play (1 hour)', 'Catan: El Juego'],
    ['Hades - Original Soundtrack', 'Hades'],
    ['Geometry Dash OST: Stereo Madness', 'Geometry Dash'],
    ['Banda sonora de Catan', 'Catan'],
  ])('takes «%s» as music', (video, game) => {
    expect(isGameMusic(video, game)).toBe(true);
  });
  it.each([
    ['Catan - El juego de tablero - Tutorial rápido', 'Catan: El Juego'],
    ['Catan: how to play, with music', 'Catan'],
    ['Cómo se juega a Catan (música de fondo)', 'Catan'],
    ['Bounce Off Ping Pong Game', 'Bounce-Off'],
    ['Father & Son PLAY BOUNCE OFF! / The Trick Shot Game!', 'Bounce-Off'],
    ['Bounce-Off Chords: Introduction (46 seconds)', 'Bounce-Off'],
    ['Bounce Off', 'Bounce-Off'],
    ['Relaxing music', 'Catan'],
  ])('does not take «%s» as music', (video, game) => {
    expect(isGameMusic(video, game)).toBe(false);
  });
  it('writes durations', () => {
    expect([5, 212, 3600, 3725].map(formatDuration)).toEqual(['0:05', '3:32', '1:00:00', '1:02:05']);
  });
});
