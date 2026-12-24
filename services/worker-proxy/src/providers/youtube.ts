import {
  isAboutPlaying,
  isGameMusic,
  musicQueries,
  TRACK_SECONDS_MAX,
  TRACK_TITLE_MAX,
  trackSchema,
  youtubeIdSchema,
  type MusicSearchQuery,
  type Track,
} from '@gamebox/core/music';
import * as z from 'zod/mini';
import type { Deps } from '../env.ts';
import { ProxyError } from '../errors.ts';
import { TtlCache } from '../ttl-cache.ts';
import { callProvider, providerFailure, readProviderJson } from '../upstream.ts';

const API = 'https://www.googleapis.com/youtube/v3';
/** Each search takes one of the hundred that the whole project has per day. */
const CACHE_TTL_MS = 12 * 60 * 60_000;
/** Short: the title or the permission to embed it may change. */
const VIDEO_TTL_MS = 60 * 60_000;
const RESULTS = 25;
const TRACKS_WANTED = 15;
/** Shorter ones are trailers of trailers and sound effects. */
const MIN_SECONDS = 45;
/** «Music», the same number in every country. */
const MUSIC_CATEGORY = '10';

/** Without this, each answer also brings descriptions, labels and five sizes of thumbnail. */
const FOUND_FIELDS = 'items/id/videoId';
const VIDEO_FIELDS = 'items(id,snippet(title,channelTitle),contentDetails/duration,status/embeddable)';

const searchSchema = z.object({ items: z._default(z.array(z.unknown()), []) });
const foundSchema = z.object({ id: z.object({ videoId: youtubeIdSchema }) });
const videoSchema = z.object({
  id: youtubeIdSchema,
  snippet: z.object({ title: z.string(), channelTitle: z.catch(z.string(), '') }),
  contentDetails: z.object({ duration: z.string() }),
  status: z.optional(z.object({ embeddable: z.optional(z.boolean()) })),
});
const quotaSchema = z.object({ error: z.object({ errors: z.array(z.object({ reason: z.string() })) }) });
const QUOTA_REASONS = new Set(['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded']);

/** «PT1H2M3S» in seconds. Live broadcasts say «P0D» and count as nothing. */
export function readIsoDuration(text: string): number | null {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text);
  if (!parts) return null;
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = parts.slice(1).map((part) => Number(part ?? 0));
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
}

const plain = (text: string, max: number) => text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function toTrack(row: unknown): Track[] {
  const video = videoSchema.safeParse(row).data;
  const duration = video && readIsoDuration(video.contentDetails.duration);
  if (!video || !duration || duration < MIN_SECONDS || duration > TRACK_SECONDS_MAX || video.status?.embeddable === false) {
    return [];
  }
  const track = trackSchema.safeParse({
    provider: 'youtube',
    external_id: video.id,
    title: plain(video.snippet.title, TRACK_TITLE_MAX),
    channel_or_artist: plain(video.snippet.channelTitle, 200) || null,
    duration_sec: duration,
  });
  return track.success ? [track.data] : [];
}

export function createYoutube(deps: Deps) {
  const cache = new TtlCache<Track[]>(300, deps.now);
  const videos = new TtlCache<Track[]>(300, deps.now);

  async function read(path: string, values: Record<string, string>, apiKey: string): Promise<unknown[]> {
    const url = `${API}/${path}?${new URLSearchParams(values).toString()}`;
    const response = await callProvider(deps, 'youtube', url, {
      // In a header, so that no log of addresses can hold it.
      headers: { 'x-goog-api-key': apiKey, Accept: 'application/json' },
    });
    if (response.status === 403 || response.status === 429) {
      const reasons = quotaSchema.safeParse(await readProviderJson('youtube', response)).data?.error.errors ?? [];
      if (response.status === 429 || reasons.some(({ reason }) => QUOTA_REASONS.has(reason))) {
        throw new ProxyError(503, 'PROVIDER_QUOTA', { provider: 'youtube' });
      }
    }
    if (!response.ok) throw providerFailure('youtube', response);
    const body = searchSchema.safeParse(await readProviderJson('youtube', response)).data;
    if (!body) throw providerFailure('youtube', response);
    return body.items;
  }

  const describe = async (ids: readonly string[], apiKey: string): Promise<Track[]> =>
    (await read('videos', { part: 'snippet,contentDetails,status', fields: VIDEO_FIELDS, id: ids.join(',') }, apiKey)).flatMap(toTrack);

  async function find(text: string, apiKey: string): Promise<Track[]> {
    const key = text.toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;
    const found = await read(
      'search',
      {
        part: 'snippet', type: 'video', videoCategoryId: MUSIC_CATEGORY, videoEmbeddable: 'true', videoSyndicated: 'true', safeSearch: 'strict',
        maxResults: String(RESULTS), fields: FOUND_FIELDS, q: text,
      },
      apiKey,
    );
    const ids = [...new Set(found.flatMap((row) => foundSchema.safeParse(row).data?.id.videoId ?? []))];
    // The search does not say how long they are.
    const tracks = ids.length > 0 ? await describe(ids, apiKey) : [];
    cache.set(key, tracks, CACHE_TTL_MS);
    return tracks;
  }

  return {
    /** One video that someone pasted. It does not touch the hundred searches. */
    async video(id: string, apiKey: string): Promise<{ isExact: boolean; tracks: Track[] }> {
      const cached = videos.get(id);
      if (cached) return { isExact: true, tracks: cached };
      const tracks = await describe([id], apiKey);
      videos.set(id, tracks, VIDEO_TTL_MS);
      return { isExact: true, tracks };
    },

    /** The music of the game, or music with its mood when nobody has named a video after it. */
    async search(query: MusicSearchQuery, apiKey: string): Promise<{ isExact: boolean; tracks: Track[] }> {
      const { exact, themed } = musicQueries(query);
      if (exact) {
        const found = await find(exact, apiKey);
        const tracks = themed ? found.filter(({ title }) => isGameMusic(title, query.q)) : found;
        if (tracks.length > 0 || !themed) return { isExact: true, tracks: tracks.slice(0, TRACKS_WANTED) };
      }
      const ambient = themed ? (await find(themed, apiKey)).filter(({ title }) => !isAboutPlaying(title)) : [];
      return { isExact: false, tracks: ambient.slice(0, TRACKS_WANTED) };
    },
  };
}
