import { render } from 'svelte/server';
import { afterEach, expect, it } from 'vitest';
import BggCredit from '../src/lib/components/BggCredit.svelte';
import { preferences } from '../src/lib/preferences.svelte.ts';
import { readFileSync } from 'node:fs';

const root = { dataset: {}, style: {} };
const system = { matches: false, addEventListener: (_: string, listener: () => void) => (onSystemChange = listener) };
let onSystemChange = () => {};
Object.assign(globalThis, {
  document: { documentElement: root, querySelector: () => null },
  matchMedia: () => system,
});
afterEach(() => {
  system.matches = false;
  preferences.update({ theme: 'light', followsSystem: false });
});

it.each([
  ['light', 'powered-by-bgg.svg'],
  ['dark', 'powered-by-bgg-reversed.svg'],
  ['oled', 'powered-by-bgg-reversed.svg'],
] as const)('links the official logo back to BGG in the %s theme', (theme, file) => {
  preferences.update({ theme, followsSystem: false });
  const { body } = render(BggCredit);
  expect(body).toContain('href="https://boardgamegeek.com"');
  expect(body).toContain(file);
  expect(body).toContain('alt="Powered by BGG"');
});

it('changes the logo with the phone when the theme is automatic', () => {
  preferences.watchSystem();
  preferences.update({ theme: 'light', followsSystem: true });
  expect(render(BggCredit).body).not.toContain('reversed');
  system.matches = true;
  onSystemChange();
  expect(render(BggCredit).body).toContain('powered-by-bgg-reversed.svg');
});

it.each(['powered-by-bgg.svg', 'powered-by-bgg-reversed.svg'])(
  '%s carries no active content',
  (file) => {
    const svg = readFileSync(new URL(`../src/lib/assets/${file}`, import.meta.url), 'utf8');
    expect(svg).not.toMatch(/<script|\son\w+=|href=|foreignObject|<!ENTITY/i);
  },
);
