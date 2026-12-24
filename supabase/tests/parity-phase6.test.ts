/** What Phase 6 has both in the database and in the client has to be the same in both. */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BUILTIN_PARTY_GAMES,
  BUILTIN_SLUGS,
  DEFAULT_RECOMMENDER_FILTERS,
  gameSchema,
  type BuiltinSlug,
} from '../../packages/core/src/index.ts';
import { hangoutResultsSchema, hangoutsSchema } from '../../packages/core/src/hangouts/plans.ts';
import {
  bracketSchema,
  createKnockout,
  createLeague,
  recordResult,
  type Bracket,
} from '../../packages/core/src/hangouts/tournament.ts';
import { packInputSchema, partyPackSchema, readBuiltinPack, type BuiltinPack } from '../../packages/core/src/party/packs.ts';
import { secretSchema } from '../../packages/core/src/party/secrets.ts';
import { PACK_TIERS, PARTY_RULES } from '../../packages/core/src/party/types.ts';
import { balancedRoles } from '../../packages/core/src/party/werewolf.ts';
import { createDatabase } from './database.ts';

let db: PGlite;
const accounts: string[] = [];
const people: string[] = [];
let group = '';

const as = async (person: number) => {
  await db.exec(`reset role; select set_config('request.jwt.claims',
    '{"sub": "${accounts[person]}", "role": "authenticated"}', false); set role authenticated;`);
};
const call = async (sql: string, values: unknown[] = []): Promise<unknown> => {
  const { rows } = await db.query<{ result: unknown }>(`select ${sql} as result`, values);
  return rows[0]?.result;
};
const asJson = (value: unknown) => JSON.stringify(value);
const loadPack = async (game: BuiltinSlug) => {
  const { PACK } = (await import(`../../packages/core/src/party/packs/${game}.ts`)) as { PACK: BuiltinPack };
  return PACK;
};

beforeAll(async () => {
  db = await createDatabase();
  for (let n = 0; n < 8; n += 1) {
    const { rows } = await db.query<{ id: string }>(
      'insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2) returning id',
      [`p${n}@test.test`, asJson({ username: `persona_${n}` })]);
    accounts.push(rows[0]?.id ?? '');
    people.push(String(await call('(select id from public.profiles where auth_user_id = $1)', [accounts[n]])));
  }
  await as(0);
  const { rows } = await db.query<{ id: string; invite_code: string }>(`select id, invite_code from public.create_group('Mesa')`);
  group = rows[0]?.id ?? '';
  for (let n = 1; n < 8; n += 1) {
    await as(n);
    await db.query('select public.join_group_by_code($1)', [rows[0]?.invite_code]);
  }
}, 60_000);
afterAll(() => db.close());

