import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  choicePatch,
  parsePreferences,
  PREFERENCES_KEY,
  shownTheme,
  themeChoice,
} from '../src/lib/preferences-storage.ts';
import { paperOf, SKINS } from '../src/lib/skins.ts';

const DEFAULTS = { theme: 'light', followsSystem: true, skin: 'editorial', uiMode: 'simple', parentalFilter: false };

describe('parsePreferences', () => {
  it.each([null, '', '{', 'null', '[]', '42', '{"theme":"neon","skin":"neon","uiMode":1,"parentalFilter":"yes"}', '{"skin":"toString"}', '{"skin":7}'])(
    'falls back to defaults for %j',
    (raw) => {
      expect(parsePreferences(raw)).toEqual(DEFAULTS);
    },
  );
  it('keeps valid values', () => {
    const saved = { theme: 'oled', followsSystem: false, skin: 'shelf', uiMode: 'advanced', parentalFilter: true };
    expect(parsePreferences(JSON.stringify(saved))).toEqual(saved);
  });
  it('respects a theme chosen before the automatic one existed', () => {
    expect(parsePreferences('{"theme":"dark"}')).toMatchObject({ theme: 'dark', followsSystem: false });
  });
  it('ignores a corrupt automatic mark when there is a theme', () => {
    expect(parsePreferences('{"theme":"light","followsSystem":"yes"}').followsSystem).toBe(false);
  });
});

describe('themes', () => {
  it.each([
    ['light', false, true, 'light'],
    ['dark', false, false, 'oled'],
    ['oled', false, false, 'oled'],
    ['light', true, true, 'oled'],
    ['oled', true, false, 'light'],
  ] as const)('%s, automatic %s, dark system %s: shows %s', (theme, followsSystem, isSystemDark, shown) => {
    expect(shownTheme({ theme, followsSystem }, isSystemDark)).toBe(shown);
  });

  it.each(['light', 'dark', 'auto'] as const)('choosing %s leaves it chosen', (choice) => {
    for (const theme of ['light', 'dark', 'oled'] as const) {
      for (const followsSystem of [true, false]) {
        expect(themeChoice({ theme, followsSystem, ...choicePatch(choice) })).toBe(choice);
      }
    }
  });
  it('does not touch the theme of the account when it becomes automatic', () => {
    expect(choicePatch('auto')).toEqual({ followsSystem: true });
  });
});

describe('theme-init.js', () => {
  const script = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8');

  function run(stored: string | null, isSystemDark = false) {
    const dataset: Record<string, string> = {};
    const style = { backgroundColor: '' };
    const meta = { content: '' };
    runInNewContext(script, {
      localStorage: { getItem: (key: string) => (key === PREFERENCES_KEY ? stored : null) },
      matchMedia: () => ({ matches: isSystemDark }),
      document: { documentElement: { dataset, style }, querySelector: () => meta },
    });
    return { theme: dataset['theme'], skin: dataset['skin'], color: meta.content, behind: style.backgroundColor };
  }

  /** The first paint and the app must agree, whatever is stored. */
  it.each([
    null,
    '{',
    'null',
    '42',
    '{"theme":"toString"}',
    '{"theme":"__proto__"}',
    '{"theme":"light"}',
    '{"theme":"dark"}',
    '{"theme":"oled"}',
    '{"theme":"oled","followsSystem":true}',
    '{"theme":"light","followsSystem":true}',
    '{"theme":"light","followsSystem":"yes"}',
    '{"skin":"__proto__"}',
    '{"skin":"constructor","theme":"light"}',
    '{"skin":["shelf"],"theme":"light"}',
    ...SKINS.flatMap((skin) => ['light', 'oled'].map((theme) => JSON.stringify({ skin, theme }))),
  ])('paints %j like the app', (raw) => {
    for (const isSystemDark of [true, false]) {
      const { skin, ...values } = parsePreferences(raw);
      const theme = shownTheme(values, isSystemDark);
      const { color } = paperOf(skin, theme);
      expect(run(raw, isSystemDark)).toEqual({ theme, skin, color, behind: color });
    }
  });
});
