<script lang="ts">
  import { MOTIVATION_LABELS } from '@gamebox/core/constants';
  import Cover from '../../lib/components/Cover.svelte';
  import { playersLabel } from '../../lib/labels.ts';
  import { MOTIVATION_ICONS } from '../../lib/motivation-icons.ts';
  import type { Card } from './deck.ts';
  import { formatNumber } from '../../lib/formats.ts';

  const BADGES_MAX = 3;
  const ALERTS_MAX = 2;

  const { card }: { card: Card } = $props();
  const { game, item } = $derived(card);
  const specs = $derived(item?.specs ?? game);
  const facts = $derived(
    [
      playersLabel(specs.min_players, specs.max_players),
      specs.duration_min && `${specs.duration_min}\u00a0min`,
      specs.weight && `dificultad ${formatNumber(specs.weight)}`,
    ]
      .filter(Boolean)
      .join(', '),
  );
</script>

<article class="card">
  <div class="cover-box"><Cover {game} /></div>
  {#if item && !item.isOutOfRange}
    <p class="score"><strong>{item.score} %</strong> afinidad</p>
  {/if}
  <div class="text">
    <h3 class="line-clamp-2 text-2xl leading-none">{game.title}</h3>
    {#if facts}<p class="hint">{facts}</p>{/if}
    {#if game.motivations.length > 0}
      <ul class="flex flex-wrap gap-x-3 gap-y-1" aria-label="Para qué ánimo">
        {#each game.motivations.slice(0, BADGES_MAX) as motivation (motivation)}
          <li class="badge tag">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
              <path d={MOTIVATION_ICONS[motivation]} />
            </svg>
            {MOTIVATION_LABELS[motivation]}
          </li>
        {/each}
      </ul>
    {/if}
    {#if item?.cooldownNotice}<p class="notice-box note">{item.cooldownNotice}</p>{/if}
    {#each item?.alerts.slice(0, ALERTS_MAX) ?? [] as alert, index (index)}
      <p class="notice-box note">{alert.message}</p>
    {/each}
  </div>
</article>

<style>
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--ground);
  }

  .cover-box {
    position: relative;
    flex: 1;
    min-height: 0;
    font-size: 1.5rem;
  }

  .cover-box > :global(*) {
    position: absolute;
    inset: 0;
    aspect-ratio: auto;
    border-radius: 0;
  }

  .text {
    display: grid;
    gap: 0.375rem;
    padding: 0.875rem 1rem 1rem;
  }

  .score {
    position: absolute;
    top: 0;
    right: 0;
    padding: 0.375rem 0.75rem;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .score strong {
    font-size: 1.375rem;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.8125rem;
  }

  .note {
    padding: 0.25rem 0.625rem;
    font-size: 0.8125rem;
  }
</style>
