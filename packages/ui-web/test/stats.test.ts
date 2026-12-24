import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { NOTIFICATION_KINDS, type AchievementMetric, type PlayerRating } from '@gamebox/core';
import { describe, expect, it, vi } from 'vitest';
import { formatMinutes } from '../src/lib/labels.ts';
import { noticeHash } from '../src/lib/notice-link.ts';
import { decodeKey, detectPush } from '../src/lib/push.ts';
import { matchRoute } from '../src/lib/routes.ts';
import {
  fromDraft,
  fromSession,
  makeRow,
  nameStrangers,
  rankByScore,
  toInput,
  togglePeople,
  type PlayFields,
} from '../src/modules/stats/form.ts';
import { toLocalInput } from '../src/lib/dates.ts';
import { describeRule, toAchievementInput, type AchievementDraft } from '../src/modules/stats/rules.ts';
import {
  filterSessions,
  groupByMonth,
  listCompanions,
  playsByMonth,
  listPlayedGames,
  listPlayers,
  NO_FILTER,
  summarizeGame,
} from '../src/modules/stats/summary.ts';
import { buildTrend, nearestIndex } from '../src/modules/stats/trend.ts';
import { parseView, viewHash, type StatsView } from '../src/modules/stats/view.ts';
import { ME, uuid } from './fixtures.ts';
import { makePlayer, makeSession, OTHER } from './play-fixtures.ts';

const NOW = new Date('2026-12-22T20:00:00Z');
const me = { id: ME, name: 'Ana' };
const game = { id: uuid(1), title: 'Catan', kind: 'board' as const, cover_url: null, weight: 2.3, motivations: [] };
const fields = (changes: Partial<PlayFields> = {}): PlayFields => ({
  ...fromDraft({ game, groupId: null, players: null }, me, NOW),
  ...changes,
});
const send = (changes: Partial<PlayFields> = {}) => toInput(uuid(0x700), fields(changes), NOW);

describe('addresses', () => {
  it.each<StatsView>([
    { name: 'new' },
    { name: 'edit', id: uuid(3) },
    { name: 'tab', tab: 'resumen' },
    { name: 'tab', tab: 'logros' },
  ])('come back the same: %o', (view) => {
    expect(parseView(viewHash(view))).toEqual(view);
    expect(matchRoute(viewHash(view)).path).toBe('/partidas');
  });
  it('ignores what makes no sense', () => {
    expect(parseView('#/partidas?ver=otra&editar=x')).toEqual({ name: 'tab', tab: 'resumen' });
  });
});

