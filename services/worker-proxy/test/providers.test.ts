import { externalGamesSchema, externalSyncResultSchema } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Env } from '../src/env.ts';
import { decodeText } from '../src/text.ts';
import { TtlCache } from '../src/ttl-cache.ts';
import collectionXml from './fixtures/bgg-collection.xml?raw';
import thingXml from './fixtures/bgg-thing.xml?raw';
import { setup, xml } from './helpers.ts';

let log: MockInstance;
beforeEach(() => { log = vi.spyOn(console, 'error').mockImplementation(() => undefined); });
afterEach(() => {
  // No log line may ever contain a key, whatever failed.
  expect(log.mock.calls.flat().join()).not.toMatch(/-secret/);
  vi.restoreAllMocks();
});

const COLLECTION = '/api/bgg/collection?username=ana';
const THING = '/api/bgg/thing?ids=325,13';
const OWNED = '/api/steam/owned?steamId=76561197960435530';
const SEARCH = '/api/igdb/search?q=portal';
const translate = (text: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ text }),
});

describe('missing secrets', () => {
  it.each<[string, string, keyof Env, RequestInit?]>([
    [COLLECTION, 'bgg', 'BGG_BEARER_TOKEN'],
    [THING, 'bgg', 'BGG_BEARER_TOKEN'],
    [OWNED, 'steam', 'STEAM_API_KEY'],
    [SEARCH, 'igdb', 'IGDB_CLIENT_ID'],
    ['/api/igdb/game/72', 'igdb', 'IGDB_CLIENT_SECRET'],
    ['/api/translate', 'deepl', 'DEEPL_API_KEY', translate('hi')],
  ])('%s answers 503', async (path, provider, key, init) => {
    const app = setup([], { [key]: '' });
    const response = await app.call(path, init);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'PROVIDER_NOT_CONFIGURED', provider });
    expect(app.calls).toHaveLength(0);
  });
});

describe('invalid input never reaches a provider', () => {
  it.each([
    '/api/bgg/collection',
    '/api/bgg/collection?username=a%26own%3D1',
    '/api/bgg/collection?username=..%2F..%2Fx',
    '/api/bgg/collection?username=ana&username=eva',
    '/api/bgg/collection?username=ana&extra=1',
    '/api/bgg/thing?ids=',
    '/api/bgg/thing?ids=13%26type%3Dx',
    `/api/bgg/thing?ids=${Array.from({ length: 21 }, (_, i) => i + 1).join()}`,
    '/api/steam/owned?steamId=123',
    '/api/steam/owned?steamId=http://169.254.169.254/',
    '/api/steam/owned?steamId=76561197960435530&key=x',
    '/api/igdb/search?q=a',
    '/api/igdb/search?q=%22%3B',
    `/api/igdb/search?q=${'a'.repeat(81)}`,
    '/api/igdb/game/72;',
    '/api/igdb/game/',
    '/api/igdb/game/https%3A%2F%2Fevil.example',
  ])('%s', async (path) => {
    const app = setup();
    const response = await app.call(path);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: 'INVALID_REQUEST' });
    expect(app.calls).toHaveLength(0);
  });
  it.each<[string, RequestInit]>([
    ['too long', translate('a'.repeat(4001))],
    ['empty', translate(' ')],
    ['not text', translate(5)],
    ['huge', translate('a'.repeat(200_000))],
    ['not JSON', { ...translate('a'), body: '{' }],
    ['a form', { ...translate('a'), headers: { 'Content-Type': 'text/plain' } }],
    ['extra fields', { ...translate('a'), body: '{"text":"a","target_lang":"FR"}' }],
    ['no body', { method: 'POST', headers: { 'Content-Type': 'application/json' } }],
  ])('translation: %s', async (_name, init) => {
    const app = setup();
    expect((await app.call('/api/translate', init)).status).toBe(400);
    expect(app.calls).toHaveLength(0);
  });
});

