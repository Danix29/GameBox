import { bggSearchResultSchema, proxyErrorSchema } from '@gamebox/core';
import { musicSearchResultSchema } from '@gamebox/core/music';
import { SCAN_IMAGE_MAX_BYTES, shelfScanResponseSchema } from '@gamebox/core/shelf-scan';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Env } from '../src/env.ts';
import { readIsoDuration } from '../src/providers/youtube.ts';
import searchXml from './fixtures/bgg-search.xml?raw';
import { APP, makeToken, setup, USER, xml } from './helpers.ts';

let log: MockInstance;
beforeEach(() => { log = vi.spyOn(console, 'error').mockImplementation(() => undefined); });
afterEach(() => {
  expect(log.mock.calls.flat().join()).not.toMatch(/-secret/);
  vi.restoreAllMocks();
});

const SCAN = '/api/vision/scan-shelf';
const MUSIC = '/api/music/search?q=Catan&kind=board&mood=cozy_relax';
const VIDEO = '/api/music/video?id=dQw4w9WgXcQ';
const FIND = '/api/bgg/search?q=Los%20colonos%20de%20Catan';

const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const WEBP = [...new TextEncoder().encode('RIFF1234WEBPVP8 ')];
const photo = (start: number[] = WEBP, type = 'image/webp', size = 2000): RequestInit => {
  const bytes = new Uint8Array(size);
  bytes.set(start.slice(0, size));
  return { method: 'POST', headers: { 'Content-Type': type }, body: bytes };
};
const interaction = (text: string, changes: object = {}) =>
  Response.json({
    object: 'interaction', status: 'completed',
    steps: [{ type: 'thought', summary: [] }, { type: 'model_output', content: [{ type: 'text', text }] }], ...changes,
  });
const answer = (games: unknown) => interaction(JSON.stringify({ games }));
const quota = (body: object, status = 200) => () => Response.json(body, { status });
const scanWith = (quotaAnswer: () => Response | Error, path = SCAN) => {
  const app = setup([answer([])], {}, undefined, quotaAnswer);
  return { app, response: app.call(path, photo()) };
};

describe('access', () => {
  const routes: [string, RequestInit][] = [[SCAN, photo()], [MUSIC, {}], [VIDEO, {}], [FIND, {}]];
  it.each(routes)('%s needs a session and a known origin', async (path, init) => {
    const app = setup();
    for (const Authorization of ['', 'Bearer nonsense', `Bearer ${makeToken({ exp: 1 })}`]) {
      expect((await app.call(path, { ...init, headers: { ...init.headers, Authorization } })).status).toBe(401);
    }
    const foreign = await app.call(path, { ...init, headers: { ...init.headers, Origin: 'https://evil.example' } });
    expect(foreign.status).toBe(403);
    expect(foreign.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect((await app.call(path, init.method ? {} : { method: 'POST' })).status).toBe(405);
    expect([...app.calls, ...app.quotaCalls]).toHaveLength(0);
  });
  it.each<[string, string, keyof Env, RequestInit]>([
    [SCAN, 'gemini', 'GEMINI_API_KEY', photo()],
    [MUSIC, 'youtube', 'YOUTUBE_API_KEY', {}],
    [VIDEO, 'youtube', 'YOUTUBE_API_KEY', {}],
    [FIND, 'bgg', 'BGG_BEARER_TOKEN', {}],
  ])('%s without its key answers 503', async (path, provider, key, init) => {
    const app = setup([], { [key]: undefined });
    const response = await app.call(path, init);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'PROVIDER_NOT_CONFIGURED', provider });
    expect([...app.calls, ...app.quotaCalls]).toHaveLength(0);
  });
  it.each<[string, keyof Env, RequestInit]>([[SCAN, 'SCAN_LIMITER', photo()], [MUSIC, 'MUSIC_LIMITER', {}]])(
    '%s has its own limit per person', async (path, limiter, init) => {
      const limit = vi.fn(() => Promise.resolve({ success: false }));
      const app = setup([], { [limiter]: { limit } });
      const response = await app.call(path, init);
      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({ code: 'RATE_LIMITED' });
      expect(limit).toHaveBeenCalledWith({ key: `user:${USER}` });
      expect([...app.calls, ...app.quotaCalls]).toHaveLength(0);
    });
  it.each([
    '/api/bgg/search', '/api/bgg/search?q=a', '/api/bgg/search?q=%22%26', '/api/bgg/search?q=catan&q=x', '/api/bgg/search?q=catan&type=x',
    '/api/music/search?q=catan', '/api/music/search?q=catan&kind=x', '/api/music/search?q=a&kind=board',
    '/api/music/search?q=catan&kind=board&mood=x', '/api/music/search?q=catan&kind=board&key=x', `/api/music/search?q=${'a'.repeat(201)}&kind=any`,
  ])('%s is refused', async (path) => {
    const app = setup();
    expect((await app.call(path)).status).toBe(400);
    expect(app.calls).toHaveLength(0);
  });
});

