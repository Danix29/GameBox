import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SLUGS,
  buildTinderDeck,
  DEFAULT_RECOMMENDER_FILTERS,
  gameSchema,
  recommendGames,
  type BuiltinSlug,
} from '../src/index.ts';
import {
  cardRoundSchema,
  createCardRound,
  performerOf,
  playCardRound,
  skipsLeft,
  turnPoints,
  winningTeams,
  type CardRound,
  type CardRoundAction,
} from '../src/party/card-round.ts';
import {
  BOARD_SIZE,
  codenamesBoardSchema,
  dealCodenames,
  otherTeam,
  playCodenames,
  wordsLeft,
  type CodenamesAction,
  type CodenamesBoard,
} from '../src/party/codenames.ts';
import { createCountdown, runCountdown, stopCountdown, timeLeft } from '../src/party/countdown.ts';
import { BUILTIN_PARTY_GAMES, builtinPartyCandidates, builtinSlugOf } from '../src/party/games.ts';
import {
  byteLength,
  exportPack,
  hasEnoughCards,
  importPack,
  isTierAllowed,
  packInputSchema,
  partyPackSchema,
  problemOfCard,
  readBuiltinPack,
  type BuiltinPack,
} from '../src/party/packs.ts';
import { PACK as codenames } from '../src/party/packs/codenames.ts';
import { PACK as espia } from '../src/party/packs/espia.ts';
import { PACK as hombres_lobo } from '../src/party/packs/hombres_lobo.ts';
import { PACK as impostor } from '../src/party/packs/impostor.ts';
import { PACK as mimica } from '../src/party/packs/mimica.ts';
import { PACK as pictionary } from '../src/party/packs/pictionary.ts';
import { PACK as quien_soy } from '../src/party/packs/quien_soy.ts';
import { PACK as tabu } from '../src/party/packs/tabu.ts';
import {
  createSecretRound,
  dealImpostor,
  dealSpy,
  judgeSecretRound,
  maxImpostors,
  mostVoted,
  nextToAct,
  playSecretRound,
  secretRoundSchema,
  type SecretRound,
  type SecretRoundAction,
} from '../src/party/secret-round.ts';
import { secretSchema } from '../src/party/secrets.ts';
import {
  addBatch,
  BATCH_POINTS_MAX,
  CANVAS_UNITS,
  decodePoints,
  DRAWING_POINTS_MAX,
  DRAWING_STROKES_MAX,
  encodePoints,
  strokeBatchSchema,
  thinPoints,
  toBatches,
  type Stroke,
} from '../src/party/strokes.ts';
import { PACK_CARDS_MAX, PACK_TIERS, packCardSchema, PARTY_RULES, problemOfTable } from '../src/party/types.ts';
import {
  balancedRoles,
  canChoose,
  createWerewolf,
  dealWerewolf,
  playWerewolf,
  werewolfSchema,
  werewolfSecret,
  type Werewolf,
  type WerewolfAction,
} from '../src/party/werewolf.ts';
import {
  createWhoAmI,
  dealCharacters,
  othersOf,
  playWhoAmI,
  whoAmISchema,
  type WhoAmIAction,
} from '../src/party/who-am-i.ts';
import { createSeats } from '../src/table/seats.ts';
import { makeCandidate, makeParticipant, uuid } from './fixtures.ts';
import { seeded } from './random.ts';

const seats = (count: number) => createSeats(Array.from({ length: count }, (_, index) => `P${index + 1}`));
const PACKS = { impostor, tabu, pictionary, mimica, quien_soy, espia, hombres_lobo, codenames };
const packOf = (slug: BuiltinSlug): BuiltinPack => PACKS[slug];

