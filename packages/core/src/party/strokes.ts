import * as z from 'zod/mini';

/** The canvas is a square of 1000 x 1000 units, whatever the screen measures. */
export const CANVAS_UNITS = 1000;
export const STROKE_COLORS = 8;
export const STROKE_WIDTHS = 4;
/** Points of one message: 40 ms of a pen at 240 Hz are ten. */
export const BATCH_POINTS_MAX = 64;
export const DRAWING_STROKES_MAX = 400;
export const DRAWING_POINTS_MAX = 20_000;
const MIN_STEP = 3;

export interface Point {
  x: number;
  y: number;
}
export interface Stroke {
  id: number;
  color: number;
  width: number;
  points: Point[];
}

const deltaSchema = z.int().check(z.gte(-CANVAS_UNITS), z.lte(CANVAS_UNITS));
/** A piece of a stroke. Short names because it is sent 25 times per second. */
export const strokeBatchSchema = z.strictObject({
  /** Stroke. */
  s: z.int().check(z.gte(1), z.lte(1_000_000)),
  c: z.int().check(z.gte(0), z.lte(STROKE_COLORS - 1)),
  w: z.int().check(z.gte(0), z.lte(STROKE_WIDTHS - 1)),
  /** x, y of the first point and then the difference with the previous one. */
  p: z.array(deltaSchema).check(z.minLength(2), z.maxLength(BATCH_POINTS_MAX * 2)),
}).check(z.refine(({ p }) => p.length % 2 === 0 && decodePoints(p).every(isInside)));
export type StrokeBatch = z.infer<typeof strokeBatchSchema>;

const isInside = ({ x, y }: Point) => x >= 0 && y >= 0 && x <= CANVAS_UNITS && y <= CANVAS_UNITS;
const toUnits = (value: number) => Math.min(CANVAS_UNITS, Math.max(0, Math.round(value)));

export function encodePoints(points: readonly Point[]): number[] {
  let [lastX, lastY] = [0, 0];
  return points.flatMap((point) => {
    const [x, y] = [toUnits(point.x), toUnits(point.y)];
    const delta = [x - lastX, y - lastY];
    [lastX, lastY] = [x, y];
    return delta;
  });
}

export function decodePoints(deltas: readonly number[]): Point[] {
  const points: Point[] = [];
  let [x, y] = [0, 0];
  for (let index = 0; index + 1 < deltas.length; index += 2) {
    x += deltas[index] as number;
    y += deltas[index + 1] as number;
    points.push({ x, y });
  }
  return points;
}

/** Drops points that nobody would tell apart. The first and the last always stay. O(n). */
export function thinPoints(points: readonly Point[]): Point[] {
  let last: Point | undefined;
  return points.filter((point, index) => {
    const isFar = !last || Math.hypot(point.x - last.x, point.y - last.y) >= MIN_STEP;
    if (!isFar && index < points.length - 1) return false;
    last = point;
    return true;
  });
}

/** Splits what is left to send into messages that everybody will accept. */
export function toBatches({ id, color, width, points }: Stroke): StrokeBatch[] {
  const batches: StrokeBatch[] = [];
  for (let start = 0; start < points.length; start += BATCH_POINTS_MAX) {
    const piece = points.slice(start, start + BATCH_POINTS_MAX);
    batches.push({ s: id, c: color, w: width, p: encodePoints(piece) });
  }
  return batches;
}

/** Adds a piece to the drawing. Null when the drawing is full, so nobody can fill the memory. */
export function addBatch(drawing: readonly Stroke[], { s, c, w, p }: StrokeBatch): Stroke[] | null {
  const points = decodePoints(p);
  const total = drawing.reduce((sum, stroke) => sum + stroke.points.length, points.length);
  if (total > DRAWING_POINTS_MAX) return null;
  if (drawing.some(({ id }) => id === s)) {
    return drawing.map((stroke) =>
      stroke.id === s ? { ...stroke, points: [...stroke.points, ...points] } : stroke,
    );
  }
  return drawing.length >= DRAWING_STROKES_MAX ? null : [...drawing, { id: s, color: c, width: w, points }];
}
