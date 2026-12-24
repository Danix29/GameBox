import {
  addBatch,
  CANVAS_UNITS,
  strokeBatchSchema,
  thinPoints,
  toBatches,
  type Point,
  type Stroke,
  type StrokeBatch,
} from '@gamebox/core/party/strokes';
import * as z from 'zod/mini';

/** Pieces of a stroke are sent this often, and not with every movement. */
export const SEND_MS = 40;

const idSchema = z.string().check(z.minLength(1), z.maxLength(40));
const headSchema = { by: idSchema, turn: z.int().check(z.gte(0)) };
const strokeMessageSchema = z.object({ ...headSchema, b: strokeBatchSchema });
const plainMessageSchema = z.object(headSchema);

export type DrawEvent = 'stroke' | 'undo' | 'clear';
export type DrawSend = (event: DrawEvent, payload: Record<string, unknown>) => void;
export interface DrawView {
  /** From which point of that stroke there is something new. */
  onextend: (stroke: Stroke, from: number) => void;
  /** Everything has to be painted again. */
  onreset: (strokes: readonly Stroke[]) => void;
}

/**
 * The drawing of one turn, on the phone of whoever draws and on those who watch. It only lives
 * in memory and in Broadcast messages: nothing is ever stored.
 */
export class Drawing {
  strokes: Stroke[] = [];
  readonly #view: DrawView;
  readonly #send: DrawSend;
  readonly #head: { by: string; turn: number };
  #current: Stroke | null = null;
  #sentPoints = 0;
  #nextId = 1;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #queue: StrokeBatch[] = [];

  constructor(performerId: string, turn: number, view: DrawView, send: DrawSend) {
    this.#head = { by: performerId, turn };
    this.#view = view;
    this.#send = send;
  }

  // Whoever draws ---------------------------------------------------------------

  begin(point: Point, color: number, width: number): void {
    this.end();
    this.#current = { id: this.#nextId, color, width, points: [] };
    this.#nextId += 1;
    this.#sentPoints = 0;
    this.strokes = [...this.strokes, this.#current];
    this.extend([point]);
  }

  extend(points: readonly Point[]): void {
    const stroke = this.#current;
    if (!stroke) return;
    const from = stroke.points.length;
    const inside = points.map(({ x, y }) => ({
      x: Math.min(CANVAS_UNITS, Math.max(0, Math.round(x))),
      y: Math.min(CANVAS_UNITS, Math.max(0, Math.round(y))),
    }));
    const last = stroke.points.at(-1);
    stroke.points.push(...thinPoints(last ? [last, ...inside] : inside).slice(last ? 1 : 0));
    this.#view.onextend(stroke, from);
    this.#timer ??= setTimeout(() => this.#flush(), SEND_MS);
  }

  end(): void {
    if (!this.#current) return;
    this.#takeNew();
    this.#current = null;
    this.#timer ??= setTimeout(() => this.#flush(), SEND_MS);
  }

  undo(): void {
    this.end();
    this.#flushAll();
    this.strokes = this.strokes.slice(0, -1);
    this.#view.onreset(this.strokes);
    this.#send('undo', this.#head);
  }

  clear(): void {
    this.#current = null;
    this.#queue = [];
    this.strokes = [];
    this.#view.onreset(this.strokes);
    this.#send('clear', this.#head);
  }

  /** For whoever has just arrived. Goes out little by little, like everything else. */
  resend(): void {
    this.#send('clear', this.#head);
    this.#queue = this.strokes.flatMap(toBatches);
    if (this.#current) this.#sentPoints = this.#current.points.length;
    this.#timer ??= setTimeout(() => this.#flush(), SEND_MS);
  }

  close(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  // Whoever watches ---------------------------------------------------------------

  receive(event: string, payload: unknown): void {
    if (event === 'stroke') {
      const message = strokeMessageSchema.safeParse(payload).data;
      if (!message || !this.#isFromPerformer(message)) return;
      const known = this.strokes.find(({ id }) => id === message.b.s);
      const next = addBatch(this.strokes, message.b);
      if (!next) return;
      this.strokes = next;
      const stroke = next.find(({ id }) => id === message.b.s);
      if (stroke) this.#view.onextend(stroke, known?.points.length ?? 0);
      return;
    }
    if (event !== 'undo' && event !== 'clear') return;
    const message = plainMessageSchema.safeParse(payload).data;
    if (!message || !this.#isFromPerformer(message)) return;
    this.strokes = event === 'undo' ? this.strokes.slice(0, -1) : [];
    this.#view.onreset(this.strokes);
  }

  #isFromPerformer = ({ by, turn }: { by: string; turn: number }) => by === this.#head.by && turn === this.#head.turn;

  #takeNew(): void {
    const stroke = this.#current;
    if (!stroke || stroke.points.length === this.#sentPoints) return;
    this.#queue.push(...toBatches({ ...stroke, points: stroke.points.slice(this.#sentPoints) }));
    this.#sentPoints = stroke.points.length;
  }

  #flush(): void {
    this.#timer = undefined;
    this.#takeNew();
    // Two pieces at a time: enough for the fastest hand and gentle when sending a whole drawing.
    for (const b of this.#queue.splice(0, 2)) this.#send('stroke', { ...this.#head, b });
    if (this.#queue.length > 0) this.#timer = setTimeout(() => this.#flush(), SEND_MS);
  }

  #flushAll(): void {
    for (const b of this.#queue.splice(0)) this.#send('stroke', { ...this.#head, b });
  }
}