describe('built-in packs', () => {
  it.each(BUILTIN_SLUGS.flatMap((slug) => PACK_TIERS.map((tier) => [slug, tier] as const)))(
    '%s %s is complete, valid and without repeated cards',
    (slug, tier) => {
      const cards = readBuiltinPack(slug, packOf(slug), tier);
      expect(hasEnoughCards(slug, cards)).toBe(true);
      for (const card of cards) {
        expect(packCardSchema.safeParse(card).success, card.text).toBe(true);
        expect(problemOfCard(slug, card), card.text).toBeNull();
        // A clue that contains the word would give it away.
        if (slug === 'impostor') expect(card.hint?.toLowerCase()).not.toContain(card.text.toLowerCase());
      }
      expect(new Set(cards.map(({ text }) => text.toLowerCase())).size).toBe(cards.length);
    },
  );

  it('hides the packs for adults from minors and with the parental filter', () => {
    const open = { parentalFilter: false, hasMinors: false };
    expect(isTierAllowed('adult', open)).toBe(true);
    expect(isTierAllowed('adult', { ...open, parentalFilter: true })).toBe(false);
    expect(isTierAllowed('adult', { ...open, hasMinors: true })).toBe(false);
    expect(isTierAllowed('kids', { parentalFilter: true, hasMinors: true })).toBe(true);
  });

  it('says when there are too few or too many people', () => {
    expect(problemOfTable('impostor', seats(2))).toBe('too_few');
    expect(problemOfTable('impostor', seats(3))).toBeNull();
    expect(problemOfTable('espia', seats(13))).toBe('too_many');
    expect(Object.keys(PARTY_RULES)).toEqual([...BUILTIN_SLUGS]);
  });
});

describe('import and export', () => {
  it('reads CSV with a header, in any order', () => {
    const csv = 'Pista;Palabra;Prohibidas\nVerano;playa;mar/arena|sol\n;;\nFrío;nieve;blanca/frío/esquí';
    expect(importPack(csv, 'tabu')).toEqual({
      title: null,
      game: 'tabu',
      tier: null,
      cards: [
        { text: 'playa', hint: 'Verano', list: ['mar', 'arena', 'sol'] },
        { text: 'nieve', hint: 'Frío', list: ['blanca', 'frío', 'esquí'] },
      ],
      skipped: 0,
    });
    expect(importPack('palabra\nsol\n"luna"')?.cards).toEqual([{ text: 'sol' }, { text: 'luna' }]);
  });

  it('reads a plain list and its own export', () => {
    expect(importPack('sol\nluna\nSol\n')).toMatchObject({ cards: [{ text: 'sol' }, { text: 'luna' }], skipped: 1 });
    expect(importPack('')).toMatchObject({ cards: [], title: null });
    const pack = {
      id: uuid(1), game_type: 'impostor', title: 'Mi pack', age_tier: 'family',
      words: [{ text: 'sol', hint: 'calor' }], owner_group_id: null, visibility: 'friends',
    } as const;
    const input = packInputSchema.parse(pack);
    expect(importPack(JSON.stringify(exportPack(input)))).toEqual({
      title: 'Mi pack', game: 'impostor', tier: 'family', cards: pack.words, skipped: 0,
    });
    expect(importPack('["sol", {"text": "luna"}, 3]')).toMatchObject({ cards: [{ text: 'sol' }, { text: 'luna' }], skipped: 1 });
    expect(importPack('{"words": ["sol"], "game_type": "poker", "age_tier": 3}')).toMatchObject({ game: null, tier: null });
  });

  it('refuses broken or huge files and cleans what is dangerous', () => {
    expect(importPack('{"words": 3}')).toBeNull();
    expect(importPack('{nope')).toBeNull();
    expect(importPack('x'.repeat(200_000))).toBeNull();
    const cards = importPack(
      JSON.stringify(['=HYPERLINK("http://evil")', '+cmd|calc', '@SUM(1)', 'a\u202Eb\u0000c', '  ', 'x'.repeat(161)]),
    )?.cards.map(({ text }) => text);
    expect(cards).toEqual(['HYPERLINK("http://evil")', 'cmd|calc', 'SUM(1)', 'a b c']);
    // Text is only text: nothing is interpreted, and nothing is lost either.
    expect(importPack('["<img src=x onerror=alert(1)>"]')?.cards[0]?.text).toBe('<img src=x onerror=alert(1)>');
    const many = importPack(JSON.stringify(Array.from({ length: 600 }, (_, index) => `w${index}`)));
    expect(many).toMatchObject({ skipped: 100 });
    expect(many?.cards).toHaveLength(PACK_CARDS_MAX);
  });

  it('leaves out cards that the game cannot use', () => {
    expect(importPack('["sol"]', 'tabu')).toMatchObject({ cards: [], skipped: 1 });
    expect(problemOfCard('impostor', { text: 'x'.repeat(61) })).toBe('too_long');
    expect(problemOfCard('hombres_lobo', { text: 'x'.repeat(61) })).toBeNull();
    expect(problemOfCard('espia', { text: 'x', list: ['a', 'b', 'c'] })).toBeNull();
  });

  it('checks a pack before saving it', () => {
    const pack = {
      id: uuid(1), game_type: 'tabu', title: 'Mi pack', age_tier: 'family',
      words: [{ text: 'sol', list: ['a', 'b', 'c'] }], owner_group_id: null, visibility: 'private',
    };
    const isValid = (changes: object) => packInputSchema.safeParse({ ...pack, ...changes }).success;
    expect(isValid({})).toBe(true);
    expect(isValid({ words: [{ text: 'sol' }] })).toBe(false);
    expect(isValid({ visibility: 'group' })).toBe(false);
    expect(isValid({ visibility: 'group', owner_group_id: uuid(2) })).toBe(true);
    const heavy = Array.from({ length: 500 }, (_, i) => ({ text: `ñ${i}`.padEnd(60, 'ñ'), list: ['á'.repeat(60), 'b', 'c'] }));
    expect(isValid({ words: heavy })).toBe(false);
    expect(partyPackSchema.safeParse({ ...pack, is_mine: true, owner_name: null, updated_at: '2026-12-22T00:00:00Z' }).success).toBe(true);
  });

  it('measures text like TextEncoder', () => {
    expect(['a', 'ñ', '€', '🎲'].map(byteLength)).toEqual([1, 2, 3, 4]);
  });
});

