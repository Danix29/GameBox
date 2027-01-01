import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INKS, PAPERS } from '../src/lib/bookcase.ts';
import { DARK_GROUND, isSkin, paperOf, SKIN_GROUNDS, SKINS, type Skin } from '../src/lib/skins.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const APP = read('../src/app.css');
const sheetOf = (skin: Skin) => (skin === 'editorial' ? '' : read(`../src/skins/${skin}.css`));

/** The variables that a rule gives, by the selector that opens it. */
function variables(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) return {};
  const body = css.slice(start + selector.length + 2, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value?.trim()]));
}

const colorsOf = (skin: Skin, theme: 'light' | 'oled'): Record<string, string> => ({
  ...variables(APP, `[data-theme='${theme}']`),
  ...variables(sheetOf(skin), `[data-skin='${skin}'][data-theme='${theme}']`),
});

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, other: string): number {
  const [light = 0, dark = 0] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** What is read over what, and how much they must differ. */
const PAIRS = [
  ['ink', 'ground', 4.5],
  ['ink', 'surface', 4.5],
  ['muted', 'ground', 4.5],
  ['muted', 'surface', 4.5],
  ['accent-text', 'ground', 4.5],
  ['accent-text', 'surface', 4.5],
  ['danger', 'ground', 4.5],
  ['danger', 'surface', 4.5],
  ['good', 'ground', 4.5],
  ['good', 'surface', 4.5],
  ['on-accent', 'accent', 4.5],
  ['on-soft', 'soft', 4.5],
  ['edge', 'ground', 3],
  ['bar-ink', 'bar', 4.5],
  ['bar-hover', 'bar', 4.5],
  ['bar-on', 'bar-mark', 4.5],
] as const;

/** Without a bar of its own, a skin has the one of the page. */
function withBar(colors: Record<string, string>): Record<string, string> {
  const bar = colors['bar'] ?? colors['ground'] ?? '';
  return {
    ...colors,
    bar,
    'bar-ink': colors['bar-ink'] ?? colors['muted'] ?? '',
    'bar-hover': colors['bar-hover'] ?? colors['ink'] ?? '',
    'bar-on': colors['bar-on'] ?? colors['accent-text'] ?? '',
    'bar-mark': colors['bar-mark'] ?? bar,
  };
}

describe('skins', () => {
  it('has a sheet for each one, and no other', () => {
    const files = readdirSync(new URL('../src/skins/', import.meta.url)).filter((name) => name.endsWith('.css'));
    expect(files.sort()).toEqual(SKINS.filter((skin) => skin !== 'editorial').map((skin) => `${skin}.css`).sort());
  });

  it.each([null, 7, '', 'neon', 'toString', '__proto__', ['shelf']])('does not take %j for a skin', (value) => {
    expect(isSkin(value)).toBe(false);
  });

  it.each([...INKS, ...PAPERS])('reads white titles over a box of %s', (color) => {
    expect(contrast(color, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  describe.each(SKINS)('%s', (skin) => {
    it.each(['light', 'oled'] as const)('can be read in %s', (theme) => {
      const colors = withBar(colorsOf(skin, theme));
      const faint = PAIRS.flatMap(([front, back, min]) => {
        const ratio = contrast(colors[front] ?? '', colors[back] ?? '');
        return ratio >= min ? [] : [`--${front} (${colors[front]}) on --${back} (${colors[back]}): ${ratio.toFixed(2)}`];
      });
      expect(faint).toEqual([]);
    });

    it.each(['.app-sheet', '.app-main'])('can be read also in its own %s', (place) => {
      const own = variables(sheetOf(skin), `[data-skin='${skin}'][data-theme='light'] ${place}`);
      if (Object.keys(own).length === 0) return;
      const colors = withBar({ ...colorsOf(skin, 'light'), ...own });
      for (const [front, back, min] of PAIRS) {
        expect(contrast(colors[front] ?? '', colors[back] ?? ''), `--${front} on --${back}`).toBeGreaterThanOrEqual(min);
      }
    });

    it('is painted over the color that the phone and the first paint use', () => {
      expect(colorsOf(skin, 'light')['ground']).toBe(SKIN_GROUNDS[skin]);
      expect(colorsOf(skin, 'oled')['ground']).toBe(DARK_GROUND);
    });

    it('says whether what goes over it must be light', () => {
      const { color, isDark } = paperOf(skin, 'light');
      expect(isDark).toBe(contrast(color, '#ffffff') > contrast(color, '#000000'));
      expect(paperOf(skin, 'oled')).toEqual({ color: DARK_GROUND, isDark: true });
    });

    it('only styles itself, moves nothing but transform and opacity, and brings nothing from outside', () => {
      const css = sheetOf(skin).replace(/\/\*[\s\S]*?\*\//g, '');
      const others = [...css.matchAll(/\[data-skin='([\w-]+)'\]/g)].map(([, name]) => name).filter((name) => name !== skin);
      expect(others).toEqual([]);
      for (const [, value = ''] of css.matchAll(/transition(?:-property)?:\s*([^;]+);/g)) {
        expect(value).toMatch(/^(none|(transform|opacity)\b)/);
      }
      expect(css).not.toMatch(/url\(['"]?(https?:|\/\/)/);
    });
  });
});
