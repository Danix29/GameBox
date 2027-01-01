/**
 * Each skin dresses the same interface: colors and shapes in `src/skins`, and for some of them a
 * way of their own to show the library. The colors of this file are the ones behind the page.
 * `public/theme-init.js` repeats them, because it paints before the bundle arrives.
 */
export const SKIN_GROUNDS = {
  editorial: '#ffffff',
  shelf: '#dcdad6',
  hand: '#6d1330',
  billboard: '#04213a',
  islands: '#0f63a8',
  pieces: '#ffffff',
  glass: '#ffd7a3',
  showcase: '#f3f1f8',
  riso: '#ffffff',
  cartridge: '#5d3fd3',
  snack: '#ffdbe7',
} as const;

export type Skin = keyof typeof SKIN_GROUNDS;
export const SKINS = Object.keys(SKIN_GROUNDS) as Skin[];
export const DEFAULT_SKIN: Skin = 'editorial';
/** Every dark theme, of any skin. */
export const DARK_GROUND = '#000000';

/** They are dark also in their light version, so what goes over them must be light. */
const DARK_BY_NATURE: ReadonlySet<Skin> = new Set<Skin>(['hand', 'billboard', 'islands', 'cartridge']);

export const isSkin = (value: unknown): value is Skin =>
  typeof value === 'string' && Object.hasOwn(SKIN_GROUNDS, value);

export interface Paper {
  color: string;
  isDark: boolean;
}

/** What is behind everything, also around the page on a phone. */
export const paperOf = (skin: Skin, theme: 'light' | 'oled'): Paper =>
  theme === 'oled'
    ? { color: DARK_GROUND, isDark: true }
    : { color: SKIN_GROUNDS[skin], isDark: DARK_BY_NATURE.has(skin) };