describe('countdown', () => {
  it('survives a phone that sleeps and a clock that goes back', () => {
    const timer = runCountdown(createCountdown(60), 1000);
    expect(runCountdown(timer, 5000)).toBe(timer);
    expect([0, 11_000, 999_000].map((now) => timeLeft(timer, now))).toEqual([60_000, 50_000, 0]);
    expect(timeLeft(createCountdown(60), 999_000)).toBe(60_000);
    expect(stopCountdown(timer, 11_000)).toEqual({ totalMs: 60_000, remainingMs: 50_000, runningSince: null });
    expect(createCountdown(0).totalMs).toBe(1000);
    expect(createCountdown(99_999).totalMs).toBe(3_600_000);
  });
});

describe('impostor and spy', () => {
  const players = seats(6);
  const card = { text: 'pizza', hint: 'Se comparte' };
  const play = (state: SecretRound, ...actions: SecretRoundAction[]) => actions.reduce(playSecretRound, state);
  const lookAll = (state: SecretRound) =>
    play(state, ...state.players.map(({ id }) => ({ type: 'seen' as const, playerId: id, now: 0 })));

  it('tells the word to everyone but the impostors', () => {
    const deal = dealImpostor(players, card, { impostors: 2, showsHint: true }, seeded(1));
    expect(deal.culpritIds).toHaveLength(2);
    for (const { id } of players) {
      const secret = deal.secrets[id];
      expect(secretSchema.safeParse(secret).success).toBe(true);
      const isImpostor = deal.culpritIds.includes(id);
      expect(JSON.stringify(secret).includes('pizza')).toBe(!isImpostor);
      expect(JSON.stringify(secret).includes('Se comparte')).toBe(isImpostor);
    }
    const alone = dealImpostor(seats(5), { text: 'pizza' }, { impostors: 2, showsHint: true }, seeded(1));
    expect(alone.culpritIds).toHaveLength(maxImpostors(5));
    expect(alone.secrets[alone.culpritIds[0] ?? '']).toMatchObject({ hint: null });
    const silent = dealImpostor(players, card, { impostors: 1, showsHint: false }, seeded(2));
    expect(silent.secrets[silent.culpritIds[0] ?? '']).toMatchObject({ hint: null });
  });

  it('gives everyone but the spy a place and a job', () => {
    const place = { text: 'el banco', list: ['cajera', 'cliente', 'atracador'] };
    const { secrets, culpritIds } = dealSpy(players, place, seeded(3));
    expect(culpritIds).toHaveLength(1);
    expect(secrets[culpritIds[0] ?? '']).toEqual({ game: 'espia', role: 'spy' });
    const guests = Object.values(secrets).filter((secret) => 'place' in secret);
    expect(guests).toHaveLength(5);
    expect(new Set(guests.map((guest) => guest.job)).size).toBe(3);
    expect(dealSpy([], place, seeded(1))).toEqual({ secrets: {}, culpritIds: [] });
    expect(Object.values(dealSpy(seats(2), { text: 'x' }, seeded(1)).secrets)).toContainEqual({
      game: 'espia', role: 'guest', place: 'x', job: null,
    });
  });

  it('goes from the cards to the result', () => {
    let state = createSecretRound(players, 5, seeded(1));
    expect(secretRoundSchema.safeParse(state).success).toBe(true);
    expect(createSecretRound([], 5, seeded(1)).starterId).toBe('');
    expect(nextToAct(state)?.id).toBe('s1');
    expect(play(state, { type: 'open_vote', now: 0 }, { type: 'guess', isRight: true })).toBe(state);
    expect(play(state, { type: 'seen', playerId: 'nobody', now: 0 })).toBe(state);
    state = play(state, { type: 'seen', playerId: 's1', now: 0 }, { type: 'seen', playerId: 's1', now: 0 });
    expect(nextToAct(state)?.id).toBe('s2');
    state = lookAll(state);
    expect(state).toMatchObject({ phase: 'talk', timer: { runningSince: 0 } });
    expect(nextToAct(state)).toBeNull();
    expect(play(state, { type: 'seen', playerId: 's1', now: 0 })).toBe(state);
    expect(play(state, { type: 'vote', playerId: 's1', targetId: 's2' })).toBe(state);
    state = play(state, { type: 'open_vote', now: 1000 });
    for (const [playerId, targetId] of [['s1', 's1'], ['s1', 'x'], ['x', 's1']] as const) {
      expect(play(state, { type: 'vote', playerId, targetId })).toBe(state);
    }
    state = play(state, { type: 'vote', playerId: 's1', targetId: 's2' });
    expect(nextToAct(state)?.id).toBe('s2');
    state = play(
      state,
      ...['s3', 's4', 's5', 's6'].map((playerId) => ({ type: 'vote' as const, playerId, targetId: 's2' })),
      { type: 'vote', playerId: 's2', targetId: 's1' },
    );
    expect(state).toMatchObject({ phase: 'result', accusedId: 's2' });
    expect(nextToAct(state)).toBeNull();
    expect(judgeSecretRound(state, ['s2'])).toBe('crew');
    expect(judgeSecretRound(state, ['s3'])).toBe('culprits');
    // Caught, but the word was right.
    const stolen = play(state, { type: 'guess', isRight: true });
    expect(judgeSecretRound(stolen, ['s2'])).toBe('culprits');
    expect(play(stolen, { type: 'guess', isRight: false })).toBe(stolen);
    expect(judgeSecretRound(play(state, { type: 'guess', isRight: false }), ['s3'])).toBe('crew');
  });

  it('accuses nobody on a tie', () => {
    expect(mostVoted({ a: 'b', b: 'a' })).toBeNull();
    expect(mostVoted({})).toBeNull();
    expect(mostVoted({ a: 'b', c: 'b', b: 'a' })).toBe('b');
    const tied = { ...createSecretRound(players, 5, seeded(1)), phase: 'result' as const };
    expect(judgeSecretRound(tied, ['s1'])).toBe('culprits');
  });
});

