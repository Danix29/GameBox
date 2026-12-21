import { expect, it } from 'vitest';
import {
  buildRecommenderCandidates,
  DEFAULT_RECOMMENDER_FILTERS,
  LIBRARY_STATUSES,
  MOTIVATIONS,
  MULTIPLAYER_MODES,
  recommendGames,
  type Game,
  type LibraryItem,
  type MultiplayerMode,
  type RecommenderFilters,
} from '../src/index.ts';
import { makeGame, makeItem, makeParticipant, uuid } from '../test/fixtures.ts';

// The core compiles without DOM or Node types on purpose. Both exist wherever the tests run.
declare const performance: { now(): number };
declare const console: { info(message: string): void };

const GAMES = 2000;
const PLATFORMS = ['steam', 'xbox', 'ps5', 'nintendo_switch'];
const TIERS = ['adult_18_plus', 'teen_16_17', 'unknown'] as const;
const NOW = new Date('2026-12-21T20:00:00Z');

const pick = <T>(options: readonly T[], n: number): T => options[n % options.length] as T;
const participants = Array.from({ length: 6 }, (_, n) =>
  makeParticipant({
    id: uuid(0xa00 + n),
    name: `Persona ${n}`,
    ageTier: pick(TIERS, n),
    experienceLevel: 2 + (n % 3),
  }),
);

/** 2,000 games with three copies each. One in ten is an expansion of the one before. */
function buildLibrary(modeOf: (n: number) => MultiplayerMode) {
  const games = new Map<string, Game>();
  const items: LibraryItem[] = [];
  for (let n = 0; n < GAMES; n += 1) {
    const isExpansion = n % 10 === 9;
    const game = makeGame({
      id: uuid(n + 1),
      title: `Juego ${(n * 7919) % GAMES}`,
      parent_game_id: isExpansion ? uuid(n) : null,
      standalone_playable: !isExpansion,
      min_players: 1 + (n % 3),
      max_players: 6 + (n % 5),
      best_players: [4 + (n % 4)],
      min_age: 8 + (n % 9),
      duration_min: 15 + ((n * 13) % 180),
      setup_min: n % 25,
      weight: 1 + ((n * 17) % 40) / 10,
      motivations: [pick(MOTIVATIONS, n), pick(MOTIVATIONS, n * 3 + 1)],
      multiplayer_mode: modeOf(n),
    });
    games.set(game.id, game);
    for (let copy = 0; copy < 3; copy += 1) {
      items.push(
        makeItem({
          id: uuid(0x100000 + n * 3 + copy),
          game_id: game.id,
          owner_user_id: pick(participants, n + copy * 2).id,
          platform_id: pick(PLATFORMS, n + copy),
          status: pick(LIBRARY_STATUSES, n + copy * 5),
          knows_rules: n % 7 === 0,
        }),
      );
    }
  }
  const matrix = PLATFORMS.map((platform_id, n) => ({
    platform_id,
    platform_group_id: 1 + (n % 2),
  }));
  const plays = new Map(
    [...games.keys()].flatMap((id, n) =>
      n % 2
        ? [
            [
              id,
              { playCount: n % 6, avgFunRating: 1 + (n % 5), lastPlayedAt: '2026-12-19T20:00:00Z' },
            ] as const,
          ]
        : [],
    ),
  );
  return { items, games, crossplay: new Map([...games.keys()].map((id) => [id, matrix])), plays };
}

/** Warms the JIT up first: the app ranks again on every tap, so that is the speed people feel. */
function average(task: () => unknown): number {
  const ROUNDS = 100;
  for (let round = 0; round < ROUNDS; round += 1) task();
  const start = performance.now();
  for (let round = 0; round < ROUNDS; round += 1) task();
  return (performance.now() - start) / ROUNDS;
}

const everything: RecommenderFilters = {
  ...DEFAULT_RECOMMENDER_FILTERS,
  kinds: [],
  showOutOfRange: true,
  motivations: ['risas_caos', 'cozy_relax'],
  maxDurationMin: 200,
};

// The second one is a guard for slow machines, with data that no real library has.
it.each<[string, number, (n: number) => MultiplayerMode, RecommenderFilters]>([
  [
    'a mixed library',
    5,
    (n) => pick(MULTIPLAYER_MODES, n),
    { ...everything, showOutOfRange: false },
  ],
  ['all online and nothing filtered', 10, () => 'online_each_copy', everything],
])(`ranks ${GAMES} games for 6 players: %s, under %i ms`, (name, budget, modeOf, filters) => {
  const sources = buildLibrary(modeOf);
  const candidates = buildRecommenderCandidates(sources);
  const results = recommendGames(candidates, participants, filters, NOW);
  const milliseconds = average(() => recommendGames(candidates, participants, filters, NOW));
  const joining = average(() => buildRecommenderCandidates(sources));
  console.info(
    `${name}: ${milliseconds.toFixed(2)} ms for ${candidates.length} candidates and ${results.length} results; joining the libraries, ${joining.toFixed(2)} ms`,
  );
  expect(results.length).toBeGreaterThan(100);
  expect(milliseconds).toBeLessThan(budget);
});
