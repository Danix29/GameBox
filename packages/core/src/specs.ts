import type { Game } from './catalog.ts';

export type GameSpecs = Pick<Game, 'min_players' | 'max_players' | 'duration_min' | 'weight'>;
export type ExpansionSpecs = GameSpecs & Pick<Game, 'standalone_playable'>;

const pick = (choose: (a: number, b: number) => number, a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : choose(a, b);

/** What the game becomes with every owned expansion that needs it on the table. */
export function resolveEffectiveGameSpecs(
  baseGame: GameSpecs,
  ownedExpansions: readonly ExpansionSpecs[],
): GameSpecs {
  const specs: GameSpecs = {
    min_players: baseGame.min_players,
    max_players: baseGame.max_players,
    duration_min: baseGame.duration_min,
    weight: baseGame.weight,
  };
  for (const expansion of ownedExpansions) {
    if (expansion.standalone_playable) continue;
    specs.min_players = pick(Math.min, specs.min_players, expansion.min_players);
    specs.max_players = pick(Math.max, specs.max_players, expansion.max_players);
    specs.duration_min = pick(Math.max, specs.duration_min, expansion.duration_min);
    specs.weight = pick(Math.max, specs.weight, expansion.weight);
  }
  return specs;
}