describe('timed cards', () => {
  const start = (changes = {}) =>
    createCardRound(
      [{ name: 'Rojo', players: seats(2) }, { name: 'Azul', players: seats(3) }],
      { seconds: 60, rounds: 2, maxSkips: 1, ...changes },
    );
  const play = (state: CardRound, ...actions: CardRoundAction[]) => actions.reduce(playCardRound, state);
  const mark = (text: string, outcome: 'hit' | 'skip' | 'foul', now = 0) => ({ type: 'mark' as const, text, outcome, now });

  it('counts a turn, lets mistakes be put right and gives the points', () => {
    let state = start();
    expect(cardRoundSchema.safeParse(state).success).toBe(true);
    for (const action of [mark('a', 'hit'), { type: 'stop', now: 0 }, { type: 'next' }, { type: 'correct', index: 0 }] as const) {
      expect(play(state, action)).toBe(state);
    }
    state = play(state, { type: 'start', now: 0 });
    expect(play(state, { type: 'start', now: 5 })).toBe(state);
    state = play(state, mark('a', 'hit'), mark('b', 'skip'), mark('c', 'foul'), mark('d', 'hit'));
    expect(skipsLeft(state)).toBe(0);
    expect(play(state, mark('e', 'skip'))).toBe(state);
    state = play(state, { type: 'stop', now: 30_000 });
    expect(state).toMatchObject({ phase: 'summary', timer: { remainingMs: 30_000 } });
    expect(turnPoints(state)).toBe(1);
    state = play(state, { type: 'correct', index: 2 });
    expect(state.results[2]?.outcome).toBe('hit');
    state = play(state, { type: 'next' });
    expect(state).toMatchObject({ phase: 'ready', turn: 1, results: [], timer: { remainingMs: 60_000 } });
    expect(state.teams.map(({ score }) => score)).toEqual([3, 0]);
  });

  it('counts the card on the table when the time ends, and no more', () => {
    const late = play(start({ maxSkips: null }), { type: 'start', now: 0 }, mark('a', 'hit', 61_000));
    expect(late).toMatchObject({ phase: 'summary', results: [{ text: 'a' }] });
    expect(skipsLeft(late)).toBeNull();
    let busy = play(start(), { type: 'start', now: 0 });
    for (let index = 0; index < 120; index += 1) busy = play(busy, mark(`w${index}`, 'hit'));
    expect(busy.results).toHaveLength(100);
  });

  it('alternates teams and people until the last round', () => {
    let state = start();
    const seen: string[] = [];
    while (state.phase !== 'over') {
      const { teamIndex, player } = performerOf(state);
      seen.push(`${teamIndex}${player.id}`);
      state = play(state, { type: 'start', now: 0 }, mark('a', teamIndex === 0 ? 'hit' : 'skip'), { type: 'stop', now: 1 }, { type: 'next' });
    }
    expect(seen).toEqual(['0s1', '1s1', '0s2', '1s2']);
    expect(winningTeams(state).map(({ name }) => name)).toEqual(['Rojo']);
    expect(winningTeams(start())).toHaveLength(2);
  });
});