describe('writing a match down', () => {
  it('starts with me and with what the other section already knew', () => {
    expect(fields().players).toMatchObject([{ profileId: ME, name: 'Ana' }]);
    const players = [
      { id: ME, name: 'Ana', isGuest: false },
      { id: 'guest-1', name: 'Berto', isGuest: true },
    ];
    const draft = fromDraft({ game, groupId: uuid(9), players }, me, NOW);
    expect(draft.players.map(({ profileId, name }) => [profileId, name])).toEqual([
      [ME, 'Ana'],
      [null, 'Berto'],
    ]);
    expect(draft.visibility).toBe('group');
  });
  it('sends only what the kind of match uses', () => {
    const players = [{ ...makeRow({ profileId: ME, name: 'Ana' }), isWinner: true, rank: 1 }];
    const versus = send({ players, coopWon: true, difficulty: 'Héroe' });
    expect(versus).toMatchObject({ is_coop: false, coop_won: null, difficulty_level: null });
    expect(versus.participants[0]).toMatchObject({ is_winner: true, rank: 1 });
    const coop = send({ players, isCoop: true, coopWon: false, difficulty: ' Héroe ' });
    expect(coop).toMatchObject({ is_coop: true, coop_won: false, difficulty_level: 'Héroe' });
    expect(coop.participants[0]).toMatchObject({ is_winner: false, rank: null });
  });
  it('keeps the moment, whatever the time zone', () => {
    expect(new Date(send().played_at).getTime()).toBe(NOW.getTime());
    expect(toLocalInput(NOW)).toMatch(/^2026-12-2\dT\d\d:00$/);
  });
  it.each<[string, Partial<PlayFields>]>([
    ['Elige a qué', { game: null }],
    ['al menos a una', { players: [] }],
    ['caben 30', { players: Array.from({ length: 31 }, (_, n) => makeRow({ profileId: null, name: `P${n}` })) }],
    ['qué día', { playedAt: '' }],
    ['no ha llegado', { playedAt: '2027-01-01T10:00' }],
    ['La duración', { minutes: 0 }],
    ['Los puestos', { players: [{ ...makeRow({ profileId: ME, name: 'Ana' }), rank: 1.5 }] }],
    ['Hay algún dato', { players: [makeRow({ profileId: ME, name: 'Ana' }, 'a'), makeRow({ profileId: ME, name: 'Ana' }, 'b')] }],
  ])('explains what is wrong: %s', (message, changes) => {
    expect(() => send(changes)).toThrow(message);
  });
  it('is not only for a group that is no longer chosen', () => {
    expect(send({ visibility: 'group' }).visibility).toBe('friends');
  });
  it('edits an existing match without losing anything', () => {
    const session = makeSession({
      game,
      duration_actual_min: 70,
      notes: 'Remontada',
      participants: [makePlayer({ rank: 1, is_winner: true, fun_rating: 4, faction_or_role: 'Rojo' })],
    });
    const input = toInput(uuid(0x700), fromSession(session), NOW);
    expect(input).toMatchObject({ duration_actual_min: 70, notes: 'Remontada', played_at: session.played_at });
    expect(input.participants[0]).toMatchObject({ rank: 1, fun_rating: 4, faction_or_role: 'Rojo' });
  });
  it('gives places by points, sharing the ties', () => {
    const rows = [10, 30, null, 30].map((score, n) => ({ ...makeRow({ profileId: null, name: `P${n}` }), score }));
    expect(rankByScore(rows).map(({ rank, isWinner }) => [rank, isWinner])).toEqual([
      [3, false], [1, true], [null, false], [1, true],
    ]);
  });
  it('adds a whole group at once and takes it out the same way', () => {
    const group = [me, { id: OTHER, name: 'Leo' }];
    const all = togglePeople(fields().players, group);
    expect(all.map(({ profileId }) => profileId)).toEqual([ME, OTHER]);
    expect(togglePeople(all, group)).toEqual([]);
  });
  it('leaves strangers from a room as a name', () => {
    const rows = [me, { id: OTHER, name: 'Leo' }].map(({ id, name }) => makeRow({ profileId: id, name }));
    expect(nameStrangers(rows, new Set([ME])).map(({ profileId, name }) => [profileId, name])).toEqual([
      [ME, 'Ana'],
      [null, 'Leo'],
    ]);
  });
});

