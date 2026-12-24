import { shuffle, type Random } from '../random.ts';

export interface TeamPlayer {
  id: string;
  name: string;
  /** Null for whoever has not played yet: they count as the starting rating. */
  elo: number | null;
}
export interface Team {
  players: TeamPlayer[];
  averageElo: number;
}
export interface TeamSplit {
  teams: Team[];
  /** Between the strongest and the weakest average. */
  difference: number;
}

const START_ELO = 1000;
/** Shuffled starting points, besides the draft, for the search to escape from a poor one. */
const RESTARTS = 8;
/** Swaps per start. It always stops by itself; this only guards the time. */
const MAX_SWAPS = 200;

const eloOf = ({ elo }: TeamPlayer) => elo ?? START_ELO;
const average = (players: readonly TeamPlayer[]) =>
  players.reduce((total, player) => total + eloOf(player), 0) / players.length;

/** Deals in a zigzag, 1-2-3-3-2-1, so sizes never differ by more than one. */
function deal(players: readonly TeamPlayer[], teamCount: number): TeamPlayer[][] {
  const teams = Array.from({ length: teamCount }, (): TeamPlayer[] => []);
  players.forEach((player, index) => {
    const position = index % teamCount;
    const isReturning = Math.floor(index / teamCount) % 2 === 1;
    teams[isReturning ? teamCount - 1 - position : position]?.push(player);
  });
  return teams;
}

const spread = (averages: readonly number[]) => Math.max(...averages) - Math.min(...averages);

/** Swaps the pair that helps most until none does. */
function improve(teams: TeamPlayer[][]): number {
  const averages = teams.map(average);
  let best = spread(averages);
  for (let swaps = 0; swaps < MAX_SWAPS && best > 0; swaps += 1) {
    let apply: (() => void) | null = null;
    teams.forEach((one, i) => {
      teams.slice(i + 1).forEach((two, offset) => {
        const j = i + 1 + offset;
        one.forEach((a, x) => {
          two.forEach((b, y) => {
            const gain = eloOf(b) - eloOf(a);
            const next = averages.map((value, team) => {
              if (team === i) return value + gain / one.length;
              return team === j ? value - gain / two.length : value;
            });
            const result = spread(next);
            // The margin avoids going round in circles because of rounding.
            if (result >= best - 1e-9) return;
            best = result;
            apply = () => {
              one[x] = b;
              two[y] = a;
              averages.splice(0, averages.length, ...next);
            };
          });
        });
      });
    });
    const swap = apply as (() => void) | null;
    if (!swap) break;
    swap();
  }
  return best;
}

const describeSplit = (teams: readonly (readonly TeamPlayer[])[]): TeamSplit => ({
  teams: teams.map((team) => ({ players: [...team], averageElo: Math.round(average(team)) })),
  difference: Math.round(spread(teams.map(average))),
});

/** Changes one person for another of a different team. Anything else leaves the split as it was. */
export function swapPlayers(split: TeamSplit, firstId: string, secondId: string): TeamSplit {
  const find = (id: string) => split.teams.flatMap(({ players }) => players).find((player) => player.id === id);
  const teamOf = (id: string) => split.teams.findIndex(({ players }) => players.some((player) => player.id === id));
  const [first, second] = [find(firstId), find(secondId)];
  if (!first || !second || teamOf(firstId) === teamOf(secondId)) return split;
  return describeSplit(
    split.teams.map(({ players }) =>
      players.map((player) => (player.id === firstId ? second : player.id === secondId ? first : player)),
    ),
  );
}

/** Splits people at random or with averages as close as possible. Null when there are too few. */
export function balanceTeams(
  players: readonly TeamPlayer[],
  teamCount: number,
  mode: 'random' | 'elo',
  random: Random,
): TeamSplit | null {
  if (teamCount < 2 || players.length < teamCount) return null;
  let chosen = deal(shuffle(players, random), teamCount);
  if (mode === 'elo') {
    // Shuffled first, so equal ratings do not always end up together.
    chosen = deal(shuffle(players, random).sort((a, b) => eloOf(b) - eloOf(a)), teamCount);
    let difference = improve(chosen);
    for (let start = 0; start < RESTARTS && difference > 0; start += 1) {
      const other = deal(shuffle(players, random), teamCount);
      const result = improve(other);
      if (result < difference) [chosen, difference] = [other, result];
    }
  }
  return describeSplit(chosen);
}
