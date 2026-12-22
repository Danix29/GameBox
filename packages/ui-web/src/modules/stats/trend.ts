export interface TrendPoint {
  x: number;
  y: number;
  elo: number;
  playedAt: string;
}
export interface Trend {
  points: TrendPoint[];
  path: string;
  ticks: { elo: number; y: number }[];
}

/** Clean steps for the axis, so that its labels are round numbers. */
const STEPS = [10, 20, 50, 100, 200, 500, 1000];
const TICKS_MAX = 4;

/** Geometry of the line of ratings inside a box of `width` by `height`. O(n). */
export function buildTrend(
  trend: readonly { playedAt: string; elo: number }[],
  width: number,
  height: number,
): Trend {
  if (trend.length === 0) return { points: [], path: '', ticks: [] };
  const elos = trend.map(({ elo }) => elo);
  const lowest = elos.reduce((a, b) => Math.min(a, b));
  const highest = elos.reduce((a, b) => Math.max(a, b));
  const step =
    STEPS.find((size) => Math.ceil((highest + 1) / size) - Math.floor(lowest / size) < TICKS_MAX) ??
    2000;
  const bottom = Math.floor(lowest / step) * step;
  const top = Math.ceil((highest + 1) / step) * step;
  const toY = (elo: number) => Math.round((height * (top - elo) * 10) / (top - bottom)) / 10;
  const gap = trend.length === 1 ? 0 : width / (trend.length - 1);
  const points = trend.map(({ elo, playedAt }, index) => ({
    x: Math.round((trend.length === 1 ? width / 2 : index * gap) * 10) / 10,
    y: toY(elo),
    elo,
    playedAt,
  }));
  const ticks = Array.from({ length: (top - bottom) / step + 1 }, (_, index) => {
    const elo = bottom + index * step;
    return { elo, y: toY(elo) };
  });
  return { points, path: `M${points.map(({ x, y }) => `${x} ${y}`).join('L')}`, ticks };
}

/** The point closest to a position along the width. */
export const nearestIndex = (points: readonly TrendPoint[], x: number): number =>
  points.reduce(
    (best, point, index) =>
      Math.abs(point.x - x) < Math.abs((points[best]?.x ?? Infinity) - x) ? index : best,
    0,
  );