describe('figures', () => {
  const sessions = [
    makeSession({
      id: uuid(0x811), game, duration_actual_min: 50, group_id: uuid(9),
      participants: [
        makePlayer({ fun_rating: 5, perceived_weight: 2 }),
        makePlayer({ id: uuid(0x91), profile_id: OTHER, name: 'Leo', fun_rating: 4 }),
        makePlayer({ id: uuid(0x92), profile_id: null, name: 'Berto' }),
      ],
    }),
    makeSession({ id: uuid(0x812), game, duration_actual_min: 71, is_coop: true }),
    makeSession({ id: uuid(0x813), game_id: uuid(2) }),
  ];
  const rating = (profile_id: string, elo: number, games_played = 3): PlayerRating => ({
    profile_id, game_id: uuid(1), elo, games_played, wins: 1, coop_played: 0, coop_wins: 0,
    current_win_streak: 0, best_win_streak: 1, updated_at: '2026-12-20T18:00:00Z',
  });
  const found = (filter: Partial<typeof NO_FILTER>) =>
    filterSessions(sessions, { ...NO_FILTER, ...filter }).length;

  it('filters the history by any mix', () => {
    expect([found({}), found({ gameId: uuid(1) }), found({ personId: OTHER }), found({ groupId: uuid(9) })]).toEqual([3, 2, 1, 1]);
    expect([found({ mode: 'coop' }), found({ mode: 'versus' }), found({ mode: 'coop', personId: OTHER })]).toEqual([1, 2, 0]);
  });
  it('searches games, people and notes', () => {
    expect([found({ text: 'cátan' }), found({ text: 'leo' }), found({ text: 'nadie' }), found({ text: '  ' })]).toEqual([2, 1, 0, 3]);
  });
  it('counts the matches of each month, the empty ones included', () => {
    const on = (played_at: string) => makeSession({ played_at });
    const months = playsByMonth(
      [on('2026-12-20T18:00:00Z'), on('2026-12-02T18:00:00Z'), on('2026-02-10T18:00:00Z'), on('2025-12-10T18:00:00Z')],
      ME, new Date(2026, 11, 24),
    );
    expect(months).toHaveLength(12);
    expect(months.map(({ plays }) => plays)).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
    expect(playsByMonth([on('2026-12-20T18:00:00Z')], OTHER, new Date(2026, 11, 24)).every(({ plays }) => plays === 0)).toBe(true);
  });
  it('knows who one plays with the most', () => {
    const with_ = (...ids: string[]) =>
      makeSession({ participants: [makePlayer(), ...ids.map((id) => makePlayer({ profile_id: id, name: id === OTHER ? 'Leo' : 'Eva' }))] });
    expect(listCompanions([with_(OTHER), with_(OTHER, uuid(0xee)), makeSession()], ME).map(({ name, plays }) => [name, plays]))
      .toEqual([['Leo', 2], ['Eva', 1]]);
  });
  it('puts the matches of a month together', () => {
    const on = (played_at: string) => makeSession({ played_at });
    expect(groupByMonth([on('2026-12-20T18:00:00Z'), on('2026-12-02T18:00:00Z'), on('2026-02-10T18:00:00Z')]).map(({ sessions: list }) => list.length))
      .toEqual([2, 1]);
  });
  it('lists games with a name and people with a profile', () => {
    expect(listPlayedGames(sessions).map(({ title }) => title)).toEqual(['Catan']);
    expect(listPlayers(sessions, me)).toEqual([me, { id: OTHER, name: 'Leo' }]);
  });
  it('sums a game up, with the best on top', () => {
    const ratings = [rating(ME, 990), rating(OTHER, 1010), rating(uuid(0xdd), 1500), rating(ME, 2000, 0)];
    const summary = summarizeGame(sessions, ratings, uuid(1));
    expect(summary).toMatchObject({ plays: 2, avgMinutes: 61, avgFun: 4.5, avgWeight: 2 });
    expect(summary.ranking.map(({ name }) => name)).toEqual(['Leo', 'Ana']);
    expect(summarizeGame([], [], uuid(1))).toMatchObject({ plays: 0, avgMinutes: null, avgFun: null });
  });
  it('writes times as people say them', () => {
    expect([45, 60, 135].map(formatMinutes)).toEqual(['45\u00a0min', '1\u00a0h', '2\u00a0h 15\u00a0min']);
  });
});

describe('the line of ratings', () => {
  const at = (elo: number) => ({ elo, playedAt: '2026-12-20T18:00:00Z' });
  it('fits the box, with round numbers on the axis', () => {
    const { points, ticks, path } = buildTrend([at(1000), at(1016), at(984)], 200, 100);
    expect(points.map(({ x }) => x)).toEqual([0, 100, 200]);
    expect(ticks.map(({ elo }) => elo)).toEqual([980, 1000, 1020]);
    expect(points.every(({ y }) => y >= 0 && y <= 100)).toBe(true);
    expect(path).toBe('M0 50L100 10L200 90');
  });
  it('copes with one point, with none and with a flat line', () => {
    expect(buildTrend([], 200, 100)).toEqual({ points: [], path: '', ticks: [] });
    expect(buildTrend([at(1000)], 200, 100).points).toMatchObject([{ x: 100 }]);
    expect(buildTrend([at(1000), at(1000)], 200, 100).ticks.length).toBeGreaterThan(1);
  });
  it('finds the point under the finger', () => {
    const { points } = buildTrend([at(1000), at(1016), at(984)], 200, 100);
    expect([-20, 60, 500].map((x) => nearestIndex(points, x))).toEqual([0, 1, 2]);
  });
});

describe('own achievements', () => {
  const draft = (changes: Partial<AchievementDraft> = {}): AchievementDraft => ({
    title: 'Colono', icon: '🏝️', tier: 'gold', gameId: uuid(1), groupId: '', match: 'all',
    conditions: [{ key: 'a', metric: 'game_plays', op: '>=', value: 5 }],
    ...changes,
  });
  const second = { key: 'b', metric: 'game_wins' as const, op: '==' as const, value: 2 };

  it('writes data, never code', () => {
    expect(toAchievementInput(draft())).toMatchObject({
      game_id: uuid(1), group_id: null, description: 'Partidas a este juego: al menos 5.',
      rule_json: { metric: 'game_plays', op: '>=', value: 5 },
    });
    const both = draft({ conditions: [...draft().conditions, second], match: 'any' });
    expect(toAchievementInput(both).rule_json).toMatchObject({ any: [{ metric: 'game_plays' }, { metric: 'game_wins' }] });
    expect(describeRule(both)).toBe('Partidas a este juego: al menos 5; o bien Victorias en este juego: exactamente 2.');
  });
  it.each<[string, Partial<AchievementDraft>]>([
    ['nombre', { title: ' ' }],
    ['Elige un juego', { gameId: '' }],
    ['al menos una condición', { conditions: [] }],
    ['Completa', { conditions: [{ key: 'a', metric: 'game_plays', op: '>=', value: null }] }],
    ['Completa', { conditions: [{ key: 'a', metric: 'video_platforms' as AchievementMetric, op: '>=', value: 1 }] }],
    ['999999', { conditions: [{ key: 'a', metric: 'game_plays', op: '>=', value: -1 }] }],
  ])('explains what is missing: %s', (message, changes) => {
    expect(() => toAchievementInput(draft(changes))).toThrow(message);
  });
});

