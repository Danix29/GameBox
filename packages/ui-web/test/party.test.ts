import type { Profile } from '@gamebox/core';
import { BUILTIN_SLUGS, type BuiltinSlug } from '@gamebox/core/constants';
import { createCardRound } from '@gamebox/core/party/card-round';
import { createSecretRound } from '@gamebox/core/party/secret-round';
import { createWerewolf } from '@gamebox/core/party/werewolf';
import type { Stroke } from '@gamebox/core/party/strokes';
import { createSeats } from '@gamebox/core/table/seats';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBuiltinPack } from '../src/modules/party/builtin.ts';
import {
  fitTeams,
  listPacksFor,
  maxTeams,
  problemOf,
  withinReach,
  type Choices,
} from '../src/modules/party/choices.ts';
import { Drawing, SEND_MS, type DrawSend } from '../src/modules/party/drawing.ts';
import { CARDS, SECRET, toVillage } from '../src/modules/party/logic.ts';
import { dealMatch, matchSchema } from '../src/modules/party/match.svelte.ts';
import { readText, toText } from '../src/modules/party/pack-text.ts';
import type { PackRow } from '../src/lib/db.ts';
import { isUnderAge } from '../src/lib/players.ts';
import { uuid } from './fixtures.ts';

const seats = createSeats(['Ana', 'Luis', 'Eva', 'Juan', 'Sara', 'Leo']);
const ids = seats.map(({ id }) => id);
const choices: Choices = {
  tier: 'family', packId: null, minutes: 5, seconds: 60, rounds: 1, maxSkips: 3, impostors: 1, showsHint: true,
  teams: [['s1', 's2', 's3'], ['s4', 's5', 's6']],
};
const FREE = { parentalFilter: false, hasMinors: false };
const random = () => 0.42;

describe('a game on one phone', () => {
  it.each(BUILTIN_SLUGS)('deals %s and gets it back from the device', async (game: BuiltinSlug) => {
    const cards = await loadBuiltinPack(game, 'family');
    expect(problemOf(game, seats, choices.teams, cards)).toBe('');
    const match = dealMatch(game, seats, cards, choices, random);
    expect(match).not.toBeNull();
    expect(matchSchema.parse(structuredClone(match))).toEqual(match);
  });

  it('tells the spy which places there are, and the right one among them', async () => {
    const match = dealMatch('espia', seats, await loadBuiltinPack('espia', 'kids'), choices, random);
    if (match?.kind !== 'secret') throw new Error('Not a secret game');
    const place = Object.values(match.secrets).flatMap((secret) => ('place' in secret ? [secret.place] : []))[0];
    expect(match.places).toContain(place);
    expect(new Set(match.places).size).toBe(match.places.length);
  });

  it('has nothing to deal without cards', () => {
    expect(dealMatch('impostor', seats, [], choices, random)).toBeNull();
  });
});

