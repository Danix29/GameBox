import {
  bggSearchResultSchema,
  bggUsernameSchema,
  coverUrlSchema,
  createExternalGame,
  externalGameSchema,
  inferMotivationsFromTags,
  intInRange,
  TRANSLATE_TEXT_MAX,
  type BggSearchResult,
  type ExternalGame,
  type ExternalGames,
  type ExternalSyncResult,
} from '@gamebox/core';
import { rankMatches } from '@gamebox/core/shelf-scan';
import { XMLParser } from 'fast-xml-parser';
import * as z from 'zod/mini';
import type { Deps } from '../env.ts';
import { ProxyError, providerBusy } from '../errors.ts';
import { decodeText } from '../text.ts';
import { TtlCache } from '../ttl-cache.ts';
import { callProvider, providerFailure, readProviderText } from '../upstream.ts';

const API = 'https://boardgamegeek.com/xmlapi2';
/** BGG asks for about one request every five seconds. */
const INTERVAL_MS = 5000;
const MAX_WAIT_MS = 20_000;
/** Pauses after a 202 "your request is queued" or a 429. */
const RETRY_DELAYS_MS = [5000, 10_000];
const CACHE_TTL_MS = 10 * 60_000;
const FILLER_MAX_MINUTES = 20;
const SEARCH_MAX = 20;

export const collectionQuerySchema = z.strictObject({ username: bggUsernameSchema.check(z.minLength(2)) });
export const thingQuerySchema = z.strictObject({
  ids: z.pipe(z.string().check(z.regex(/^[1-9][0-9]{0,9}(,[1-9][0-9]{0,9}){0,19}$/)), z.transform((ids) => [...new Set(ids.split(','))].sort())),
});

const LISTS = new Set(['item', 'link', 'name', 'poll', 'results', 'result', 'error']);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  htmlEntities: true,
  isArray: (name, _path, _isLeaf, isAttribute) => !isAttribute && LISTS.has(name),
});

/** Elements with attributes come as objects, plain ones as text, repeated ones as lists. */
const textSchema = z.union([z.string(), z.pipe(z.object({ '#text': z.string() }), z.transform((node) => node['#text']))]);
const valueSchema = z.pipe(z.object({ value: z.string() }), z.transform((node) => node.value));
const optionalText = z.catch(z.optional(textSchema), undefined);
const optionalValue = z.catch(z.optional(valueSchema), undefined);
const flag = z.pipe(z.optional(z.string()), z.transform((value) => value === '1'));

const collectionItemSchema = z.object({
  objectid: z.string(),
  subtype: z.optional(z.string()),
  name: z.array(textSchema).check(z.minLength(1)),
  thumbnail: optionalText,
  stats: z.optional(z.object({
    minplayers: z.optional(z.string()),
    maxplayers: z.optional(z.string()),
    playingtime: z.optional(z.string()),
    rating: optionalValue,
  })),
  status: z.object({ own: flag, wishlist: flag }),
});

const thingSchema = z.object({
  type: z.string(),
  id: z.string(),
  name: z.array(z.object({ type: z.string(), value: z.string() })).check(z.minLength(1)),
  thumbnail: optionalText,
  description: optionalText,
  minplayers: optionalValue,
  maxplayers: optionalValue,
  playingtime: optionalValue,
  minage: optionalValue,
  poll: z.catch(z._default(z.array(
    z.object({
      name: z.string(),
      results: z._default(z.array(
        z.object({
          numplayers: z.optional(z.string()),
          result: z._default(z.array(z.object({ value: z.string(), numvotes: z.string() })), []),
        }),
      ), []),
    }),
  ), []), []),
  link: z._default(z.array(z.object({ type: z.string(), id: z.string(), value: z.string(), inbound: z.optional(z.string()) })), []),
  statistics: z.catch(z.optional(z.object({ ratings: z.object({ averageweight: optionalValue }) })), undefined),
});

const foundSchema = z.object({
  type: z.string(),
  id: z.string(),
  name: z.array(z.object({ value: z.string() })).check(z.minLength(1)),
  yearpublished: optionalValue,
});

const documentSchema = z.object({
  items: z.optional(z.union([z.literal(''), z.object({ item: z._default(z.array(z.unknown()), []) })])),
  errors: z.optional(z.object({ error: z.array(z.object({ message: textSchema })) })),
});