describe('web push', () => {
  const device = {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0)', touchPoints: 0, isInstalled: false, hasPush: true,
    permission: 'default' as const, publicKey: 'key',
  };
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  it('says what is missing on each device', () => {
    expect(detectPush(device)).toBe('ready');
    expect(detectPush({ ...device, publicKey: '' })).toBe('not-configured');
    expect(detectPush({ ...device, hasPush: false })).toBe('unsupported');
    expect(detectPush({ ...device, permission: 'denied' })).toBe('denied');
    expect(detectPush({ ...device, userAgent: IPHONE, hasPush: false })).toBe('needs-install');
    expect(detectPush({ ...device, userAgent: IPHONE, isInstalled: true })).toBe('ready');
    const ipad = { ...device, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', touchPoints: 5 };
    expect(detectPush(ipad)).toBe('needs-install');
  });
  it('decodes the public key', () => {
    expect([...decodeKey('-_8')]).toEqual([251, 255]);
  });

  /** As in GitHub Pages: the web does not live at the root of the domain. */
  const SCOPE = 'https://web.test/GameBox/';
  function loadWorker(windows: object[] = []) {
    const listeners: Record<string, (event: object) => void> = {};
    const showNotification = vi.fn<(title: string, options: { body: string; icon: string; data: { hash: string } }) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const openWindow = vi.fn<(url: string) => Promise<void>>(() => Promise.resolve());
    const self = {
      addEventListener: (name: string, listener: (event: object) => void) => (listeners[name] = listener),
      registration: { showNotification, scope: SCOPE },
      clients: { matchAll: () => Promise.resolve(windows), openWindow },
    };
    runInNewContext(readFileSync(new URL('../public/push-sw.js', import.meta.url), 'utf8'), { self });
    const fire = async (name: string, event: object) => {
      const waits: Promise<unknown>[] = [];
      listeners[name]?.({ ...event, waitUntil: (wait: Promise<unknown>) => waits.push(wait) });
      await Promise.all(waits);
    };
    return { fire, showNotification, openWindow };
  }
  it('leads to the same place from the phone as from the inbox', async () => {
    for (const kind of NOTIFICATION_KINDS) {
      const payload = { room_id: uuid(5) };
      const { fire, showNotification } = loadWorker();
      await fire('push', { data: { json: () => ({ id: 'x', kind, title: 'T', body: 'B', payload }) } });
      expect(showNotification.mock.calls[0]?.[1].data.hash).toBe(noticeHash({ kind, payload }));
    }
  });
  it('always shows something, even with a message that cannot be read', async () => {
    const { fire, showNotification } = loadWorker();
    await fire('push', { data: { json: () => { throw new SyntaxError('no'); } } });
    await fire('push', { data: null });
    expect(showNotification.mock.calls.map(([title]) => title)).toEqual(['GameBox', 'GameBox']);
    expect(showNotification.mock.calls[0]?.[1].icon).toBe(`${SCOPE}icon-192.png`);
  });
  it('reuses the window that is already open', async () => {
    const navigate = vi.fn(() => Promise.resolve());
    const client = { focus: () => Promise.resolve({ navigate }) };
    const notification = { close: vi.fn(), data: { hash: '#/grupos' } };
    const open = loadWorker([client]);
    await open.fire('notificationclick', { notification });
    expect(navigate).toHaveBeenCalledWith(`${SCOPE}#/grupos`);
    expect(open.openWindow).not.toHaveBeenCalled();
    const closed = loadWorker();
    await closed.fire('notificationclick', { notification });
    expect(closed.openWindow).toHaveBeenCalledWith(`${SCOPE}#/grupos`);
  });
});