describe('who am I', () => {
  it('shows each person everyone but themselves', () => {
    const cards = readBuiltinPack('quien_soy', packOf('quien_soy'), 'family');
    const characters = dealCharacters(seats(4), cards, seeded(1));
    expect(new Set(Object.values(characters)).size).toBe(4);
    const secret = othersOf(characters, 's2');
    expect(secretSchema.safeParse(secret).success).toBe(true);
    expect(JSON.stringify(secret)).not.toContain(characters['s2']);
    expect(dealCharacters(seats(2), [], seeded(1))).toEqual({ s1: '?', s2: '?' });
  });

  it('passes the turn and ends when only one is left', () => {
    const play = (...actions: WhoAmIAction['type'][]) =>
      actions.reduce((state, type) => playWhoAmI(state, { type }), createWhoAmI(seats(3)));
    expect(whoAmISchema.safeParse(play()).success).toBe(true);
    expect(play('pass')).toEqual(play());
    expect(play('seen')).toMatchObject({ phase: 'look', turn: 1 });
    const ask = ['seen', 'seen', 'seen'] as const;
    expect(play(...ask)).toMatchObject({ phase: 'ask', turn: 0 });
    expect(play(...ask, 'seen')).toEqual(play(...ask));
    expect(play(...ask, 'pass')).toMatchObject({ turn: 1 });
    expect(play(...ask, 'solve', 'pass')).toMatchObject({ turn: 2, solved: ['s1'] });
    expect(play(...ask, 'solve', 'pass', 'pass')).toMatchObject({ turn: 1 });
    expect(play(...ask, 'solve', 'solve')).toMatchObject({ phase: 'over', solved: ['s1', 's2'] });
    expect(play(...ask, 'finish')).toMatchObject({ phase: 'over' });
    expect(createWhoAmI(seats(2), 'ask').phase).toBe('ask');
    // Nobody else to pass the turn to.
    const alone = { ...createWhoAmI(seats(2), 'ask'), solved: ['s1', 's2'] };
    expect(playWhoAmI(alone, { type: 'pass' }).turn).toBe(0);
  });
});