describe('what can be chosen', () => {
  const pack = (age_tier: PackRow['age_tier'], game_type: BuiltinSlug = 'tabu') =>
    ({ id: uuid(1), game_type, age_tier }) as PackRow;

  it.each([[{ parentalFilter: true, hasMinors: false }], [{ parentalFilter: false, hasMinors: true }]])(
    'hides packs for adults with %o',
    (company) => {
      expect(listPacksFor([pack('adult')], 'tabu', 'adult', FREE)).toHaveLength(1);
      expect(listPacksFor([pack('adult')], 'tabu', 'adult', company)).toEqual([]);
      expect(withinReach({ ...choices, tier: 'adult', packId: uuid(1) }, company)).toMatchObject({ tier: 'family', packId: null });
      expect(withinReach({ ...choices, tier: 'adult' }, FREE).tier).toBe('adult');
    },
  );

  it('knows who is under 18 only when there is a year of birth', () => {
    const now = new Date('2026-12-22');
    const born = (birth_year: number | null) => ({ birth_year }) as Profile;
    expect(isUnderAge(born(2012), now)).toBe(true);
    expect(isUnderAge(born(1990), now)).toBe(false);
    expect(isUnderAge(born(null), now)).toBe(false);
    expect(isUnderAge(null, now)).toBe(false);
  });

  it('keeps the teams when someone comes or goes', () => {
    expect(fitTeams([['s1', 'gone'], ['s2']], ids, 2)).toEqual([['s1', 's3', 's5'], ['s2', 's4', 's6']]);
    expect(fitTeams([], ['s1', 's2'], 2)).toEqual([['s1'], ['s2']]);
    expect(fitTeams([['s1'], ['s2'], ['s3']], ['s1', 's2', 's3'], 2)).toEqual([['s1', 's3'], ['s2']]);
    expect(maxTeams('codenames', 20)).toBe(2);
    expect(maxTeams('tabu', 7)).toBe(3);
  });

  it('says what is missing', async () => {
    const cards = await loadBuiltinPack('tabu', 'family');
    expect(problemOf('tabu', seats.slice(0, 3), choices.teams, cards)).toContain('al menos 4');
    expect(problemOf('tabu', seats, [['s1'], ids.slice(1)], cards)).toContain('Cada equipo');
    expect(problemOf('tabu', seats, choices.teams, cards.slice(0, 2))).toContain('pocas palabras');
    expect(problemOf('espia', createSeats(Array(13).fill('A')), [], await loadBuiltinPack('espia', 'family'))).toContain('12');
  });
});

describe('packs written by hand', () => {
  it('reads what it writes', async () => {
    for (const game of BUILTIN_SLUGS) {
      const cards = await loadBuiltinPack(game, 'family');
      expect(readText(toText(cards, game), game)).toEqual({ cards, problems: [] });
    }
  });

  it('says which line is wrong and keeps the rest', () => {
    const { cards, problems } = readText('playa | arena, mar, sol\n\nfaro | luz\nPLAYA | uno, dos, tres\n | x', 'tabu');
    expect(cards).toEqual([{ text: 'playa', list: ['arena', 'mar', 'sol'] }]);
    expect(problems.map((problem) => problem.slice(0, 8))).toEqual(['Línea 3:', 'Línea 4:', 'Línea 5:']);
  });

  it('takes HTML as plain text', () => {
    expect(readText('<img src=x onerror=alert(1)>', 'mimica').cards).toEqual([{ text: '<img src=x onerror=alert(1)>' }]);
  });
});

describe('who may do what in a room', () => {
  it('looks and votes only for oneself', () => {
    const round = createSecretRound(seats, 5, random);
    expect(SECRET.play(round, { type: 'seen', playerId: 's1' }, { now: 1, by: 's2' })).toBe(round);
    expect(SECRET.play(round, { type: 'seen', playerId: 's1' }, { now: 1, by: 's1' }).seen).toEqual(['s1']);
    expect(SECRET.play(round, { type: 'seen', playerId: 's1' }, { now: 1, by: '' }).seen).toEqual(['s1']);
  });

  it('starts and scores only whoever performs, but anyone ends a turn without time', () => {
    const round = createCardRound([{ name: 'A', players: seats.slice(0, 3) }, { name: 'B', players: seats.slice(3) }], choices);
    expect(CARDS.play(round, { type: 'start' }, { now: 0, by: 's4' })).toBe(round);
    const playing = CARDS.play(round, { type: 'start' }, { now: 0, by: 's1' });
    expect(playing.phase).toBe('playing');
    expect(CARDS.play(playing, { type: 'mark', text: 'sol', outcome: 'hit' }, { now: 1, by: 's4' })).toBe(playing);
    expect(CARDS.play(playing, { type: 'stop' }, { now: 1, by: 's4' })).toBe(playing);
    expect(CARDS.play(playing, { type: 'stop' }, { now: 60_000, by: 's4' }).phase).toBe('summary');
  });

  it('never tells the village what anyone is, nor who died before dawn', () => {
    const state = createWerewolf(seats, ['wolf', 'seer'], 'night');
    const dead = { ...state, players: state.players.map((player) => ({ ...player, isAlive: player.id !== 's3' })) };
    expect(toVillage({ ...dead, phase: 'dawn', winner: 'wolves' })).toEqual({ phase: 'night', outIds: [], winner: null });
    expect(toVillage({ ...dead, phase: 'day' })).toEqual({ phase: 'day', outIds: ['s3'], winner: null });
    expect(JSON.stringify(toVillage(dead))).not.toContain('wolf');
  });
});

