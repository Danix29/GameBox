<script lang="ts">
  import Cover from '../../../lib/components/Cover.svelte';
  import { formatMinutes, playersLabel } from '../../../lib/labels.ts';
  import { picksOf } from '../../../lib/picks.ts';
  import type { FeatureProps } from './features.ts';

  const { entries, onopen }: FeatureProps = $props();
  const shown = $derived(picksOf(entries, 1, Date.now())[0]);
  const facts = $derived(
    shown
      ? [playersLabel(shown.specs.min_players, shown.specs.max_players), shown.specs.duration_min && formatMinutes(shown.specs.duration_min)]
          .filter(Boolean)
          .join(', ')
      : '',
  );
</script>

{#if shown}
  <!-- The game of the day lights the whole page. -->
  <div class="light" aria-hidden="true"><Cover game={shown.game} /></div>
  <button type="button" class="spot" onclick={() => onopen(shown)}>
    <span class="behind"><Cover game={shown.game} /></span>
    <span class="print"><Cover game={shown.game} /></span>
    <span class="plate">
      <span class="sr-only">Hoy, </span>
      <span class="text-lg leading-tight font-semibold">{shown.game.title}</span>
      {#if facts}<span class="hint">{facts}</span>{/if}
    </span>
  </button>
{/if}

<style>
  .light {
    --cover-ratio: auto;
    position: fixed;
    inset: -4rem;
    z-index: -1;
    opacity: var(--light, 0.55);
    filter: blur(48px) saturate(1.5);
    pointer-events: none;
  }

  .light > :global(.game-cover),
  .behind > :global(.game-cover) {
    height: 100%;
  }

  .spot {
    position: relative;
    isolation: isolate;
    display: grid;
    justify-items: center;
    gap: 1rem;
    width: 100%;
    margin-bottom: 1.25rem;
    padding: 1.25rem 0.625rem 0.625rem;
    overflow: hidden;
    border-radius: 26px;
    box-shadow:
      inset 0 0 0 1px rgb(255 255 255 / 0.35),
      0 14px 30px rgb(0 0 0 / 0.22);
    cursor: pointer;
    transition: transform 220ms var(--ease-out);
  }

  .spot:active {
    transform: scale(0.985);
  }

  .behind {
    --cover-ratio: auto;
    --radius: 0;
    position: absolute;
    inset: -2rem;
    z-index: -1;
    filter: blur(20px) saturate(1.3);
  }

  .print {
    --cover-ratio: 1;
    --radius: 16px;
    width: 11.5rem;
    border-radius: 16px;
    box-shadow: 0 12px 28px rgb(0 0 0 / 0.4);
  }

  .plate {
    display: grid;
    width: 100%;
    padding: 0.75rem 1rem;
    border-radius: 18px;
    background: var(--pane);
    text-align: left;
  }
</style>