describe('failures shared by every provider', () => {
  const cases: [string, RequestInit?][] = [[COLLECTION], [OWNED], [SEARCH], ['/api/translate', translate('hi')]];
  it.each(cases)('%s: network, status, redirect and nonsense become 502', async (path, init) => {
    for (const answer of [
      new Error('offline'),
      new Response('secret detail', { status: 500 }),
      new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } }),
      new Response('nonsense'),
    ]) {
      const app = setup([answer]);
      const response = await app.call(path, init);
      expect(response.status).toBe(502);
      expect(await response.text()).not.toContain('secret detail');
      expect(app.calls.every((call) => call.init.redirect === 'manual')).toBe(true);
    }
  });
  it('stops reading an endless answer', async () => {
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(1_000_000).fill(97)); },
    });
    expect((await setup([new Response(endless)]).call(OWNED)).status).toBe(502);
  });
});

describe('BGG', () => {
  it('normalizes a collection', async () => {
    const app = setup([xml(collectionXml)]);
    const response = await app.call(COLLECTION);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const { entries } = externalSyncResultSchema.parse(await response.json());
    expect(app.calls[0]?.url).toBe('https://boardgamegeek.com/xmlapi2/collection?username=ana&stats=1');
    expect(app.calls[0]?.init.headers).toMatchObject({ Authorization: 'Bearer bgg-secret' });
    expect(entries.map((entry) => [entry.game.title, entry.status, entry.personal_rating])).toEqual([
      ['CATAN', 'owned_physical', 4],
      ['CATAN: Seafarers – 5-6', 'owned_physical', null],
      ['Brass: Birmingham', 'wishlist', null],
    ]);
    expect(entries[0]?.game).toMatchObject({ min_players: 3, max_players: 4, duration_min: 120, external_ids: { bgg_id: '13' } });
    expect(entries[0]?.game.cover_url).toMatch(/^https:\/\/cf\.geekdo-images\.com\/a__small/);
    expect(entries[1]?.game).toMatchObject({ standalone_playable: false, cover_url: null });
  });

  it('normalizes game details', async () => {
    const app = setup([xml(thingXml)]);
    const { games } = externalGamesSchema.parse(await (await app.call(THING)).json());
    expect(app.calls[0]?.url).toBe('https://boardgamegeek.com/xmlapi2/thing?id=13,325&stats=1');
    expect(games[0]).toMatchObject({
      title: 'CATAN', best_players: [4], min_age: 10, weight: 2.29, duration_min: 120, parents: [],
      motivations: ['estrategia_cerebro', 'cozy_relax'], multiplayer_mode: 'physical_one_copy',
      cover_url: 'https://cf.geekdo-images.com/a__small/pic2419375.jpg',
      description: "Trade, build & settle.\n\nRoll dice — it's fun.",
    });
    expect(games[1]).toMatchObject({
      standalone_playable: false, parents: [{ external_ids: { bgg_id: '13' }, title: 'CATAN' }],
      min_players: null, max_players: 6, weight: null, min_age: null, description: null, motivations: ['rapido_filler'],
    });
  });

  it('waits and retries while BGG prepares the answer', async () => {
    const app = setup([xml('<message>queued</message>', 202), xml('', 429), xml(collectionXml)]);
    expect((await app.call(COLLECTION)).status).toBe(200);
    expect(app.calls).toHaveLength(3);
    expect(app.sleeps).toEqual([5000, 10_000]);
  });
  it('gives up after a bounded number of attempts', async () => {
    const app = setup([xml('', 202)]);
    const response = await app.call(COLLECTION);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: 'PROVIDER_BUSY', provider: 'bgg' });
    expect(response.headers.get('Retry-After')).toBe('15');
    expect(app.calls).toHaveLength(3);
  });
  it('spaces out requests and refuses a long queue', async () => {
    const app = setup([xml('<items/>')]);
    for (const id of [1, 2, 3]) await app.call(`/api/bgg/thing?ids=${id}`);
    expect(app.sleeps).toEqual([5000, 5000]);
    app.freeze();
    const statuses = await Promise.all(
      Array.from({ length: 8 }, async (_, i) => (await app.call(`/api/bgg/thing?ids=${i + 10}`)).status),
    );
    expect(statuses).toContain(503);
  });
  it('remembers recent answers', async () => {
    const app = setup([xml(thingXml)]);
    await app.call('/api/bgg/thing?ids=13,325');
    await app.call('/api/bgg/thing?ids=325,13,13');
    expect(app.calls).toHaveLength(1);
  });
  it('asks only for the games that it does not know, and gives them all in order', async () => {
    const app = setup([xml(thingXml), xml('<items/>')]);
    await app.call(THING);
    const { games } = externalGamesSchema.parse(await (await app.call('/api/bgg/thing?ids=13,325,999')).json());
    expect(app.calls[1]?.url).toBe('https://boardgamegeek.com/xmlapi2/thing?id=999&stats=1');
    expect(games.map(({ external_ids }) => external_ids.bgg_id)).toEqual(['13', '325']);
    // Also that a number belongs to nobody.
    await app.call('/api/bgg/thing?ids=999');
    expect(app.calls).toHaveLength(2);
  });
  it('gives the same collection however the name is written', async () => {
    const app = setup([xml(collectionXml)]);
    const first: unknown = await (await app.call(COLLECTION)).json();
    expect(await (await app.call(COLLECTION.replace('ana', 'ANA'))).json()).toEqual(first);
    expect(app.calls).toHaveLength(1);
  });
  it('explains an unknown user and accepts an empty collection', async () => {
    const unknown = await setup([xml('<errors><error><message>Invalid username specified</message></error></errors>')]).call(COLLECTION);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ code: 'ACCOUNT_NOT_FOUND', provider: 'bgg' });
    const empty = await setup([xml('<items totalitems="0"></items>')]).call(COLLECTION);
    expect(await empty.json()).toEqual({ provider: 'bgg', entries: [] });
  });
  it.each([
    ['external entity', '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><items><item type="boardgame" id="1"><name type="primary" value="&a;"/></item></items>'],
    ['entity expansion', '<!DOCTYPE lolz [<!ENTITY a "lol"><!ENTITY b "&a;&a;">]><items/>'],
    ['lower case', '<!doctype x><items/>'],
    ['unknown document', '<html><body>login</body></html>'],
  ])('refuses %s', async (_name, body) => {
    const response = await setup([xml(body)]).call(COLLECTION);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('passwd');
  });
  it('skips a broken entry instead of failing', async () => {
    const body = '<items><item type="boardgame" id="13"/><item type="boardgame" id="325"><name type="primary" value="Go"/></item></items>';
    const { games } = externalGamesSchema.parse(await (await setup([xml(body)]).call(THING)).json());
    expect(games.map((game) => game.title)).toEqual(['Go']);
  });
});

