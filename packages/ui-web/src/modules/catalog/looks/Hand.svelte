<script lang="ts">
  import Cover from '../../../lib/components/Cover.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import { playersLabel } from '../../../lib/labels.ts';
  import { picksOf } from '../../../lib/picks.ts';
  import type { FeatureProps } from './features.ts';

  const { entries, onopen }: FeatureProps = $props();

  const CARDS = 3;
  let turn = $state(0);
  const hand = $derived(picksOf(entries, CARDS, Date.now(), turn));
</script>

{#if hand.length === CARDS}
  <section class="hand" aria-labelledby="hand-title">
    <div class="flex items-center justify-between gap-3">
      <h2 id="hand-title">Tu mano de hoy</h2>
      <button type="button" class="btn btn-quiet px-3" onclick={() => (turn += 1)}><Icon name="cards" size={18} />Otra mano</button>
    </div>
    <div class="felt">
      {#key turn}
        {#each hand as entry, index (entry.item.id)}
          <button type="button" class="card" style:--at={index - 1} onclick={() => onopen(entry)}>
            <span class="corner">{entry.specs.max_players ?? '?'}<Icon name="meeple" size={17} /></span>
            <Cover game={entry.game} />
            <span class="name">{entry.game.title}</span>
            <span class="sr-only">{playersLabel(entry.specs.min_players, entry.specs.max_players)}</span>
          </button>
        {/each}
      {/key}
    </div>
  </section>
{/if}

<style>
  .hand {
    margin-bottom: 1.5rem;
  }

  .felt {
    position: relative;
    height: 21rem;
    margin-inline: -1.25rem;
    overflow: hidden;
  }

  .card {
    --cover-ratio: 1;
    --radius: 6px;
    position: absolute;
    top: 1.75rem;
    left: 50%;
    display: grid;
    align-content: start;
    gap: 0.5rem;
    width: 11.25rem;
    min-height: 16.5rem;
    margin-left: -5.625rem;
    padding: 0.5rem 0.75rem 0.75rem;
    border-radius: 14px;
    background: var(--card, #ffffff);
    box-shadow:
      0 0 0 1px rgb(0 0 0 / 0.12),
      0 10px 22px rgb(0 0 0 / 0.35);
    color: var(--card-ink, #2c0512);
    cursor: pointer;
    /* As held by someone: they open from a point under the table. */
    transform: translate3d(calc(var(--at) * 6.5rem), calc(var(--at) * var(--at) * 1.6rem), 0) rotate(calc(var(--at) * 14deg));
    transition: transform 360ms var(--ease-out);
  }

  /* The one in the middle is over the other two. */
  .card:nth-child(2) {
    z-index: 1;
  }

  .card:active {
    transform: translate3d(calc(var(--at) * 6.5rem), calc(var(--at) * var(--at) * 1.6rem - 0.5rem), 0) rotate(calc(var(--at) * 14deg));
    transition-duration: 100ms;
  }

  @starting-style {
    .card {
      transform: translate3d(0, 20rem, 0) rotate(0);
    }
  }

  .corner {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--card-mark, #6d1330);
    font-family: var(--font-display);
    font-size: 1.375rem;
    line-height: 1;
  }

  .name {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    font-family: var(--font-display);
    font-size: 1.0625rem;
    line-height: 1.15;
    text-align: center;
  }

  @media (min-width: 768px) {
    .felt {
      margin-inline: 0;
    }
  }
</style>