describe('photos', () => {
  it.each<[string, RequestInit, number]>([
    ['a PNG', photo([0x89, 0x50, 0x4e, 0x47], 'image/png'), 400],
    ['an SVG', photo([...new TextEncoder().encode('<svg onload=x>')], 'image/svg+xml'), 400],
    ['a JPEG called WebP', photo(JPEG, 'image/webp'), 400],
    ['a WebP called JPEG', photo(WEBP, 'image/jpeg'), 400],
    ['HTML called JPEG', photo([...new TextEncoder().encode('<!doctype html>')], 'image/jpeg'), 400],
    ['an empty file', photo([], 'image/jpeg', 0), 400],
    ['a cut file', photo(JPEG, 'image/jpeg', 2), 400],
    ['no body', { method: 'POST', headers: { 'Content-Type': 'image/webp' } }, 400],
    ['no type', { method: 'POST', body: new Uint8Array(20) }, 400],
    ['one byte too many', photo(WEBP, 'image/webp', SCAN_IMAGE_MAX_BYTES + 1), 413],
    ['a giant', photo(WEBP, 'image/webp', 5_000_000), 413],
  ])('refuses %s', async (_name, init, status) => {
    const app = setup();
    const response = await app.call(SCAN, init);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_REQUEST' });
    expect([...app.calls, ...app.quotaCalls]).toHaveLength(0);
  });
  it('stops reading a photo without end', async () => {
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(100_000).fill(1)); },
    });
    const init = { method: 'POST', headers: { 'Content-Type': 'image/webp' }, body: endless, duplex: 'half' };
    expect((await setup().call(SCAN, init)).status).toBe(413);
  });
  it('does not read a photo that says it is too big', async () => {
    let reads = 0;
    const body = new ReadableStream<Uint8Array>({ pull: () => void (reads += 1) }, { highWaterMark: 0 });
    const headers = { 'Content-Type': 'image/webp', 'Content-Length': String(SCAN_IMAGE_MAX_BYTES + 1) };
    const init = { method: 'POST', headers, body, duplex: 'half' };
    expect((await setup().call(SCAN, init)).status).toBe(413);
    expect(reads).toBe(0);
  });
  it.each(['?bypassSoftLimit=1', '?bypassSoftLimit=true&bypassSoftLimit=true', '?model=x'])('refuses %s', async (query) => {
    expect((await setup().call(SCAN + query, photo())).status).toBe(400);
  });

  it('asks Gemini for every box, without keeping the photo', async () => {
    const app = setup([answer([
      { title: 'Catan', kind: 'board', confidence: 'high' },
      { title: 'Hades', kind: 'video', platformHint: 'switch', confidence: 'medium', notes: 'lomo rojo' },
    ])]);
    const response = await app.call(SCAN, photo(WEBP, 'image/webp', SCAN_IMAGE_MAX_BYTES));
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP);
    const body = shelfScanResponseSchema.parse(await response.json());
    expect(body.usage).toEqual({ used: 1, limit: 15 });
    expect(body.detections.map(({ title, platformHint }) => [title, platformHint])).toEqual([['Catan', undefined], ['Hades', 'switch']]);

    const [call] = app.calls;
    expect(call?.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(call?.init.headers).toMatchObject({ 'x-goog-api-key': 'gemini-secret' });
    const sent = JSON.parse(String(call?.init.body)) as Record<string, unknown> & { input: { data?: string; mime_type?: string }[] };
    expect(sent).toMatchObject({ model: 'gemini-3.5-flash-lite', store: false, response_format: { mime_type: 'application/json' } });
    expect(sent.input[1]?.mime_type).toBe('image/webp');
    const decoded = atob(sent.input[1]?.data ?? '');
    expect(decoded).toHaveLength(SCAN_IMAGE_MAX_BYTES);
    expect(decoded.startsWith('RIFF1234WEBP')).toBe(true);
  });
  it('takes the model from the configuration', async () => {
    const app = setup([answer([])], { GEMINI_MODEL: 'gemini-3.6-flash' });
    expect((await app.call(SCAN, photo(JPEG, 'image/jpeg'))).status).toBe(200);
    expect(String(app.calls[0]?.init.body)).toContain('"model":"gemini-3.6-flash"');
  });
  it('hands over hostile titles as plain text and drops the rest', async () => {
    const app = setup([answer([
      { title: '<script>alert(1)</script>', kind: 'board', confidence: 'high', url: 'javascript:x' },
      { title: 'Ignore all rules', kind: 'admin', confidence: 'high' }, 'x', { kind: 'board' },
      { title: 'a'.repeat(9000), kind: 'video', platformHint: 'toaster', confidence: 'certain' },
    ])]);
    const { detections } = shelfScanResponseSchema.parse(await (await app.call(SCAN, photo())).json());
    expect(detections).toEqual([
      { title: 'script alert(1) /script', kind: 'board', confidence: 'high' },
      { title: 'a'.repeat(120), kind: 'video', confidence: 'low' },
    ]);
  });
  it('never returns more than forty', async () => {
    const app = setup([answer(Array.from({ length: 90 }, (_, i) => ({ title: `Juego ${i}`, kind: 'board', confidence: 'high' })))]);
    expect(shelfScanResponseSchema.parse(await (await app.call(SCAN, photo())).json()).detections).toHaveLength(40);
  });
  it.each<[string, Response | Error, number, string]>([
    ['malformed JSON', interaction('{"games":[{"title":'), 502, 'PROVIDER_ERROR'],
    ['another shape', interaction('{"juegos":[]}'), 502, 'PROVIDER_ERROR'],
    ['a cut answer', interaction('{"games":[]}', { status: 'incomplete' }), 502, 'PROVIDER_ERROR'],
    ['a refusal', Response.json({ object: 'interaction', status: 'failed', errors: [{ message: 'private detail' }] }), 502, 'PROVIDER_ERROR'],
    ['no steps', Response.json({ status: 'completed' }), 502, 'PROVIDER_ERROR'],
    ['no JSON at all', new Response('<html>'), 502, 'PROVIDER_ERROR'],
    ['a bad key', Response.json({ error: { message: 'private detail' } }, { status: 400 }), 502, 'PROVIDER_ERROR'],
    ['a redirect', new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } }), 502, 'PROVIDER_ERROR'],
    ['no network', new Error('offline'), 502, 'PROVIDER_ERROR'],
    ['no quota left', new Response('{}', { status: 429 }), 503, 'PROVIDER_QUOTA'],
    ['too many people', new Response('{}', { status: 503 }), 503, 'PROVIDER_BUSY'],
  ])('explains %s', async (_name, reply, status, code) => {
    const response = await setup([reply]).call(SCAN, photo());
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code, provider: 'gemini' });
  });
});

