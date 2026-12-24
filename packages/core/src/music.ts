import * as z from 'zod/mini';
import { motivationSchema } from './catalog.ts';
import { GAME_KINDS, type GameKind, type Motivation } from './constants.ts';
import { visibilitySchema } from './schemas.ts';
import { normalizeTitle } from './title.ts';

export const MUSIC_PROVIDERS = ['youtube', 'spotify', 'youtube_music'] as const;
export type MusicProvider = (typeof MUSIC_PROVIDERS)[number];

export const TRACKS_MAX = 100;
/** What cache_default_playlist() takes. */
export const DEFAULT_TRACKS_MAX = 50;
export const PLAYLIST_TITLE_MAX = 80;
export const TRACK_TITLE_MAX = 200;
export const TRACK_SECONDS_MAX = 43_200;

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_LIST_ID = /^[A-Za-z0-9_-]{10,64}$/;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

export const youtubeIdSchema = z.string().check(z.regex(YOUTUBE_ID));
export const spotifyIdSchema = z.string().check(z.regex(SPOTIFY_ID));

// The same patterns as the constraints of migration 0011.
export const spotifyUrlSchema = z.string().check(z.regex(/^https:\/\/open\.spotify\.com\/(playlist|album|track|artist|show|episode)\/[A-Za-z0-9]{22}$/));
export const youtubeMusicUrlSchema = z.string().check(z.regex(/^https:\/\/(music\.youtube\.com\/(playlist\?list=[A-Za-z0-9_-]{10,64}|watch\?v=[A-Za-z0-9_-]{11})|www\.youtube\.com\/playlist\?list=[A-Za-z0-9_-]{10,64})$/));
export const melodiceSlugSchema = z.string().check(z.maxLength(120), z.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/));

export const trackSchema = z.object({
  provider: z.enum(MUSIC_PROVIDERS),
  external_id: z.string(),
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(TRACK_TITLE_MAX)),
  channel_or_artist: z.nullable(z.string().check(z.trim(), z.maxLength(200))),
  duration_sec: z.nullable(z.int().check(z.gte(1), z.lte(TRACK_SECONDS_MAX))),
}).check(z.refine(({ provider, external_id }) => (provider === 'spotify' ? SPOTIFY_ID : YOUTUBE_ID).test(external_id), {
  path: ['external_id'],
}));

export const PLAYLIST_SOURCES = ['mine', 'group', 'shared', 'friend'] as const;

/** One of the rows of get_game_playlists(). */
export const gamePlaylistSchema = z.object({
  id: z.uuid(),
  game_id: z.uuid(),
  owner_group_id: z.nullable(z.uuid()),
  source: z.enum(PLAYLIST_SOURCES),
  owner_name: z.nullable(z.string()),
  visibility: visibilitySchema,
  title: z.nullable(z.string()),
  spotify_url: z.nullable(spotifyUrlSchema),
  youtube_music_url: z.nullable(youtubeMusicUrlSchema),
  melodice_slug: z.nullable(melodiceSlugSchema),
  tracks: z.array(trackSchema).check(z.maxLength(TRACKS_MAX)),
  updated_at: z.iso.datetime({ offset: true }),
});

