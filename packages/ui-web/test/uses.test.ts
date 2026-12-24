import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextWeekend } from '../src/lib/dates.ts';
import { holdToRepeat } from '../src/lib/hold-repeat.ts';
import { matchFacts } from '../src/lib/match-facts.ts';
import { matchesToCsv } from '../src/modules/stats/export.ts';
import { lastCompany, makeRow, rankByScore } from '../src/modules/stats/form.ts';
import { filterSessions, findHabits, listYears, NO_FILTER } from '../src/modules/stats/summary.ts';
import { ME } from './fixtures.ts';
import { makePlayer, makeSession, OTHER } from './play-fixtures.ts';

const player = (name: string, score: number | null, is_winner = false, profile_id: string | null = null) =>
  makePlayer({ name, score, is_winner, profile_id });
const at = (played_at: string, changes = {}) => makeSession({ id: played_at, played_at, ...changes });

describe('what the matches of a game tell', () => {
  it('says nothing without matches, and nothing of who wins alone or together', () => {
    const nothing = { avgMinutes: null, champion: null, record: null };
    expect(matchFacts([])).toEqual(nothing);
    const alone = makeSession({ participants: [player('Ana', 10, true)] });
    const together = makeSession({ is_coop: true, participants: [player('Ana', 10, true), player('Leo', 5)] });
    expect(matchFacts([alone, together])).toEqual(nothing);
  });
  it('finds the usual time, the champion and the record', () => {
    const facts = matchFacts([
      makeSession({ duration_actual_min: 40, participants: [player('Ana', 60, true, ME), player('Leo', 50, false, OTHER)] }),
      makeSession({ duration_actual_min: 61, participants: [player('Anita', 80, true, ME), player('Leo', 70, false, OTHER)] }),
      makeSession({ participants: [player('Ana', 40, false, ME), player('Leo', 55, true, OTHER)] }),
    ]);
    expect(facts).toEqual({ avgMinutes: 51, champion: { name: 'Ana', wins: 2 }, record: { name: 'Anita', score: 80 } });
  });
  it('takes the lowest score when fewer points win, and no champion in a tie', () => {
    const facts = matchFacts([
      makeSession({ participants: [player('Ana', 12, true), player('Leo', 30)] }),
      makeSession({ participants: [player('Ana', 25), player('Leo', 9, true)] }),
    ]);
    expect(facts).toEqual({ avgMinutes: null, champion: null, record: { name: 'Leo', score: 9 } });
  });
});

describe('habits', () => {
  // A Tuesday.
  const NOW = new Date(2026, 11, 22, 20);
  const day = (month: number, date: number, year = 2026) => at(new Date(year, month - 1, date, 21).toISOString());

  it('has nothing to say of someone who never played', () => {
    expect(findHabits([], ME, NOW)).toBeNull();
    expect(findHabits([day(12, 20)], OTHER, NOW)).toBeNull();
  });
  it('counts the weeks in a row, also when this one has no match yet', () => {
    // Monday 21 belongs to this week; Sunday 20 to the last one.
    expect(findHabits([day(12, 21), day(12, 20), day(12, 9)], ME, NOW)?.weeksInARow).toBe(3);
    expect(findHabits([day(12, 20), day(12, 9), day(11, 25)], ME, NOW)?.weeksInARow).toBe(2);
    expect(findHabits([day(12, 9)], ME, NOW)).toMatchObject({ weeksInARow: 0, daysSinceLast: 13 });
  });
  it('names the favourite day only when there is one', () => {
    expect(findHabits([day(12, 18), day(12, 11), day(12, 9)], ME, NOW)?.weekday).toBe(5);
    expect(findHabits([day(12, 18), day(12, 9)], ME, NOW)?.weekday).toBeNull();
  });
  it('remembers this day of other years, and not the match of today', () => {
    const old = day(12, 22, 2024);
    expect(findHabits([day(12, 22), old], ME, NOW)).toMatchObject({ daysSinceLast: 0, onThisDay: [old] });
  });
});

describe('history', () => {
  it('filters by year', () => {
    const sessions = [at('2026-06-01T12:00:00.000Z'), at('2026-05-01T12:00:00.000Z'), at('2025-06-01T12:00:00.000Z')];
    expect(listYears(sessions)).toEqual(['2026', '2025']);
    expect(filterSessions(sessions, { ...NO_FILTER, year: '2025' })).toEqual([sessions[2]]);
  });
  it('writes a table that a spreadsheet understands', () => {
    const csv = matchesToCsv([
      makeSession({
        duration_actual_min: 45,
        notes: 'Con «trampa»; y risas',
        participants: [player('Ana', 10, true), player('Leo', null)],
      }),
      makeSession({ is_coop: true, coop_won: false }),
    ]);
    const [header, versus, coop] = csv.trim().split('\r\n');
    expect(header).toContain('Fecha;Juego;Minutos');
    expect(versus).toMatch(/^2026-12-20 \d\d:00;;45;Competitiva;;Ana;"Ana, Leo";Ana: 10;"Con «trampa»; y risas"$/);
    expect(coop).toContain(';Cooperativa;Perdida;');
  });
});

