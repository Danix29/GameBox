import type { LibraryEntry, LibraryFilters } from '@gamebox/core';
import type { Component } from 'svelte';
import type { Skin } from '../../../lib/skins.ts';

/** What some skins put before the library. */
export interface FeatureProps {
  /** Those that can be on the table tonight, already filtered. */
  entries: readonly LibraryEntry[];
  filters: LibraryFilters;
  onfilter: (patch: Partial<LibraryFilters>) => void;
  onopen: (entry: LibraryEntry) => void;
}

export const FEATURES: Partial<Record<Skin, () => Promise<{ default: Component<FeatureProps> }>>> = {
  hand: () => import('./Hand.svelte'),
  billboard: () => import('./Poster.svelte'),
  glass: () => import('./Spotlight.svelte'),
  showcase: () => import('./Coverflow.svelte'),
  snack: () => import('./WhoPlays.svelte'),
};