describe('Steam', () => {
  it('normalizes the library with CDN covers', async () => {
    const app = setup([Response.json({ response: { game_count: 2, games: [
      { appid: 620, name: 'Portal 2', playtime_forever: 900, img_icon_url: 'abc' },
      { appid: 999, playtime_forever: 0 },
    ] } })]);
    const { entries } = externalSyncResultSchema.parse(await (await app.call(OWNED)).json());
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      platform_id: 'steam', status: 'owned_digital',
      game: {
        title: 'Portal 2', kind: 'video', external_ids: { steam_appid: '620' },
        cover_url: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/620/library_600x900.jpg',
      },
    });
    const url = new URL(app.calls[0]?.url ?? '');
    expect(url.host).toBe('api.steampowered.com');
    expect(url.searchParams.get('steamid')).toBe('76561197960435530');
  });
  it('tells a hidden profile from an empty library', async () => {
    const hidden = await setup([Response.json({ response: {} })]).call(OWNED);
    expect(hidden.status).toBe(422);
    expect(await hidden.json()).toEqual({ code: 'ACCOUNT_PRIVATE', provider: 'steam' });
    expect((await setup([Response.json({ response: { game_count: 0 } })]).call(OWNED)).status).toBe(200);
  });
  it('serves whoever tries again at once, and nothing older than a minute', async () => {
    const app = setup([Response.json({ response: { game_count: 0 } })]);
    await app.call(OWNED);
    await app.call(OWNED);
    expect(app.calls).toHaveLength(1);
    app.advance(60_001);
    await app.call(OWNED);
    expect(app.calls).toHaveLength(2);
  });
  it('reports a rate limit', async () => {
    expect((await setup([new Response('', { status: 429 })]).call(OWNED)).headers.get('Retry-After')).toBe('60');
  });
});

