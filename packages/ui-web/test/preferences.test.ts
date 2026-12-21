import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { parsePreferences, PREFERENCES_KEY, THEME_COLORS } from '../src/lib/preferences-storage.ts';

const DEFAULTS = { theme: 'light', uiMode: 'simple', parentalFilter: false };

describe('parsePreferences', () => {
  it.each([null, '', '{', 'null', '[]', '42', '{"theme":"neon","uiMode":1,"parentalFilter":"yes"}'])(
    'falls back to defaults for %j',
    (raw) => {
      expect(parsePreferences(raw)).toEqual(DEFAULTS);
    },
  );
  it('keeps valid values', () => {
    const saved = { theme: 'oled', uiMode: 'advanced', parentalFilter: true };
    expect(parsePreferences(JSON.stringify(saved))).toEqual(saved);
  });
});

describe('theme-init.js', () => {
  const script = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8');

  function run(stored: string | null) {
    const dataset: Record<string, string> = {};
    const meta = { content: '' };
    runInNewContext(script, {
      localStorage: { getItem: (key: string) => (key === PREFERENCES_KEY ? stored : null) },
      document: { documentElement: { dataset }, querySelector: () => meta },
    });
    return { dataset, color: meta.content };
  }

  it.each(['light', 'dark', 'oled'] as const)('applies %s with the color used by the app', (theme) => {
    expect(run(JSON.stringify({ theme }))).toEqual({ dataset: { theme }, color: THEME_COLORS[theme] });
  });
  it.each([null, '{', 'null', '{"theme":"toString"}', '{"theme":"__proto__"}'])(
    'leaves the defaults for %j',
    (raw) => {
      expect(run(raw).dataset).toEqual({});
    },
  );
});