describe('writing a match down', () => {
  it('offers those of the last match who are missing', () => {
    const last = makeSession({ participants: [player('Ana', null, false, ME), player('Leo', null, false, OTHER), player('Eva', null)] });
    const mine = makeRow({ profileId: ME, name: 'Ana' });
    expect(lastCompany([last, makeSession()], [mine]).map(({ profileId, name }) => [profileId, name])).toEqual([
      [OTHER, 'Leo'],
      [null, 'Eva'],
    ]);
    expect(lastCompany([last], [mine, makeRow({ profileId: null, name: ' eva' })])).toHaveLength(1);
    expect(lastCompany([], [mine])).toEqual([]);
  });
  it('gives the places when fewer points win', () => {
    const rows = [30, 12, 12, null].map((score) => ({ ...makeRow({ profileId: null, name: 'x' }), score }));
    expect(rankByScore(rows, true).map(({ rank }) => rank)).toEqual([3, 1, 1, null]);
    expect(rankByScore(rows).map(({ rank }) => rank)).toEqual([1, 2, 2, null]);
  });
});

describe('the days to meet', () => {
  it.each([
    ['a Tuesday', 22, ['Viernes, 25', 'Sábado, 26', 'Domingo, 27']],
    ['a Friday', 25, ['Viernes, 25', 'Sábado, 26', 'Domingo, 27']],
    ['a Saturday', 26, ['Sábado, 26', 'Domingo, 27', 'Viernes, 1', 'Sábado, 2', 'Domingo, 3']],
    ['a Sunday', 27, ['Domingo, 27', 'Viernes, 1', 'Sábado, 2', 'Domingo, 3']],
  ])('are the right ones on %s', (_, date, expected) => {
    expect(nextWeekend(new Date(2026, 11, date, 23, 50)).map((text) => text.split(' de ')[0])).toEqual(expected);
  });
});

describe('holding a button', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (step: () => unknown) => {
    const button = new EventTarget();
    const close = holdToRepeat(step)(button as Element);
    const send = (type: string, detail = 1) => button.dispatchEvent(Object.assign(new Event(type), { detail }));
    return { close, send };
  };

  it('counts once with a tap and with the keyboard', () => {
    const step = vi.fn();
    const { send } = setup(step);
    for (const type of ['pointerdown', 'pointerup', 'click']) send(type);
    expect(step).toHaveBeenCalledTimes(1);
    send('click', 0);
    expect(step).toHaveBeenCalledTimes(2);
  });
  it('goes on while it is held, and letting go adds nothing', () => {
    const step = vi.fn();
    const { send } = setup(step);
    send('pointerdown');
    vi.advanceTimersByTime(400 + 80 * 3);
    send('pointerup');
    send('click');
    vi.advanceTimersByTime(1000);
    expect(step).toHaveBeenCalledTimes(4);
  });
  it('stops at the end and when the button goes away', () => {
    const atTheEnd = vi.fn(() => false);
    const one = setup(atTheEnd);
    one.send('pointerdown');
    vi.advanceTimersByTime(2000);
    expect(atTheEnd).toHaveBeenCalledTimes(1);
    const step = vi.fn();
    const other = setup(step);
    other.send('pointerdown');
    other.close();
    vi.advanceTimersByTime(2000);
    expect(step).not.toHaveBeenCalled();
  });
});

describe('the link of a friend', () => {
  it('brings the user already typed, or nothing', async () => {
    Object.assign(globalThis, { location: { origin: 'https://gamebox.example', pathname: '/', hash: '' } });
    const { friendInvite, invitedBy } = await import('../src/modules/social/invite.ts');
    const link = friendInvite('ana_29');
    expect(link).toBe('https://gamebox.example/#/grupos?amigo=ana_29');
    expect(invitedBy(link.slice(link.indexOf('#')))).toBe('ana_29');
    for (const hash of ['', '#/grupos', '#/grupos?amigo=<b>', '#/grupos?amigo=a']) expect(invitedBy(hash)).toBe('');
  });
});