describe('IGDB', () => {
  const token = (value: string, expires = 5_000_000) =>
    Response.json({ access_token: value, expires_in: expires, token_type: 'bearer' });
  const portal = {
    id: 72, name: 'Portal 2', summary: ' A puzzle game. ', cover: { id: 1, image_id: 'co1rs4' },
    game_type: { id: 0, type: 'Main Game' }, genres: [{ id: 9, name: 'Puzzle' }, { id: 5, name: 'Shooter' }],
    themes: [{ id: 27, name: 'Comedy' }],
    game_modes: [{ id: 1, name: 'Single player' }, { id: 3, name: 'Co-operative' }, { id: 4, name: 'Split screen' }],
    multiplayer_modes: [{ id: 1, offlinecoopmax: 2, onlinecoopmax: 2, splitscreen: true, lancoop: false }],
    age_ratings: [
      { id: 1, organization: { id: 1, name: 'ESRB' }, rating_category: { id: 4, rating: 'E10' } },
      { id: 2, organization: { id: 2, name: 'PEGI' }, rating_category: { id: 9, rating: '12' } },
    ],
    external_games: [
      { id: 1, uid: 'abc', external_game_source: { id: 11, name: 'Microsoft' } },
      { id: 2, uid: '620', external_game_source: { id: 1, name: 'Steam' } },
    ],
  };
  const search = async (game: object) => {
    const response = await setup([token('t'), Response.json([game])]).call(SEARCH);
    return externalGamesSchema.parse(await response.json()).games[0];
  };

  it('signs in, searches and normalizes', async () => {
    const app = setup([token('t1'), Response.json([portal, { id: 'broken' }])]);
    const { games } = externalGamesSchema.parse(await (await app.call(SEARCH)).json());
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      title: 'Portal 2', kind: 'video', external_ids: { igdb_id: '72', steam_appid: '620' }, pegi_rating: 12,
      cover_url: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1rs4.jpg', description: 'A puzzle game.',
      min_players: 1, max_players: 2, multiplayer_mode: 'local_couch', standalone_playable: true,
      motivations: ['risas_caos', 'estrategia_cerebro', 'cooperativo_equipo', 'reflejos_accion'],
    });
    expect(app.calls.map((call) => call.url)).toEqual(['https://id.twitch.tv/oauth2/token', 'https://api.igdb.com/v4/games']);
    expect(String(app.calls[0]?.init.body)).toBe('client_id=igdb-id&client_secret=igdb-secret&grant_type=client_credentials');
    expect(app.calls[1]?.init.headers).toMatchObject({ 'Client-ID': 'igdb-id', Authorization: 'Bearer t1' });
  });
  it('cannot be tricked into another query', async () => {
    const app = setup([token('t1'), Response.json([])]);
    await app.call(`/api/igdb/search?q=${encodeURIComponent('zelda"; fields *; where id = 1; \\')}`);
    expect(app.calls[1]?.init.body).toMatch(/^search "zelda fields where id 1"; fields name,/);
  });
  it('reuses the token and the results, and renews the token before it expires', async () => {
    const app = setup([token('t1', 120), Response.json([]), Response.json([]), token('t2'), Response.json([])]);
    await app.call(SEARCH);
    await app.call(SEARCH);
    expect(app.calls).toHaveLength(2);
    await app.call('/api/igdb/game/72');
    expect(app.calls[2]?.init.body).toContain('where id = 72;');
    app.advance(60_000);
    await app.call('/api/igdb/game/73');
    expect(app.calls[4]?.init.headers).toMatchObject({ Authorization: 'Bearer t2' });
  });
  it('renews a revoked token once', async () => {
    const app = setup([token('t1'), new Response('', { status: 401 }), token('t2'), Response.json([portal])]);
    expect((await app.call(SEARCH)).status).toBe(200);
    expect(app.calls[3]?.init.headers).toMatchObject({ Authorization: 'Bearer t2' });
    const bad = setup([token('t1'), new Response('', { status: 401 }), token('t2'), new Response('', { status: 401 })]);
    expect((await bad.call(SEARCH)).status).toBe(502);
    expect(bad.calls).toHaveLength(4);
  });
  it('reports bad credentials, odd tokens and rate limits', async () => {
    expect((await setup([new Response('', { status: 403 })]).call(SEARCH)).status).toBe(502);
    expect((await setup([Response.json({ nope: 1 })]).call(SEARCH)).status).toBe(502);
    expect((await setup([token('t'), Response.json({ message: 'x' })]).call(SEARCH)).status).toBe(502);
    expect((await setup([token('t'), new Response('', { status: 429 })]).call(SEARCH)).status).toBe(503);
  });
  it.each([['Eighteen', 18], ['PEGI 16', 16], ['AO', null]])('reads the PEGI label %s', async (rating, expected) => {
    const game = await search({ id: 1, name: 'X', age_ratings: [{ organization: { name: 'PEGI' }, rating_category: { rating } }] });
    expect(game?.pegi_rating).toBe(expected);
  });
  it('tells online, single and unknown games apart', async () => {
    expect(await search({ id: 1, name: 'X', game_modes: [{ name: 'Multiplayer' }], multiplayer_modes: [{ onlinemax: 16 }] }))
      .toMatchObject({ multiplayer_mode: 'online_each_copy', max_players: 16, min_players: null });
    expect(await search({ id: 1, name: 'X', game_modes: [{ name: 'Single player' }] }))
      .toMatchObject({ multiplayer_mode: 'single', min_players: 1, max_players: 1 });
    expect(await search({ id: 1, name: 'X' })).toMatchObject({ multiplayer_mode: 'single', max_players: null, cover_url: null });
  });
  it('links downloadable content to its base game but not standalone expansions', async () => {
    const parent_game = { id: 5, name: 'Base' };
    expect(await search({ id: 1, name: 'X', parent_game, game_type: { type: 'DLC' } }))
      .toMatchObject({ standalone_playable: false, parents: [{ external_ids: { igdb_id: '5' }, title: 'Base' }] });
    expect(await search({ id: 1, name: 'X', parent_game, game_type: { type: 'Standalone Expansion' } }))
      .toMatchObject({ standalone_playable: true });
  });
});