/** Quotes and operators would change the meaning of a search. */
export const musicSearchQuerySchema = z.strictObject({
  q: z.pipe(z.pipe(z.string().check(z.maxLength(200)), z.transform((text) => text.replace(/[^\p{L}\p{N}\p{M} '&:.,!?]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100))), z.string().check(z.minLength(2))),
  /** `any` looks for the text as it is, for whoever is choosing songs by hand. */
  kind: z.enum([...GAME_KINDS, 'any']),
  mood: z.optional(motivationSchema),
});

export const musicSearchResultSchema = z.object({
  provider: z.literal('youtube'),
  /** False when nothing named the game and these are songs with its mood. */
  isExact: z.boolean(),
  tracks: z.array(trackSchema).check(z.maxLength(DEFAULT_TRACKS_MAX)),
  /** Only when Spotify is connected too. */
  playlists: z.array(z.object({ title: z.string(), owner: z.string(), url: spotifyUrlSchema })),
});

export type Track = z.infer<typeof trackSchema>;
export type GamePlaylist = z.infer<typeof gamePlaylistSchema>;
export type MusicSearchQuery = z.infer<typeof musicSearchQuerySchema>;
export type MusicSearchResult = z.infer<typeof musicSearchResultSchema>;

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

export type MusicLink =
  | { type: 'track'; provider: MusicProvider; externalId: string }
  | { type: 'list'; service: 'spotify' | 'youtube_music'; url: string }
  | { type: 'melodice'; slug: string };

interface PlainUrl {
  host: string;
  path: string;
  query: ReadonlyMap<string, string>;
}

/** Only plain https addresses: no user, no port and nothing encoded in the host or in the path. */
function readUrl(text: string): PlainUrl | null {
  const parts = /^https:\/\/([a-z0-9.-]+)((?:\/[\w.-]+)*)\/?(?:\?([^#\s]*))?(?:#\S*)?$/i.exec(text.trim());
  if (!parts) return null;
  const [, host = '', path = '', query = ''] = parts;
  const pairs = query.split('&').map((pair): [string, string] => {
    const at = pair.indexOf('=');
    return [pair.slice(0, Math.max(at, 0)), pair.slice(at + 1)];
  });
  return { host: host.toLowerCase(), path, query: new Map(pairs) };
}

const YOUTUBE_HOSTS = ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'];

function readYoutube({ host, path, query }: PlainUrl): MusicLink | null {
  const isMusic = host === 'music.youtube.com';
  const provider = isMusic ? 'youtube_music' : 'youtube';
  const id = host === 'youtu.be' ? path.slice(1) : path === '/watch' ? query.get('v') : /^\/(?:embed|live|shorts)\/([^/]+)$/.exec(path)?.[1];
  if (id !== undefined && YOUTUBE_ID.test(id)) return { type: 'track', provider, externalId: id };
  const list = query.get('list') ?? '';
  if (path !== '/playlist' || !YOUTUBE_LIST_ID.test(list)) return null;
  return {
    type: 'list',
    service: 'youtube_music',
    url: `https://${isMusic ? host : 'www.youtube.com'}/playlist?list=${list}`,
  };
}

function readSpotify({ path }: PlainUrl): MusicLink | null {
  const clean = path.replace(/^\/intl-[a-z]{2,5}(?=\/)/i, '');
  const url = spotifyUrlSchema.safeParse(`https://open.spotify.com${clean}`).data;
  if (!url) return null;
  const externalId = /^\/track\/(.+)$/.exec(clean)?.[1];
  return externalId ? { type: 'track', provider: 'spotify', externalId } : { type: 'list', service: 'spotify', url };
}

/** To put the name of a video that someone pasted. */
export const musicVideoQuerySchema = z.strictObject({ id: youtubeIdSchema });

/** What someone pasted, reduced to an id or to a clean address. Null for anything unknown. */
export function parseMusicLink(text: string): MusicLink | null {
  const url = readUrl(text);
  if (!url) return null;
  if (url.host === 'open.spotify.com') return readSpotify(url);
  if (url.host === 'melodice.org' || url.host === 'www.melodice.org') {
    const slug = melodiceSlugSchema.safeParse(/^\/playlist\/([^/]+)$/.exec(url.path)?.[1]).data;
    return slug ? { type: 'melodice', slug } : null;
  }
  const isYoutube = url.host === 'youtu.be' || url.host === 'music.youtube.com' || YOUTUBE_HOSTS.includes(url.host);
  return isYoutube ? readYoutube(url) : null;
}

export const melodiceUrl = (slug: string): string => `https://melodice.org/playlist/${melodiceSlugSchema.parse(slug)}/`;

/** Where a person can open a song in its own service. */
export function trackUrl({ provider, external_id }: Pick<Track, 'provider' | 'external_id'>): string {
  switch (provider) {
    case 'spotify':
      return `https://open.spotify.com/track/${external_id}`;
    case 'youtube_music':
      return `https://music.youtube.com/watch?v=${external_id}`;
    case 'youtube':
      return `https://www.youtube.com/watch?v=${external_id}`;
  }
}

/** The player without cookies. It answers to messages from `origin` and to nobody else. */
export function youtubeEmbedUrl(videoId: string, origin: string): string {
  const id = youtubeIdSchema.parse(videoId);
  return `https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1&playsinline=1&rel=0&autoplay=1&origin=${encodeURIComponent(origin)}`;
}

export const spotifyEmbedUrl = (url: string): string =>
  spotifyUrlSchema.parse(url).replace('open.spotify.com/', 'open.spotify.com/embed/');

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------

/** YouTube and YouTube Music share their ids: it is the same song in both. */
const songKey = ({ provider, external_id }: Pick<Track, 'provider' | 'external_id'>) =>
  `${provider === 'spotify' ? 'spotify' : 'youtube'} ${external_id}`;

export const isSameSong = (a: Pick<Track, 'provider' | 'external_id'>, b: Pick<Track, 'provider' | 'external_id'>) =>
  songKey(a) === songKey(b);

/** Adds at the end what is not there yet, up to the maximum. */
export function addTracks(tracks: readonly Track[], added: readonly Track[]): Track[] {
  const known = new Set<string>();
  return [...tracks, ...added]
    .filter((track) => {
      const key = songKey(track);
      if (known.has(key)) return false;
      known.add(key);
      return true;
    })
    .slice(0, TRACKS_MAX);
}

export const removeTrack = (tracks: readonly Track[], index: number): Track[] =>
  tracks.filter((_, at) => at !== index);

/** Takes one song to another place. Out of range, nothing moves. */
export function moveTrack(tracks: readonly Track[], from: number, to: number): Track[] {
  const moved = tracks[from];
  if (!moved || tracks[to] === undefined) return [...tracks];
  const rest = removeTrack(tracks, from);
  return [...rest.slice(0, to), moved, ...rest.slice(to)];
}

export const isPlayable = (list: Pick<GamePlaylist, 'tracks' | 'spotify_url'>): boolean =>
  list.tracks.length > 0 || list.spotify_url !== null;

/** What sounds first: what I chose, what my group chose, what anybody found, what a friend has. */
export function pickPlaylist(playlists: readonly GamePlaylist[]): GamePlaylist | null {
  for (const source of PLAYLIST_SOURCES) {
    const found = playlists.find((list) => list.source === source && isPlayable(list));
    if (found) return found;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const MOOD_QUERIES: Record<Motivation, string> = {
  risas_caos: 'fun upbeat party instrumental music',
  estrategia_cerebro: 'focus strategy instrumental music',
  cooperativo_equipo: 'epic adventure instrumental music',
  historia_inmersion: 'fantasy ambience music',
  cozy_relax: 'cozy relaxing instrumental music',
  tension_competitiva: 'tense dramatic instrumental music',
  reflejos_accion: 'energetic action instrumental music',
  deduccion_faroleo: 'mystery noir jazz ambience',
  creatividad_dibujo: 'playful creative instrumental music',
  rapido_filler: 'upbeat acoustic instrumental music',
};
const KIND_QUERIES: Record<GameKind, string> = {
  board: 'board game night background music',
  video: 'video game background music mix',
  party: 'fun party game background music',
  utility: 'game night background music',
};

/** «Catan: El Juego» is «Catan» for whoever names a video. */
const GENERIC_SUBTITLE =
  /(?<=\S)(?::|\s[-–—])\s*(?:el |the )?(?:juego(?: de (?:mesa|tablero|cartas))?|(?:board |card )?game)\s*$/iu;
const shortName = (title: string): string => title.replace(GENERIC_SUBTITLE, '');

const MUSIC_WORDS =
  /\b(?:music|musica|soundtracks?|ost|bso|bgm|banda sonora|score|themes?|songs?|cancion(?:es)?|ambien(?:t|ce|te)|ambiance|instrumental|playlist|lofi)\b/;
const TALK_WORDS =
  /\b(?:tutorial(?:es|s)?|how to|como (?:se )?jueg[ao]|como jugar|let ?s play|reviews?|resena|unboxing|walkthrough|playthrough|reaction|reaccion|explained|reglas|rules|chords|acordes|karaoke|lessons?|podcast)\b/;

/** Nothing on YouTube is called «Impostor» because of our game, so party games go by mood. */
export function musicQueries({ q, kind, mood }: MusicSearchQuery): { exact: string | null; themed: string | null } {
  if (kind === 'any') return { exact: q, themed: null };
  const name = shortName(q);
  const exact = kind === 'video' ? `${name} original soundtrack` : kind === 'board' ? `${name} board game music` : null;
  return { exact, themed: mood ? MOOD_QUERIES[mood] : KIND_QUERIES[kind] };
}

/** If every word of the game is in the name of the video. */
export function namesGame(videoTitle: string, gameTitle: string): boolean {
  const words = new Set(normalizeTitle(videoTitle).split(' '));
  return normalizeTitle(shortName(gameTitle)).split(' ').every((word) => words.has(word));
}

/** Tutorials, reviews and matches name the game too, and some are filed as music. */
export const isAboutPlaying = (videoTitle: string): boolean => TALK_WORDS.test(normalizeTitle(videoTitle));

export const isGameMusic = (videoTitle: string, gameTitle: string): boolean =>
  namesGame(videoTitle, gameTitle) && MUSIC_WORDS.test(normalizeTitle(videoTitle)) && !isAboutPlaying(videoTitle);

/** «3:32», or «1:02:05» from one hour on. */
export function formatDuration(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const minutes = Math.floor(seconds / 60);
  const rest = pad(seconds % 60);
  return minutes < 60 ? `${minutes}:${rest}` : `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${rest}`;
}