describe('codenames', () => {
  const cards = readBuiltinPack('codenames', packOf('codenames'), 'family');
  const deal = (seed: number) => dealCodenames(cards, seeded(seed)) as NonNullable<ReturnType<typeof dealCodenames>>;
  const play = (board: CodenamesBoard, ...actions: CodenamesAction[]) => actions.reduce(playCodenames, board);
  const clue = (count: number) => ({ type: 'clue' as const, text: 'mar', count });

  it('deals nine, eight, seven and one', () => {
    const starts = new Set<string>();
    for (let seed = 1; seed < 20; seed += 1) {
      const { board, key } = deal(seed);
      starts.add(board.starts);
      expect(codenamesBoardSchema.safeParse(board).success).toBe(true);
      const count = (color: string) => key.filter((other) => other === color).length;
      expect([count(board.starts), count(otherTeam(board.starts)), count('neutral'), count('assassin')]).toEqual([9, 8, 7, 1]);
      expect(new Set(board.words).size).toBe(BOARD_SIZE);
    }
    expect(starts.size).toBe(2);
    expect(dealCodenames(cards.slice(0, 24), seeded(1))).toBeNull();
    expect(dealCodenames(Array.from({ length: 30 }, () => ({ text: 'sol' })), seeded(1))).toBeNull();
  });

  it('follows the clue and passes the turn', () => {
    const { board, key } = deal(1);
    const team = board.starts;
    const mine = key.flatMap((color, index) => (color === team ? [index] : []));
    const reveal = (index: number) => ({ type: 'reveal' as const, index, color: key[index] ?? 'neutral' });
    expect(play(board, reveal(0))).toBe(board);
    expect(play(board, { type: 'clue', text: ' ', count: 1 })).toBe(board);
    let state = play(board, clue(1));
    expect(play(state, clue(3))).toBe(state);
    expect(state.guessesLeft).toBe(2);
    state = play(state, reveal(mine[0] ?? 0));
    expect(state).toMatchObject({ turn: team, guessesLeft: 1 });
    expect(play(state, reveal(mine[0] ?? 0))).toBe(state);
    expect(wordsLeft(state, team)).toBe(8);
    expect(play(state, { type: 'pass' })).toMatchObject({ turn: otherTeam(team), clue: null });
    expect(play(state, reveal(mine[1] ?? 0))).toMatchObject({ turn: otherTeam(team), guessesLeft: 0 });
    expect(play(state, reveal(key.indexOf('neutral')))).toMatchObject({ turn: otherTeam(team) });
    expect(play(board, clue(0)).guessesLeft).toBe(BOARD_SIZE);
  });

  it('ends with the assassin or with the last word, whoever touches it', () => {
    const { board, key } = deal(2);
    const team = board.starts;
    const lost = play(board, clue(1), { type: 'reveal', index: key.indexOf('assassin'), color: 'assassin' });
    expect(lost).toMatchObject({ winner: otherTeam(team), hitAssassin: true });
    expect(play(lost, clue(1))).toBe(lost);
    const rivals = key.flatMap((color, index) => (color === otherTeam(team) ? [index] : []));
    const last = rivals.pop() ?? 0;
    const almost = { ...board, revealed: board.revealed.map((_, index) => (rivals.includes(index) ? otherTeam(team) : null)) };
    expect(play(almost, clue(1), { type: 'reveal', index: last, color: otherTeam(team) })).toMatchObject({
      winner: otherTeam(team), hitAssassin: false,
    });
  });
});