describe('DeepL', () => {
  it('translates from English to Spanish', async () => {
    const app = setup([Response.json({ translations: [{ detected_source_language: 'EN', text: 'Hola' }] })]);
    const response = await app.call('/api/translate', translate(' Hello '));
    expect(await response.json()).toEqual({ text: 'Hola' });
    expect(app.calls[0]?.url).toBe('https://api-free.deepl.com/v2/translate');
    expect(app.calls[0]?.init.headers).toMatchObject({ Authorization: 'DeepL-Auth-Key deepl-secret' });
    expect(JSON.parse(String(app.calls[0]?.init.body))).toEqual({ text: ['Hello'], source_lang: 'EN', target_lang: 'ES' });
  });
  it('spends the letters of a text once', async () => {
    const app = setup([Response.json({ translations: [{ text: 'Hola' }] })]);
    await app.call('/api/translate', translate('Hello'));
    expect(await (await app.call('/api/translate', translate('Hello'))).json()).toEqual({ text: 'Hola' });
    expect(app.calls).toHaveLength(1);
  });
  it('accepts the longest text even fully escaped', async () => {
    const app = setup([Response.json({ translations: [{ text: 'x' }] })]);
    const body = `{"text":"${'\\u00e9'.repeat(4000)}"}`;
    expect((await app.call('/api/translate', { ...translate(''), body })).status).toBe(200);
  });
  it('separates an exhausted quota from a busy service', async () => {
    const quota = await setup([new Response('', { status: 456 })]).call('/api/translate', translate('hi'));
    expect([quota.status, await quota.json()]).toEqual([503, { code: 'PROVIDER_QUOTA', provider: 'deepl' }]);
    const busy = await setup([new Response('', { status: 429 })]).call('/api/translate', translate('hi'));
    expect(await busy.json()).toEqual({ code: 'PROVIDER_BUSY', provider: 'deepl' });
  });
});

describe('helpers', () => {
  it('decodes entities and drops tags', () => {
    expect(decodeText('a&#x41;&#0;&unknown;&NBSP;<script>x</script><br/>b')).toBe('aA&unknown; x\nb');
  });
  it('keeps the cache within its size and time', () => {
    let now = 0;
    const cache = new TtlCache<number>(2, () => now);
    cache.set('a', 1, 10);
    cache.set('b', 2, 100);
    cache.set('c', 3, 100);
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([undefined, 2, 3]);
    now = 100;
    expect(cache.get('b')).toBeUndefined();
  });
});