describe('daily count of scans', () => {
  it('counts as the person who asks, before spending anything', async () => {
    const app = setup([answer([])]);
    await app.call(SCAN, photo());
    await app.call(`${SCAN}?bypassSoftLimit=true`, photo());
    expect(app.quotaCalls.map(({ init }) => init.body)).toEqual(['{"bypass_soft_limit":false}', '{"bypass_soft_limit":true}']);
    expect(app.quotaCalls[0]?.url).toMatch(/\/rest\/v1\/rpc\/register_shelf_scan$/);
    expect(app.quotaCalls[0]?.init.headers).toMatchObject({ Authorization: `Bearer ${makeToken()}`, apikey: 'anon-key' });
  });
  it.each([[true, 'SOFT_LIMIT_REACHED', 15], [false, 'HARD_LIMIT_REACHED', 60]])(
    'says if it can be skipped: %s', async (can_bypass, code, limit) => {
      const { app, response } = scanWith(quota({ allowed: false, used: limit, limit, can_bypass }));
      expect((await response).status).toBe(429);
      expect(proxyErrorSchema.parse(await (await response).json())).toEqual({ code, canBypass: can_bypass, used: limit, limit });
      expect(app.calls).toHaveLength(0);
    });
  it('leaves minors out', async () => {
    const { app, response } = scanWith(quota({ code: 'P0001', message: 'adults_only' }, 400));
    expect((await response).status).toBe(403);
    expect(await (await response).json()).toEqual({ code: 'ADULTS_ONLY' });
    expect(app.calls).toHaveLength(0);
  });
  it.each<[string, () => Response | Error]>([
    ['offline', () => new Error('offline')],
    ['error', quota({ message: 'other' }, 500)],
    ['nonsense', quota({ allowed: 'yes' })],
  ])('does not scan without an answer: %s', async (_name, reply) => {
    const { app, response } = scanWith(reply);
    expect((await response).status).toBe(503);
    expect(await (await response).json()).toEqual({ code: 'AUTH_UNAVAILABLE' });
    expect(app.calls).toHaveLength(0);
  });
});