describe('werewolves', () => {
  const ROLES = ['wolf', 'wolf', 'seer', 'guard', 'witch', 'villager', 'villager', 'villager'] as const;
  const village = (phase: 'cards' | 'night' = 'night') => createWerewolf(seats(8), ROLES, phase);
  const play = (state: Werewolf, ...actions: WerewolfAction[]) => actions.reduce(playWerewolf, state);
  const choose = (playerId: string) => ({ type: 'choose' as const, playerId });
  const noPotion = { type: 'witch', heals: false, poisonId: null } as const;
  const wake = { type: 'wake' } as const;

  it('keeps wolves in the minority', () => {
    for (let count = 5; count <= 20; count += 1) {
      const roles = balancedRoles(count);
      expect(roles).toHaveLength(count);
      const wolves = roles.filter((role) => role === 'wolf').length;
      expect(wolves / count).toBeGreaterThan(0.13);
      expect(wolves / count).toBeLessThan(0.3);
      expect(roles.filter((role) => role === 'seer')).toHaveLength(1);
    }
    expect(balancedRoles(1)).toEqual(['wolf', 'seer']);
    expect(werewolfSchema.safeParse(dealWerewolf(seats(9), seeded(1))).success).toBe(true);
    expect(createWerewolf(seats(5), []).players.every(({ role }) => role === 'villager')).toBe(true);
  });

  it('shows each card, and wolves know each other', () => {
    let state = village('cards');
    expect(play(state, wake, choose('s1'), noPotion, { type: 'lynch', playerId: 's1' })).toBe(state);
    expect(werewolfSecret(state, 's1')).toEqual({ game: 'hombres_lobo', role: 'wolf', partners: ['s2'] });
    expect(werewolfSecret(state, 's3')).toEqual({ game: 'hombres_lobo', role: 'seer', partners: [] });
    expect(werewolfSecret(state, 'x')).toMatchObject({ role: 'villager' });
    expect(secretSchema.safeParse(werewolfSecret(state, 's1')).success).toBe(true);
    for (let seen = 0; seen < 8; seen += 1) state = play(state, { type: 'seen' });
    expect(state).toMatchObject({ phase: 'night', night: 1, step: 'guard' });
    expect(play(state, { type: 'seen' })).toBe(state);
  });

  it('runs a whole night in order', () => {
    let state = play(village(), choose('s6'));
    expect(state).toMatchObject({ step: 'seer', guardedId: 's6' });
    expect(play(state, wake)).toBe(state);
    expect(canChoose(state, 's3')).toBe(false);
    state = play(state, choose('s1'));
    expect(state).toMatchObject({ step: 'seer', watchedId: 's1' });
    expect(play(state, choose('s2'))).toBe(state);
    state = play(state, wake);
    expect(state.step).toBe('wolf');
    expect(play(state, choose('s2'))).toBe(state);
    state = play(state, choose('s7'), noPotion);
    expect(state).toMatchObject({ phase: 'dawn', fallenIds: ['s7'], winner: null, step: null });
    expect(canChoose(state, 's1')).toBe(false);
    state = play(state, wake);
    expect(state.phase).toBe('day');
    expect(play(state, wake)).toBe(state);
    state = play(state, { type: 'lynch', playerId: null });
    expect(state).toMatchObject({ phase: 'night', night: 2, lastGuardedId: 's6', fallenIds: [] });
    // Not the same person twice, and the dead are no longer there.
    expect(play(state, choose('s6'))).toBe(state);
    expect(play(state, choose('s7'))).toBe(state);
  });

  it('saves with the guard or the witch, and poisons once', () => {
    const night = (guarded: string, victim: string) =>
      play(village(), choose(guarded), choose('s1'), wake, choose(victim));
    expect(play(night('s7', 's7'), noPotion).fallenIds).toEqual([]);
    const healed = play(night('s6', 's7'), { type: 'witch', heals: true, poisonId: 's1' });
    expect(healed).toMatchObject({ fallenIds: ['s1'], hasHeal: false, hasPoison: false });
    const again = play(healed, wake, { type: 'lynch', playerId: null }, choose('s5'), choose('s2'), wake, choose('s7'), {
      type: 'witch', heals: true, poisonId: 's2',
    });
    expect(again).toMatchObject({ fallenIds: ['s7'], winner: null });
    // The same person bitten and poisoned dies once.
    expect(play(night('s6', 's7'), { type: 'witch', heals: false, poisonId: 's7' }).fallenIds).toEqual(['s7']);
  });

  it('skips roles that are gone and ends with a winner', () => {
    const small = createWerewolf(seats(5), ['wolf', 'seer', 'villager', 'villager', 'villager'], 'night');
    expect(small.step).toBe('seer');
    let state = play(small, choose('s1'), wake, choose('s2'));
    expect(state).toMatchObject({ phase: 'dawn', fallenIds: ['s2'] });
    expect(play(state, wake, { type: 'lynch', playerId: 's1' })).toMatchObject({ phase: 'over', winner: 'village' });
    state = play(state, wake, { type: 'lynch', playerId: 's3' });
    expect(state).toMatchObject({ phase: 'night', step: 'wolf', winner: null });
    const eaten = play(small, choose('s1'), wake, choose('s2'), wake, { type: 'lynch', playerId: null }, choose('s3'), wake);
    expect(eaten.phase).toBe('day');
    expect(play(eaten, { type: 'lynch', playerId: null }, choose('s4'), wake)).toMatchObject({ phase: 'over', winner: 'wolves' });
  });

  it('starts without a night when nobody has anything to do', () => {
    expect(createWerewolf(seats(5), [], 'night').step).toBeNull();
  });
});

