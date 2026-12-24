import { CANVAS_UNITS, type Point, type Stroke } from '@gamebox/core/party/strokes';

/** The first one is the ink of the theme: dark on light and light on dark, on every phone its own. */
export const PEN_COLORS = ['var(--ink)', '#e03545', '#f08a1d', '#e8b400', '#1f9d55', '#3f74ff', '#9a5cf0', '#a4683c'] as const;
export const PEN_NAMES = ['Tinta', 'Rojo', 'Naranja', 'Amarillo', 'Verde', 'Azul', 'Morado', 'Marrón'] as const;
export const PEN_WIDTHS = [6, 14, 30, 60] as const;

/** Beyond this nobody sees the difference in a line, and the memory keeps growing with the square. */
const SHARPNESS_MAX = 2;

/** Draws strokes on a canvas. It only adds what is new, so a long drawing costs the same. */
export class Painter {
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  #colors: readonly string[] = [];
  #ground = '#000000';

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    // Without waiting for the rest of the page: fewer milliseconds between the finger and the line.
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) throw new Error('This browser has no canvas');
    this.#context = context;
  }

  /** Follows the size and the theme. The whole drawing has to be painted again. */
  fit(): void {
    const side = Math.round(this.#canvas.clientWidth * Math.min(devicePixelRatio, SHARPNESS_MAX));
    if (side > 0 && this.#canvas.width !== side) this.#canvas.width = this.#canvas.height = side;
    const style = getComputedStyle(this.#canvas);
    this.#ground = style.backgroundColor;
    this.#colors = PEN_COLORS.map((color) => (color.startsWith('var') ? style.color : color));
  }

  repaint(strokes: readonly Stroke[]): void {
    const { width, height } = this.#canvas;
    this.#context.setTransform(1, 0, 0, 1, 0, 0);
    this.#context.fillStyle = this.#ground;
    this.#context.fillRect(0, 0, width, height);
    for (const stroke of strokes) this.extend(stroke, 0);
  }

  /** Paints a stroke from one of its points on. Curves go through the middle of each pair. */
  extend({ points, color, width }: Stroke, from: number): void {
    const context = this.#context;
    const scale = this.#canvas.width / CANVAS_UNITS;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.strokeStyle = context.fillStyle = this.#colors[color] ?? '#808080';
    context.lineWidth = PEN_WIDTHS[width] ?? 6;
    context.lineCap = context.lineJoin = 'round';
    const [first] = points;
    if (!first) return;
    if (points.length === 1) {
      context.beginPath();
      context.arc(first.x, first.y, context.lineWidth / 2, 0, Math.PI * 2);
      context.fill();
      return;
    }
    const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const start = Math.max(1, from);
    context.beginPath();
    for (let index = start; index < points.length; index += 1) {
      const [before, last, next] = [points[index - 2], points[index - 1], points[index]];
      if (!last || !next) continue;
      const origin = before ? middle(before, last) : last;
      const target = middle(last, next);
      context.moveTo(origin.x, origin.y);
      context.quadraticCurveTo(last.x, last.y, target.x, target.y);
    }
    // The end, until the next point says where it bends.
    const [last, before] = [points.at(-1), points.at(-2)];
    if (last && before) {
      const origin = middle(before, last);
      context.moveTo(origin.x, origin.y);
      context.lineTo(last.x, last.y);
    }
    context.stroke();
  }
}