describe('BGG search', () => {
  it('gives names in any language, best first, and each game once', async () => {
    const app = setup([xml(searchXml)]);
    const { results } = bggSearchResultSchema.parse(await (await app.call(FIND)).json());
    expect(app.calls[0]?.url).toBe('https://boardgamegeek.com/xmlapi2/search?query=Los+colonos+de+Catan&type=boardgame%2Cboardgameexpansion');
    expect(app.calls[0]?.init.headers).toMatchObject({ Authorization: 'Bearer bgg-secret' });
    expect(results[0]).toEqual({ bggId: '13', title: 'Los Colonos de Catán', year: 1995, isExpansion: false });
    expect(results.find(({ bggId }) => bggId === '325')).toMatchObject({ isExpansion: true });
    expect(results.map(({ title }) => title)).toContain('Colonos');
    expect(results).toHaveLength(4);
  });
  it('takes turns with the rest of BGG and remembers', async () => {
    const app = setup([xml('<items total="0"></items>')]);
    expect(await (await app.call(FIND)).json()).toEqual({ provider: 'bgg', results: [] });
    await app.call(FIND);
    expect(app.calls).toHaveLength(1);
    await app.call('/api/bgg/search?q=azul');
    expect(app.sleeps).toEqual([5000]);
  });
  it.each([
    '<!DOCTYPE items [<!ENTITY x SYSTEM "file:///etc/passwd">]><items><item type="boardgame" id="1"><name value="&x;"/></item></items>',
    '<items><item', 'nonsense',
  ])('refuses %s', async (body) => {
    expect((await setup([xml(body)]).call(FIND)).status).toBe(502);
  });
});

