import type { TinderVoteKind } from '@gamebox/core';
import { isReduced } from './spring.ts';

export type Effect = TinderVoteKind | 'match' | 'handoff' | 'roll' | 'tap' | 'alarm';

const STORAGE_KEY = 'gamebox.tinder-sound';
const VIBRATION_KEY = 'gamebox.vibration';

interface Note {
  /** Hertz, and where it slides to. */
  from: number;
  to?: number;
  /** Seconds. */
  at?: number;
  length: number;
  shape?: OscillatorType;
}

const SOUNDS: Readonly<Record<Effect, readonly Note[]>> = {
  no: [{ from: 240, to: 150, length: 0.12, shape: 'triangle' }],
  yes: [{ from: 420, to: 640, length: 0.12 }],
  superlike: [
    { from: 520, to: 780, length: 0.1 },
    { from: 780, to: 1180, at: 0.09, length: 0.16 },
  ],
  veto: [{ from: 180, to: 60, length: 0.26, shape: 'sawtooth' }],
  handoff: [{ from: 520, length: 0.09 }],
  tap: [{ from: 700, to: 520, length: 0.05, shape: 'triangle' }],
  /** Wood against wood, a few times. */
  roll: [0, 0.07, 0.16, 0.29].map((at, index) => ({
    from: 320 - index * 30, to: 120, at, length: 0.05, shape: 'triangle' as const,
  })),
  alarm: [0, 0.22, 0.44].map((at) => ({ from: 880, at, length: 0.16, shape: 'square' as const })),
  match: [
    { from: 523, length: 0.16 },
    { from: 659, at: 0.13, length: 0.16 },
    { from: 784, at: 0.26, length: 0.16 },
    { from: 1047, at: 0.39, length: 0.42 },
  ],
};

const PATTERNS: Readonly<Record<Effect, number | number[]>> = {
  no: 12,
  yes: 18,
  superlike: [15, 35, 25],
  veto: 60,
  handoff: 20,
  tap: 8,
  roll: [10, 30, 10, 50, 15],
  alarm: [120, 60, 120, 60, 200],
  match: [30, 50, 30, 50, 120],
};

/** Longer than any sound. */
const REST_MS = 2000;
/** Peak volume. Pure tones sound louder than they are. */
const VOLUME = 0.14;

function playNotes(audio: AudioContext, notes: readonly Note[]): void {
  for (const { from, to = from, at = 0, length, shape = 'sine' } of notes) {
    const start = audio.currentTime + at;
    const end = start + length;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, end);
    // Fading in and out avoids the click of a wave that is cut.
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(VOLUME, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(end);
  }
}

function readChoice(key: string, fallback: boolean): boolean {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved === 'on';
  } catch {
    return fallback;
  }
}

function saveChoice(key: string, isOn: boolean): void {
  try {
    localStorage.setItem(key, isOn ? 'on' : 'off');
  } catch {
    // The choice lasts until the page closes.
  }
}

/** Sound made on the spot, without files, and vibration where there is any. Neither can fail. */
class Effects {
  /** Off until someone asks for it: people play with others around. */
  soundOn = $state(readChoice(STORAGE_KEY, false));
  vibrationOn = $state(readChoice(VIBRATION_KEY, true));
  #audio: AudioContext | undefined;
  #rest: ReturnType<typeof setTimeout> | undefined;

  toggleSound(): void {
    this.soundOn = !this.soundOn;
    saveChoice(STORAGE_KEY, this.soundOn);
    if (this.soundOn) this.play('yes');
  }

  toggleVibration(): void {
    this.vibrationOn = !this.vibrationOn;
    saveChoice(VIBRATION_KEY, this.vibrationOn);
    this.#vibrate('yes');
  }

  play(effect: Effect): void {
    this.#vibrate(effect);
    if (!this.soundOn) return;
    try {
      this.#audio ??= new AudioContext();
      if (this.#audio.state === 'suspended') void this.#audio.resume();
      playNotes(this.#audio, SOUNDS[effect]);
      this.#restLater(this.#audio);
    } catch (error) {
      console.warn('No sound on this device', error);
    }
  }

  /** An open audio channel keeps part of the phone awake, also in silence. */
  #restLater(audio: AudioContext): void {
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => void audio.suspend().catch(() => undefined), REST_MS);
  }

  #vibrate(effect: Effect): void {
    // Before the first tap the browser refuses, and says so in the console.
    if (!('vibrate' in navigator) || navigator.userActivation?.hasBeenActive === false) return;
    if (!this.vibrationOn || isReduced()) return;
    navigator.vibrate(PATTERNS[effect]);
  }
}

export const effects = new Effects();
