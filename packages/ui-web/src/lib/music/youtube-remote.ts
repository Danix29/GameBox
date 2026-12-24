import * as z from 'zod/mini';

export const YOUTUBE_ORIGIN = 'https://www.youtube-nocookie.com';
/** States that YouTube gives to its player. */
export const YOUTUBE_STATE = { ended: 0, playing: 1, paused: 2, buffering: 3 } as const;

const GREETING_MS = 250;
const GREETINGS = 40;

const messageSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('onReady') }),
  z.object({ event: z.enum(['initialDelivery', 'infoDelivery']), info: z.nullish(z.object({ playerState: z.optional(z.number()) })) }),
  z.object({ event: z.literal('onStateChange'), info: z.number() }),
  z.object({ event: z.literal('onError'), info: z.number() }),
]);

export interface RemoteEvents {
  onready: () => void;
  onstate: (state: number) => void;
  onerror: (code: number) => void;
}

interface Frame {
  postMessage: (message: string, targetOrigin: string) => void;
}

/**
 * The messages of the official IFrame API. We send them ourselves because loading its script
 * would let YouTube run code inside GameBox. If they ever change, the buttons of the video
 * still work.
 */
export class YoutubeRemote {
  #isReady = false;
  #state: number | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly frame: () => Frame | null,
    private readonly events: RemoteEvents,
  ) {}

  get isReady(): boolean {
    return this.#isReady;
  }

  /** Call when the frame loads. It does not say when it starts listening, so we insist. */
  greet(): void {
    this.stop();
    let left = GREETINGS;
    const send = () => {
      this.#post({ event: 'listening', id: 1, channel: 'widget' });
      left -= 1;
      if (left === 0) clearInterval(this.#timer);
    };
    send();
    this.#timer = setInterval(send, GREETING_MS);
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#isReady = false;
    this.#state = null;
  }

  command(func: 'playVideo' | 'pauseVideo' | 'loadVideoById', ...args: string[]): void {
    this.#post({ event: 'command', func, args });
  }

  /** Any page can send messages: only those of our frame count. */
  receive({ origin, source, data }: Pick<MessageEvent<unknown>, 'origin' | 'source' | 'data'>): void {
    if (origin !== YOUTUBE_ORIGIN || source === null || source !== this.frame() || typeof data !== 'string') return;
    const message = messageSchema.safeParse(parseJson(data)).data;
    if (!message) return;
    this.#open();
    switch (message.event) {
      case 'onReady':
        return;
      case 'onError':
        return this.events.onerror(message.info);
      case 'onStateChange':
        return this.#change(message.info);
      default:
        if (message.info?.playerState !== undefined) this.#change(message.info.playerState);
    }
  }

  #open(): void {
    if (this.#isReady) return;
    clearInterval(this.#timer);
    this.#isReady = true;
    for (const name of ['onStateChange', 'onError']) {
      this.#post({ event: 'command', func: 'addEventListener', args: [name] });
    }
    this.events.onready();
  }

  /** The same state arrives twice, by its event and by the regular report. */
  #change(state: number): void {
    if (state === this.#state) return;
    this.#state = state;
    this.events.onstate(state);
  }

  #post(message: object): void {
    this.frame()?.postMessage(JSON.stringify(message), YOUTUBE_ORIGIN);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