describe('a drawing between two phones', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function link() {
    const sent: [string, Record<string, unknown>][] = [];
    const view = { onextend: vi.fn(), onreset: vi.fn() };
    const watcher = new Drawing('p1', 7, view, () => undefined);
    const send: DrawSend = (event, payload) => {
      const copy = structuredClone(payload);
      sent.push([event, copy]);
      watcher.receive(event, copy);
    };
    const pen = new Drawing('p1', 7, { onextend: vi.fn(), onreset: vi.fn() }, send);
    return { sent, view, watcher, pen };
  }
  const shapeOf = (strokes: readonly Stroke[]) => strokes.map(({ color, width, points }) => ({ color, width, points }));

  it('sends groups of points, not every movement', () => {
    const { sent, watcher, pen } = link();
    pen.begin({ x: 10, y: 10 }, 2, 1);
    for (let index = 1; index <= 30; index += 1) pen.extend([{ x: 10 + index * 8, y: 10 + (index % 5) * 9 }]);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(SEND_MS);
    expect(sent).toHaveLength(1);
    pen.extend([{ x: 900, y: 900 }]);
    pen.end();
    vi.advanceTimersByTime(SEND_MS);
    expect(sent).toHaveLength(2);
    expect(shapeOf(watcher.strokes)).toEqual(shapeOf(pen.strokes));
  });

  it('undoes and clears on both', () => {
    const { view, watcher, pen } = link();
    pen.begin({ x: 1, y: 1 }, 0, 0);
    pen.end();
    pen.begin({ x: 500, y: 500 }, 0, 0);
    // Without waiting: what was still to be sent goes first.
    pen.undo();
    expect(watcher.strokes).toHaveLength(1);
    pen.clear();
    vi.runAllTimers();
    expect(watcher.strokes).toEqual([]);
    expect(view.onreset).toHaveBeenCalledTimes(2);
  });

  it('gives the whole sheet to whoever arrives late', () => {
    const { watcher, pen } = link();
    pen.begin({ x: 0, y: 0 }, 1, 2);
    pen.extend(Array.from({ length: 400 }, (_, index) => ({ x: (index * 37) % 1000, y: (index * 91) % 1000 })));
    pen.end();
    vi.runAllTimers();
    watcher.strokes = [];
    pen.resend();
    vi.runAllTimers();
    expect(shapeOf(watcher.strokes)).toEqual(shapeOf(pen.strokes));
  });

  it('ignores another turn, another person and anything malformed', () => {
    const { sent, watcher, pen } = link();
    pen.begin({ x: 5, y: 5 }, 0, 0);
    pen.end();
    vi.runAllTimers();
    const [event, payload] = sent[0] ?? ['', {}];
    const other = new Drawing('p1', 8, { onextend: vi.fn(), onreset: vi.fn() }, () => undefined);
    other.receive(event, payload);
    other.receive(event, { ...payload, turn: 8, by: 'p2' });
    other.receive(event, { by: 'p1', turn: 8, b: { s: 1, p: '<svg onload=1>' } });
    other.receive('undo', null);
    other.receive('room', {});
    expect(other.strokes).toEqual([]);
    expect(watcher.strokes).toHaveLength(1);
  });

  it('keeps the pen inside the sheet', () => {
    const { pen } = link();
    pen.extend([{ x: 1, y: 1 }]);
    pen.begin({ x: -50, y: 4000 }, 0, 0);
    expect(pen.strokes[0]?.points).toEqual([{ x: 0, y: 1000 }]);
  });
});