describe('strokes', () => {
  const line = (count: number, step = 5) => Array.from({ length: count }, (_, index) => ({ x: (index * step) % 1000, y: 10 }));

  it('sends little and comes back the same', () => {
    const points = [{ x: 10.4, y: 20 }, { x: 15, y: 18 }, { x: 2000, y: -5 }];
    expect(encodePoints(points)).toEqual([10, 20, 5, -2, 985, -18]);
    expect(decodePoints(encodePoints(points))).toEqual([{ x: 10, y: 20 }, { x: 15, y: 18 }, { x: CANVAS_UNITS, y: 0 }]);
  });

  it('refuses messages that are too long, odd or outside the canvas', () => {
    const batch = { s: 1, c: 0, w: 0, p: [10, 10] };
    const isValid = (changes: object) => strokeBatchSchema.safeParse({ ...batch, ...changes }).success;
    expect(isValid({})).toBe(true);
    for (const changes of [
      { p: [1, 2, 3] }, { p: [-1, 0] }, { p: [900, 0, 900, 0] }, { p: [] }, { c: 8 }, { w: 4 }, { s: 0 },
      { p: Array.from({ length: BATCH_POINTS_MAX * 2 + 2 }, () => 0) }, { p: [0.5, 1] }, { extra: 1 },
    ]) expect(isValid(changes), JSON.stringify(changes)).toBe(false);
  });

  it('drops points that nobody would tell apart', () => {
    expect(thinPoints([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 0 }, { x: 6, y: 0 }])).toEqual([
      { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 6, y: 0 },
    ]);
  });

  it('puts the pieces together, up to a limit', () => {
    const stroke: Stroke = { id: 1, color: 2, width: 1, points: line(150) };
    const batches = toBatches(stroke);
    expect(batches).toHaveLength(3);
    expect(batches.every((batch) => strokeBatchSchema.safeParse(batch).success)).toBe(true);
    const drawing = batches.reduce<Stroke[]>((all, batch) => addBatch(all, batch) ?? all, []);
    expect(drawing).toEqual([stroke]);
    const crowded = Array.from({ length: DRAWING_STROKES_MAX }, (_, id) => ({ id: id + 10, color: 0, width: 0, points: [] }));
    expect(addBatch(crowded, { s: 1, c: 0, w: 0, p: [0, 0] })).toBeNull();
    const heavy = [{ ...stroke, points: line(DRAWING_POINTS_MAX) }];
    expect(addBatch(heavy, { s: 1, c: 0, w: 0, p: [0, 0] })).toBeNull();
    const two = addBatch([stroke, { ...stroke, id: 2 }], { s: 2, c: 0, w: 0, p: [1, 1] });
    expect(two?.map(({ points }) => points.length)).toEqual([150, 151]);
  });
});

describe('party games of the app in the recommender', () => {
  const now = new Date('2026-12-22T20:00:00Z');
  const people = Array.from({ length: 5 }, (_, index) => makeParticipant({ id: uuid(index + 1), name: `P${index}` }));
  const candidates = [makeCandidate({ min_players: 2, max_players: 6 }), ...builtinPartyCandidates()];
  const titles = (changes = {}, table = people) =>
    recommendGames(candidates, table, { ...DEFAULT_RECOMMENDER_FILTERS, ...changes }, now).map(({ game }) => game.title);

  it('describes eight valid games', () => {
    expect(BUILTIN_PARTY_GAMES).toHaveLength(8);
    for (const game of BUILTIN_PARTY_GAMES) expect(gameSchema.safeParse(game).success).toBe(true);
    expect(BUILTIN_PARTY_GAMES.map(builtinSlugOf)).toEqual([...BUILTIN_SLUGS]);
    expect(builtinSlugOf(makeCandidate().game)).toBeNull();
  });

  it('only appear when asked for, without anyone owning them', () => {
    expect(titles()).toEqual(['Catan']);
    const all = titles({ includeBuiltinParty: true });
    expect(all).toHaveLength(9);
    expect(all).toContain('Impostor');
  });

  it('respect players, time, kind, noise and age', () => {
    const include = { includeBuiltinParty: true };
    expect(titles(include, people.slice(0, 2)).toSorted()).toEqual(['Catan', 'Quién soy']);
    expect(titles({ ...include, maxDurationMin: 15 }).toSorted()).toEqual(['Espía', 'Impostor']);
    expect(titles({ ...include, kinds: ['board'] })).toEqual(['Catan']);
    expect(titles({ ...include, noiseLevel: 'talkative' })).not.toContain('Tabú');
    const kids = people.map((person) => ({ ...person, ageTier: 'child_under_7' as const }));
    expect(titles(include, kids)).not.toContain('Hombres Lobo');
    const drawing = recommendGames(candidates, people, { ...DEFAULT_RECOMMENDER_FILTERS, ...include, motivations: ['creatividad_dibujo'] }, now);
    expect(drawing[0]?.game.title).toBe('Pictionary');
  });

  it('remember what has been played and reach the cards of a room', () => {
    const [impostor] = BUILTIN_PARTY_GAMES;
    const plays = new Map([[impostor?.id ?? '', { playCount: 1, avgFunRating: 5, lastPlayedAt: '2026-12-22T19:00:00Z' }]]);
    const deck = buildTinderDeck(builtinPartyCandidates(plays), people, { ...DEFAULT_RECOMMENDER_FILTERS, includeBuiltinParty: true }, now);
    expect(deck).toHaveLength(8);
    expect(deck.find(({ game }) => game.title === 'Impostor')?.cooldownNotice).toContain('Ya lo jugasteis');
  });
});