function parseItems(xml: string, response: Response): unknown[] {
  // BGG never sends a DTD. Refusing them removes entity expansion and external entities.
  if (/<!(DOCTYPE|ENTITY)/i.test(xml)) throw providerFailure('bgg', response);
  let parsed: unknown;
  try {
    parsed = parser.parse(xml);
  } catch {
    throw providerFailure('bgg', response);
  }
  const document = documentSchema.safeParse(parsed).data;
  if (document?.errors?.error.some(({ message }) => /invalid username/i.test(message))) {
    throw new ProxyError(404, 'ACCOUNT_NOT_FOUND', { provider: 'bgg' });
  }
  if (document?.items === undefined) throw providerFailure('bgg', response);
  return document.items === '' ? [] : document.items.item;
}

const valid = <T>(schema: z.ZodMiniType<T>, values: readonly unknown[]): T[] =>
  values.flatMap((value) => schema.safeParse(value).data ?? []);

const coverFrom = (url: string | undefined) =>
  coverUrlSchema.safeParse(url?.trim().replace(/^\/\//, 'https://')).data ?? null;

function playerRange(min: string | undefined, max: string | undefined) {
  const min_players = intInRange(min, 1, 999);
  const max_players = intInRange(max, 1, 999);
  const inverted = min_players !== null && max_players !== null && min_players > max_players;
  return { min_players, max_players: inverted ? null : max_players };
}

/** Player counts that more people voted "Best" than any other answer. "4+" is skipped. */
function bestPlayers(polls: z.infer<typeof thingSchema>['poll']): number[] | null {
  const results = polls.find((poll) => poll.name === 'suggested_numplayers')?.results ?? [];
  const best = results.flatMap(({ numplayers, result }) => {
    const votes = new Map(result.map(({ value, numvotes }) => [value, Number(numvotes)]));
    const bestVotes = votes.get('Best') ?? 0;
    const isBest =
      bestVotes > (votes.get('Recommended') ?? 0) && bestVotes > (votes.get('Not Recommended') ?? 0);
    return isBest ? (intInRange(numplayers, 1, 999) ?? []) : [];
  });
  return best.length > 0 ? best.slice(0, 20) : null;
}

function toGame(thing: z.infer<typeof thingSchema>): ExternalGame {
  const duration = intInRange(thing.playingtime, 1, 10_000);
  const weight = Number(thing.statistics?.ratings.averageweight);
  const linked = (type: string) => thing.link.filter((link) => link.type === type);
  const tags = [...linked('boardgamecategory'), ...linked('boardgamemechanic')].map((link) => link.value);
  if (duration !== null && duration <= FILLER_MAX_MINUTES) tags.push('Filler');
  const isExpansion = thing.type === 'boardgameexpansion';

  return createExternalGame({
    kind: 'board',
    title: decodeText(thing.name.find((name) => name.type === 'primary')?.value ?? '').slice(0, 200),
    external_ids: { bgg_id: thing.id },
    cover_url: coverFrom(thing.thumbnail),
    ...playerRange(thing.minplayers, thing.maxplayers),
    best_players: bestPlayers(thing.poll),
    min_age: intInRange(thing.minage, 1, 21),
    duration_min: duration,
    weight: weight >= 1 && weight <= 5 ? Math.round(weight * 100) / 100 : null,
    motivations: inferMotivationsFromTags(tags),
    description: decodeText(thing.description ?? '').slice(0, TRANSLATE_TEXT_MAX) || null,
    standalone_playable: !isExpansion,
    // On an expansion, "inbound" links point to the games it expands.
    parents: isExpansion
      ? linked('boardgameexpansion')
          .filter((link) => link.inbound === 'true')
          .map((link) => ({ external_ids: { bgg_id: link.id }, title: decodeText(link.value).slice(0, 200) }))
      : [],
  });
}

export function createBgg(deps: Deps) {
  // What we make of each answer, and not the answer: it is far smaller, and it is made once.
  const collections = new TtlCache<ExternalSyncResult>(50, deps.now);
  const searches = new TtlCache<BggSearchResult>(200, deps.now);
  /** Null when BGG has none with that number. */
  const games = new TtlCache<ExternalGame | null>(1000, deps.now);
  let nextSlot = 0;

  /** Spaces out calls by reserving times, so requests never wait on each other's promises. */
  async function waitForSlot(): Promise<void> {
    const start = Math.max(deps.now(), nextSlot);
    const wait = start - deps.now();
    if (wait > MAX_WAIT_MS) throw providerBusy('bgg', Math.ceil(wait / 1000));
    nextSlot = start + INTERVAL_MS;
    if (wait > 0) await deps.sleep(wait);
  }

  async function load(path: string, token: string): Promise<unknown[]> {
    for (const delay of [...RETRY_DELAYS_MS, null]) {
      await waitForSlot();
      const response = await callProvider(deps, 'bgg', `${API}${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/xml' },
      });
      if (response.status === 200) {
        return parseItems(await readProviderText('bgg', response), response);
      }
      if (response.status !== 202 && response.status !== 429) throw providerFailure('bgg', response);
      if (delay !== null) await deps.sleep(delay);
    }
    throw providerBusy('bgg', 15);
  }

  return {
    async collection(username: string, token: string): Promise<ExternalSyncResult> {
      const key = username.toLowerCase();
      const cached = collections.get(key);
      if (cached) return cached;
      const query = new URLSearchParams({ username, stats: '1' });
      const items = await load(`/collection?${query.toString()}`, token);
      const entries = valid(collectionItemSchema, items).flatMap((item) => {
        if (!item.status.own && !item.status.wishlist) return [];
        const rating = Number(item.stats?.rating);
        const game = externalGameSchema.safeParse(
          createExternalGame({
            kind: 'board',
            title: decodeText(item.name[0] ?? '').slice(0, 200),
            external_ids: { bgg_id: item.objectid },
            cover_url: coverFrom(item.thumbnail),
            ...playerRange(item.stats?.minplayers, item.stats?.maxplayers),
            duration_min: intInRange(item.stats?.playingtime, 1, 10_000),
            standalone_playable: item.subtype !== 'boardgameexpansion',
          }),
        );
        if (!game.success) return [];
        return {
          game: game.data,
          platform_id: 'physical_board',
          status: item.status.own ? ('owned_physical' as const) : ('wishlist' as const),
          // BGG rates from 1 to 10, GameBox from 1 to 5.
          personal_rating: rating >= 1 && rating <= 10 ? Math.max(1, Math.round(rating / 2)) : null,
        };
      });
      const collection: ExternalSyncResult = { provider: 'bgg', entries };
      collections.set(key, collection, CACHE_TTL_MS);
      return collection;
    },

    /** Names in any language, best first. BGG lists an expansion twice, once as a plain game. */
    async search(text: string, token: string): Promise<BggSearchResult> {
      const key = text.toLowerCase();
      const cached = searches.get(key);
      if (cached) return cached;
      const query = new URLSearchParams({ query: text, type: 'boardgame,boardgameexpansion' });
      const seen = new Set<string>();
      const found = valid(foundSchema, await load(`/search?${query.toString()}`, token));
      const expansions = new Set(found.flatMap(({ type, id }) => (type === 'boardgameexpansion' ? [id] : [])));
      const results = found.flatMap(({ id, name, yearpublished }) => {
        if (seen.has(id)) return [];
        seen.add(id);
        return {
          bggId: id,
          title: decodeText(name[0]?.value ?? '').slice(0, 200),
          year: intInRange(yearpublished, -10_000, 3000),
          isExpansion: expansions.has(id),
        };
      });
      const answer: BggSearchResult = {
        provider: 'bgg',
        results: rankMatches(text, valid(bggSearchResultSchema.shape.results.def.element, results)).slice(0, SEARCH_MAX),
      };
      searches.set(key, answer, CACHE_TTL_MS);
      return answer;
    },

    async things(ids: readonly string[], token: string): Promise<ExternalGames> {
      const missing = ids.filter((id) => games.get(id) === undefined);
      const fresh = new Map<string, ExternalGame>();
      if (missing.length > 0) {
        const items = await load(`/thing?id=${missing.join(',')}&stats=1`, token);
        for (const thing of valid(thingSchema, items)) {
          const game = externalGameSchema.safeParse(toGame(thing)).data;
          if (game) fresh.set(thing.id, game);
        }
        for (const id of missing) games.set(id, fresh.get(id) ?? null, CACHE_TTL_MS);
      }
      return { provider: 'bgg', games: ids.flatMap((id) => fresh.get(id) ?? games.get(id) ?? []) };
    },
  };
}
