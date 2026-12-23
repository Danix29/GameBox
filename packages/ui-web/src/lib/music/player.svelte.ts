import type { GameKind, Motivation } from '@gamebox/core/constants';
import type { Track } from '@gamebox/core/music';

export interface MusicGame {
  id: string;
  title: string;
  kind: GameKind;
  motivations: readonly Motivation[];
}

/** What sounds, whatever section is open. Small on purpose: the player itself loads on demand. */
class MusicPlayer {
  /** The game of tonight: the last one that was chosen or that had music. */
  table = $state.raw<MusicGame | null>(null);
  game = $state.raw<MusicGame | null>(null);
  tracks = $state.raw<readonly Track[]>([]);
  index = $state(0);
  spotifyUrl = $state.raw<string | null>(null);
  readonly track = $derived(this.tracks[this.index] ?? null);
  readonly isOpen = $derived(this.track !== null || this.spotifyUrl !== null);

  play(game: MusicGame, tracks: readonly Track[], index = 0): void {
    this.table = this.game = game;
    this.spotifyUrl = null;
    this.tracks = tracks;
    this.index = index;
  }

  playSpotify(game: MusicGame, url: string): void {
    this.play(game, []);
    this.spotifyUrl = url;
  }

  /** After the last one comes the first: a match may be longer than a list. */
  skip(step: 1 | -1): void {
    const count = this.tracks.length;
    if (count > 0) this.index = (this.index + step + count) % count;
  }

  close(): void {
    this.game = null;
    this.tracks = [];
    this.spotifyUrl = null;
    this.index = 0;
  }
}

export const player = new MusicPlayer();
