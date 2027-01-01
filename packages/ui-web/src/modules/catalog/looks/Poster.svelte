<script lang="ts">
  import Cover from '../../../lib/components/Cover.svelte';
  import { formatMinutes, playersLabel } from '../../../lib/labels.ts';
  import { picksOf } from '../../../lib/picks.ts';
  import type { FeatureProps } from './features.ts';

  const { entries, onopen }: FeatureProps = $props();

  const IN_TOWN = 12;
  const billed = $derived(picksOf(entries, IN_TOWN, Date.now()));
  let chosenId = $state('');
  const at = $derived(Math.max(0, billed.findIndex(({ item }) => item.id === chosenId)));
  const shown = $derived(billed[at]);
  const facts = $derived(
    shown
      ? [playersLabel(shown.specs.min_players, shown.specs.max_players), shown.specs.duration_min && formatMinutes(shown.specs.duration_min)]
          .filter(Boolean)
          .join(', ')
      : '',
  );
  const go = (by: number) => (chosenId = billed[(at + by + billed.length) % billed.length]?.item.id ?? '');
  /** A long title needs smaller letters to fill the same poster. */
  const size = $derived(Math.min(6.25, Math.max(2.5, 34 / Math.max(5, ...(shown?.game.title ?? '').split(' ').map((word) => word.length)))));
</script>

{#if shown}
  <section class="poster" aria-labelledby="poster-title">
    {#key shown.item.id}
      <div class="behind" aria-hidden="true"><Cover game={shown.game} /></div>
      <div class="print"><Cover game={shown.game} /></div>
    {/key}
    <h2 id="poster-title" class="title" style:font-size="{size.toFixed(2)}rem">{shown.game.title}</h2>
    {#if facts}<p class="font-semibold">{facts}</p>{/if}
    <div class="mt-3 flex gap-2">
      <button type="button" class="btn grow" onclick={() => onopen(shown)}>Ver ficha</button>
      {#if billed.length > 1}
        <button type="button" class="btn step" aria-label="Juego anterior" onclick={() => go(-1)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15.500 3l3 3-6 6 6 6-3 3-9-9z" /></svg>
        </button>
        <button type="button" class="btn step" aria-label="Juego siguiente" onclick={() => go(1)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.500 3l-3 3 6 6-6 6 3 3 9-9z" /></svg>
        </button>
      {/if}
    </div>
    <ul class="strip" aria-label="En cartelera">
      {#each billed as entry, index (entry.item.id)}
        <li>
          <button type="button" aria-label={entry.game.title} aria-pressed={index === at} onclick={() => (chosenId = entry.item.id)}>
            <Cover game={entry.game} />
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .poster {
    position: relative;
    isolation: isolate;
    margin: 0 -1.25rem 1.5rem;
    padding: 1.25rem 1.25rem 1rem;
    overflow: hidden;
  }

  /* The thumbnails are small: out of focus they fill a wall, and in focus they stay sharp. */
  .behind {
    --cover-ratio: auto;
    position: absolute;
    inset: -3rem;
    z-index: -1;
    opacity: 0.85;
    filter: blur(26px) saturate(1.4);
  }

  .behind > :global(.game-cover) {
    height: 100%;
  }

  .poster::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background: linear-gradient(transparent 0, color-mix(in srgb, var(--ground), transparent 22%) 46%, var(--ground) 88%);
  }

  .print {
    --cover-ratio: 1;
    width: min(15rem, 64%);
    margin-bottom: 1.25rem;
    box-shadow: 0 18px 40px rgb(0 0 0 / 0.5);
  }

  .title {
    overflow: hidden;
    line-height: 0.86;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
    margin-bottom: 0.75rem;
  }

  .step {
    --face: var(--soft);
    --label: var(--on-soft);
    width: 3.25rem;
    padding: 0;
  }

  .strip {
    display: flex;
    gap: 0.5rem;
    margin: 1rem -1.25rem 0;
    padding: 4px 1.25rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .strip li {
    flex: none;
    width: 3.75rem;
  }

  .strip button {
    --cover-ratio: 3 / 4;
    display: block;
    width: 100%;
    cursor: pointer;
  }

  .strip button[aria-pressed='true'] {
    outline: 3px solid var(--accent);
  }

  @media (min-width: 768px) {
    .poster,
    .strip {
      margin-inline: 0;
    }
  }
</style>