describe('parity of Phase 6 between the database and packages/core', () => {
  it('has the same eight games', async () => {
    await as(0);
    await db.exec('reset role');
    const { rows } = await db.query<{ game: Record<string, unknown> }>(
      `select to_jsonb(g) - 'created_by_profile_id' as game from public.games g
       where g.external_ids ? 'builtin_slug' order by g.id`);
    expect(rows.map(({ game }) => gameSchema.parse({ ...game, is_mine: false }))).toEqual(
      BUILTIN_PARTY_GAMES.map((game) => ({ ...game, created_at: expect.any(String), updated_at: expect.any(String) })));
  });

  it('accepts and refuses the same packs', async () => {
    await as(0);
    for (const game of BUILTIN_SLUGS) {
      const pack = await loadPack(game);
      for (const tier of PACK_TIERS) {
        const input = {
          id: crypto.randomUUID(), game_type: game, title: 'Copia', age_tier: tier,
          words: readBuiltinPack(game, pack, tier), owner_group_id: null, visibility: 'private',
        };
        expect(packInputSchema.safeParse(input).success, `${game} ${tier}`).toBe(true);
        await call('public.save_party_pack($1)', [asJson(input)]);
      }
    }
    expect(((await call('public.list_party_packs()')) as unknown[]).map((pack) => partyPackSchema.parse(pack))).toHaveLength(24);
    const card = { text: 'Playa', list: ['sol', 'mar', 'agua'] };
    const broken: [BuiltinSlug, unknown][] = [
      ['tabu', [{ text: 'Playa' }]], ['espia', [{ text: 'Playa', list: ['a', 'b'] }]], ['mimica', [{ ...card, more: 1 }]],
      ['mimica', [{ text: 'a'.repeat(61) }]], ['hombres_lobo', [{ text: 'a'.repeat(161) }]], ['mimica', []], ['mimica', {}],
      ['mimica', [{ text: ' ' }]], ['mimica', [{ text: 1 }]], ['mimica', [{ text: 'a', list: [] }]], ['mimica', [{ text: 'a', hint: '' }]],
      ['tabu', [{ text: 'a', list: ['b', 'c', ''] }]], ['tabu', [{ text: 'a', list: Array(13).fill('b') }]],
      ['mimica', Array.from({ length: 501 }, (_, n) => ({ text: `w${n}` }))],
    ];
    for (const [game, words] of broken) {
      const input = { id: crypto.randomUUID(), game_type: game, title: 'x', age_tier: 'kids', words, owner_group_id: null, visibility: 'private' };
      expect(packInputSchema.safeParse(input).success, asJson(words).slice(0, 60)).toBe(false);
      await expect(call('public.save_party_pack($1)', [asJson(input)])).rejects.toThrow('invalid_pack');
    }
  });

  it('deals the same roles and the shapes the client reads', async () => {
    await db.exec('reset role');
    for (let players = 5; players <= 20; players += 1) {
      const roles = (await call('to_jsonb(private.werewolf_roles($1))', [players])) as string[];
      expect(roles.sort(), String(players)).toEqual(balancedRoles(players).sort());
    }
    for (const game of ['impostor', 'espia', 'hombres_lobo', 'quien_soy', 'codenames'] as const) {
      await as(0);
      const room = await call('public.create_live_table($1)', [game]);
      const code = await call('(select code from public.live_table_rooms where id = $1)', [room]);
      for (let n = 1; n < 8; n += 1) {
        await as(n);
        await call('public.join_live_table($1)', [code]);
      }
      await as(0);
      const ids: string[] = [];
      for (let n = 0; n < 8; n += 1) {
        await as(n);
        ids.push(((await call('public.get_live_table($1)', [room])) as { my_member_id: string }).my_member_id);
      }
      await as(0);
      const cards = readBuiltinPack(game, await loadPack(game), 'family');
      expect(cards.length).toBeGreaterThanOrEqual(PARTY_RULES[game].minCards);
      const setup = { tier: 'family', cards, options: { impostors: 2, showsHint: true, red: ids.slice(0, 4), blue: ids.slice(4) } };
      await call('public.deal_table_round($1, $2)', [room, asJson(setup)]);
      const secrets = [];
      for (let n = 0; n < 8; n += 1) {
        await as(n);
        const { my_secret } = (await call('public.get_live_table($1)', [room])) as { my_secret: unknown };
        secrets.push(secretSchema.parse(my_secret));
        expect(secrets.at(-1)).toEqual(my_secret);
      }
      if (game === 'impostor') expect(secrets.filter((secret) => 'role' in secret && secret.role === 'impostor')).toHaveLength(2);
      if (game === 'espia') expect(secrets.filter((secret) => 'role' in secret && secret.role === 'spy')).toHaveLength(1);
      if (game === 'quien_soy') {
        secrets.forEach((secret, n) => expect('others' in secret && Object.keys(secret.others).sort()).toEqual(ids.filter((_, m) => m !== n).sort()));
      }
      // The one who hosts tells the story, and knows exactly what the others hold.
      if (game === 'hombres_lobo') {
        const [narrator, ...others] = secrets;
        expect(narrator).toMatchObject({ role: 'narrator' });
        const roles = narrator && 'roles' in narrator ? narrator.roles : {};
        expect(others.map((secret) => 'role' in secret && secret.role)).toEqual(ids.slice(1).map((id) => roles[id]));
      }
      if (game === 'codenames') {
        expect(secrets.map((secret) => 'role' in secret && secret.role === 'spymaster')).toEqual(ids.map((_, n) => n % 4 === 0));
      }
    }
  });

  it('accepts the brackets the client makes and refuses broken ones', async () => {
    await db.exec('reset role');
    const isBracket = (bracket: unknown) => call('private.is_bracket($1::jsonb)', [asJson(bracket)]);
    const guests = Array.from({ length: 64 }, (_, n) => ({ profile_id: null, name: `J${n}` }));
    for (const size of [2, 3, 5, 8, 20, 64]) {
      const made = [createKnockout(guests.slice(0, size)), createLeague(guests.slice(0, size))].filter((b) => b !== null);
      for (const bracket of made) {
        const match = bracket.matches.find(({ home, away }) => home && away);
        const played = recordResult(bracket, match?.id ?? '', 2, 1);
        expect([bracketSchema.safeParse(played).success, await isBracket(bracket), await isBracket(played)]).toEqual([true, true, true]);
      }
    }
    const good = createLeague(guests.slice(0, 3)) as Bracket;
    const [first] = good.matches;
    for (const broken of [
      null, [], {}, { ...good, format: 'x' }, { ...good, players: [] }, { ...good, more: 1 }, { ...good, matches: [] },
      { ...good, players: [...good.players, good.players[0]] }, { ...good, matches: [{ ...first, home: 'p9' }] },
      { ...good, matches: [{ ...first, home_score: 1 }] }, { ...good, matches: [{ ...first, winner: 'p9' }] },
      { ...good, matches: [{ ...first, home_score: -1, away_score: 0 }] }, { ...good, matches: [{ ...first, id: '<b>' }] },
    ]) {
      expect(await isBracket(broken), asJson(broken)).toBe(false);
    }
  });

  it('answers what the client reads about a hangout', async () => {
    await as(0);
    const [me, friend] = people.map((profile_id, n) => ({ profile_id, name: `P${n}` }));
    const guest = { profile_id: null, name: 'Vecino' };
    const id = () => crypto.randomUUID();
    const [expense, poll, list] = [id(), id(), id()];
    const changes = [
      { type: 'expense', data: { id: expense, title: 'Cena', category: 'hangout', kind: 'expense', amount_cents: 1000, split: 'equal',
        paid_by: guest, spent_at: '2026-12-22T20:00:00.000Z', shares: [
          { ...me, amount_cents: 334, settled_at: null }, { ...friend, amount_cents: 333, settled_at: null }, { ...guest, amount_cents: 333, settled_at: null }] } },
      { type: 'tournament', data: { id: id(), title: 'Liga', bracket: createLeague([me, friend, guest].filter((x) => x !== undefined)) } },
      { type: 'poll', data: { id: poll, question: '¿Dónde?', topic: 'place', is_multiple: true, options: [{ id: 'o1', text: 'Casa' }, { id: 'o2', text: 'Bar' }] } },
      { type: 'vote', id: poll, option_ids: ['o1', 'o2'] },
      { type: 'list', data: { id: list, title: 'Comida' } },
      { type: 'item', list_id: list, data: { id: id(), text: 'Pan' } },
      { type: 'expense', data: { id: id(), title: '', shares: [] } },
    ];
    const results = hangoutResultsSchema.parse(await call('public.push_hangout_changes($1, $2)', [group, asJson(changes)]));
    expect(results.map(({ status }) => status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'rejected']);
    const hangouts = hangoutsSchema.parse(await call('public.get_hangouts($1)', [group]));
    expect(hangouts.expenses[0]).toMatchObject({ id: expense, amount_cents: 1000, paid_by: guest, can_manage: true });
    expect(hangouts.expenses[0]?.shares.map(({ amount_cents }) => amount_cents)).toEqual([334, 333, 333]);
    expect(hangouts.tournaments[0]?.bracket.matches).toHaveLength(3);
    expect(hangouts.polls[0]?.votes[0]?.option_ids).toEqual(['o1', 'o2']);
    expect(hangouts.lists[0]?.items[0]).toMatchObject({ text: 'Pan', assigned_to: null });
  });

  it('knows every filter of the recommender', async () => {
    await db.exec('reset role');
    const filters: Record<string, unknown> = { ...DEFAULT_RECOMMENDER_FILTERS };
    delete filters.playerCount;
    expect(await call('private.check_tinder_filters($1::jsonb)', [asJson({ ...filters, includeBuiltinParty: true })])).toMatchObject({
      includeBuiltinParty: true,
    });
  });
});
