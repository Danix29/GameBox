<script lang="ts">
  import { preferences } from '../preferences.svelte.ts';

  /**
   * A box seen from its corner whose outline is a G. `public/icon.svg` and the icons of the apps
   * repeat this drawing. Its colors work on black and on white, so they do not follow the theme.
   * Over the other skins it is printed in a single ink, `--mark`.
   */
  const { size = 32 }: { size?: number } = $props();
  // Gradients are looked up by id in the whole document.
  const uid = $props.id();
  const isPlain = $derived(preferences.skin !== 'editorial');
  const paint = $derived((name: string) => (isPlain ? 'var(--mark, currentcolor)' : `url(#${uid}-${name})`));
</script>

{#snippet gradient(name: string, from: string, to: string, x1: number, y1: number, x2: number, y2: number)}
  <linearGradient id="{uid}-{name}" gradientUnits="userSpaceOnUse" {x1} {y1} {x2} {y2}>
    <stop stop-color={from} /><stop offset="1" stop-color={to} />
  </linearGradient>
{/snippet}

<svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true">
  <defs>
    {@render gradient('lid', '#d9c6ff', '#a47bff', 20, 40, 108, 24)}
    {@render gradient('left', '#8a55fb', '#5a22d6', 16, 36, 34, 110)}
    {@render gradient('right', '#7a3df2', '#4a17b8', 70, 118, 112, 60)}
    {@render gradient('bar', '#c3a4ff', '#8b56fa', 64, 56, 112, 78)}
  </defs>
  <path fill={paint('lid')} d="M64 8 112.500 36 91 48.400 64 32.800 37 48.400 15.500 36z" />
  <path opacity={isPlain ? 0.62 : 1} fill={paint('left')} d="M15.500 36 37 48.400V79.600L64 95.200V120L15.500 92z" />
  <path opacity={isPlain ? 0.82 : 1} fill={paint('right')} d="M64 120V95.200L91 79.600 112.500 58V92z" />
  <path opacity={isPlain ? 0.92 : 1} fill={paint('bar')} d="M66 58H112.500L91 79.600H66z" />
</svg>