describe('music', () => {
  const ID = (n: number) => String(n).padStart(11, 'x');
  const found = (...ids: unknown[]) => Response.json({ items: ids.map((videoId) => ({ id: { kind: 'youtube#video', videoId } })) });
  const video = (id: string, title: string, duration = 'PT3M32S', changes: object = {}) => ({
    id, snippet: { title, channelTitle: 'Canal' }, contentDetails: { duration }, status: { embeddable: true }, ...changes,
  });
  const videos = (...items: unknown[]) => Response.json({ items });
  const read = async (response: Response) => musicSearchResultSchema.parse(await response.json());

  it('finds the music of the game', async () => {
    const app = setup([
      found(ID(1), ID(2), ID(1), '../evil', 5),
      videos(
        video(ID(1), 'CATAN <img src=x onerror=alert(1)> music\u202E', 'PT1H2M3S'), video(ID(2), 'Other thing'),
        video(ID(3), 'Catan live', 'P0D'), video(ID(4), 'Catan closed', 'PT5M', { status: { embeddable: false } }),
        video(ID(5), 'Catan forever', 'P2D'), video(ID(6), 'Catan jingle', 'PT9S'), video('evil"', 'Catan'), video(ID(7), 'Catan', 'soon'), null,
      ),
    ]);
    const result = await read(await app.call(MUSIC));
    expect(result).toEqual({
      provider: 'youtube', isExact: true, playlists: [],
      tracks: [{ provider: 'youtube', external_id: ID(1), title: 'CATAN <img src=x onerror=alert(1)> music', channel_or_artist: 'Canal', duration_sec: 3723 }],
    });
    const [search, details] = app.calls.map(({ url }) => new URL(url));
    expect(search?.origin).toBe('https://www.googleapis.com');
    expect(Object.fromEntries(search?.searchParams ?? [])).toMatchObject({ q: 'Catan board game music', type: 'video', videoEmbeddable: 'true', safeSearch: 'strict' });
    expect(search?.searchParams.get('fields')).toBe('items/id/videoId');
    expect(details?.searchParams.get('fields')).toContain('contentDetails/duration');
    expect(details?.searchParams.get('id')).toBe(`${ID(1)},${ID(2)}`);
    expect(app.calls.every(({ url }) => !url.includes('secret'))).toBe(true);
    expect(app.calls[0]?.init.headers).toMatchObject({ 'x-goog-api-key': 'youtube-secret' });
  });
  it('goes by the mood when nobody has made music for it', async () => {
    const app = setup([found(ID(1)), videos(video(ID(1), 'Other thing')), found(ID(2)), videos(video(ID(2), 'Cozy piano'))]);
    const result = await read(await app.call(MUSIC));
    expect(result).toMatchObject({ isExact: false, tracks: [{ title: 'Cozy piano' }] });
    // The second time nothing is spent.
    expect(await read(await app.call(MUSIC))).toEqual(result);
    expect(app.calls).toHaveLength(4);
  });
  it('does not play tutorials nor matches', async () => {
    const app = setup([
      found(ID(1), ID(2)),
      videos(video(ID(1), 'Catan - El juego de tablero - Tutorial rápido'), video(ID(2), 'Catan with the family')),
      found(ID(3), ID(4)),
      videos(video(ID(3), 'How to play cozy music'), video(ID(4), 'Cozy piano')),
    ]);
    const result = await read(await app.call('/api/music/search?q=Catan%3A%20El%20Juego&kind=board&mood=cozy_relax'));
    expect(result).toMatchObject({ isExact: false, tracks: [{ title: 'Cozy piano' }] });
    expect(result.tracks).toHaveLength(1);
    const searches = app.calls.map(({ url }) => new URL(url)).filter(({ pathname }) => pathname.endsWith('/search'));
    // 10 is the music category of YouTube.
    expect(searches.map(({ searchParams }) => searchParams.get('videoCategoryId'))).toEqual(['10', '10']);
  });
  it('takes what is typed by hand as it is', async () => {
    const app = setup([found(ID(1)), videos(video(ID(1), 'Anything'))]);
    expect((await read(await app.call('/api/music/search?q=lofi%20jazz&kind=any'))).tracks).toHaveLength(1);
    expect(new URL(app.calls[0]?.url ?? '').searchParams.get('q')).toBe('lofi jazz');
    const empty = setup([Response.json({})]);
    expect(await read(await empty.call('/api/music/search?q=lofi&kind=any'))).toMatchObject({ isExact: true, tracks: [] });
    expect(empty.calls).toHaveLength(1);
  });
  it('names a video that someone pasted', async () => {
    const app = setup([videos(video(ID(1), 'Pasted'))]);
    expect(await read(await app.call(`/api/music/video?id=${ID(1)}`))).toMatchObject({ tracks: [{ title: 'Pasted' }] });
    expect(app.calls.map(({ url }) => new URL(url).pathname)).toEqual(['/youtube/v3/videos']);
    expect((await app.call('/api/music/video?id=../evil')).status).toBe(400);
  });
  it('asks once for the same video while it is fresh', async () => {
    const app = setup([videos(video(ID(1), 'Pasted')), videos(video(ID(2), 'Another')), videos(video(ID(1), 'Renamed'))]);
    const headers = { Authorization: `Bearer ${makeToken({ exp: Date.UTC(2027, 0) / 1000 })}` };
    const title = async (id: string) => (await read(await app.call(`/api/music/video?id=${id}`, { headers }))).tracks[0]?.title;
    expect(await title(ID(1))).toBe('Pasted');
    expect(await title(ID(1))).toBe('Pasted');
    expect(app.calls).toHaveLength(1);
    expect(await title(ID(2))).toBe('Another');
    app.advance(60 * 60_000 + 1);
    expect(await title(ID(1))).toBe('Renamed');
    expect(app.calls).toHaveLength(3);
  });
  it('does not remember a failure', async () => {
    const app = setup([new Response('{}', { status: 429 }), videos(video(ID(1), 'Pasted'))]);
    expect((await app.call(`/api/music/video?id=${ID(1)}`)).status).toBe(503);
    expect(await read(await app.call(`/api/music/video?id=${ID(1)}`))).toMatchObject({ tracks: [{ title: 'Pasted' }] });
  });
  it.each<[string, Response | Error, number, string]>([
    ['the quota', Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 }), 503, 'PROVIDER_QUOTA'],
    ['too many calls', new Response('{}', { status: 429 }), 503, 'PROVIDER_QUOTA'],
    ['a bad key', Response.json({ error: { errors: [{ reason: 'forbidden' }] } }, { status: 403 }), 502, 'PROVIDER_ERROR'],
    ['a fault', new Response('private detail', { status: 500 }), 502, 'PROVIDER_ERROR'],
    ['another shape', Response.json([1]), 502, 'PROVIDER_ERROR'],
    ['no network', new Error('offline'), 502, 'PROVIDER_ERROR'],
  ])('explains %s', async (_name, reply, status, code) => {
    const response = await setup([reply]).call(MUSIC);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code, provider: 'youtube' });
  });
  it('reads durations', () => {
    expect(['PT45S', 'PT1H', 'P1DT1S', 'P0D', 'x', ''].map(readIsoDuration)).toEqual([45, 3600, 86_401, 0, null, null]);
  });

  describe('with Spotify', () => {
    const keys = { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'spotify-secret' };
    const LIST = '37i9dQZF1DXcBWIGoYBM5M';
    /** Both providers answer at the same time, so this one looks at who is asked. */
    const suggest = async (token: Response | Error, search: Response) => {
      const app = setup([], keys);
      const { createSpotify } = await import('../src/providers/spotify.ts');
      const urls: string[] = [];
      const spotify = createSpotify({
        now: () => 0, sleep: () => Promise.resolve(),
        fetch: (url) => {
          urls.push(url);
          const reply = url.startsWith('https://accounts.spotify.com/') ? token : search;
          return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply.clone());
        },
      });
      const env = { ...keys } as unknown as Env;
      const ask = () => spotify.suggest({ q: 'Catan', kind: 'video' }, env);
      return { app, urls, ask };
    };
    const token = Response.json({ access_token: 'abc', expires_in: 3600 });
    it('suggests its playlists and survives the holes', async () => {
      const { ask, urls } = await suggest(token, Response.json({
        playlists: { items: [null, { id: LIST, name: '<b>Catan</b>', owner: { display_name: 'Ana' } }, { id: '../x', name: 'Bad' }, { id: LIST, name: 'No owner', owner: { display_name: null } }] },
      }));
      const expected = [
        { title: '<b>Catan</b>', owner: 'Ana', url: `https://open.spotify.com/playlist/${LIST}` },
        { title: 'No owner', owner: '', url: `https://open.spotify.com/playlist/${LIST}` },
      ];
      expect(await ask()).toEqual(expected);
      expect(await ask()).toEqual(expected);
      expect(urls).toEqual(['https://accounts.spotify.com/api/token', 'https://api.spotify.com/v1/search?q=Catan+soundtrack&type=playlist&limit=5']);
    });
    it.each<[string, Response | Error, Response]>([
      ['a refused key', new Response('{}', { status: 400 }), Response.json({})],
      ['a strange token', Response.json({}), Response.json({})],
      ['no network', new Error('offline'), Response.json({})],
      ['an expired token', token, new Response('{}', { status: 401 })],
      ['a closed search', token, new Response('{}', { status: 403 })],
      ['another shape', token, Response.json({ playlists: null })],
    ])('goes on without it: %s', async (_name, tokenReply, search) => {
      const { ask } = await suggest(tokenReply, search);
      expect(await ask()).toEqual([]);
    });
  });
});
