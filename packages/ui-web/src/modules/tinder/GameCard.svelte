<script lang="ts">
  import { MOTIVATION_LABELS } from '@gamebox/core/constants';
  import Cover from '../../lib/components/Cover.svelte';
  import { playersLabel } from '../../lib/labels.ts';
  import { MOTIVATION_ICONS } from '../../lib/motivation-icons.ts';
  import type { Card } from './deck.ts';

  const BADGES_MAX = 3;
  const ALERTS_MAX = 2;

  const { card }: { card: Card } = $props();
  const { game, item } = $derived(card);
  const specs = $derived(item?.specs ?? game);
  const facts = $derived(
    [
      playersLabel(specs.min_players, specs.max_players),
      specs.duration_min && `${specs.duration_min}\u00a0min`,
      specs.weight && `dificultad ${specs.weight.toLocaleString('es')}`,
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
  <div class="grid gap-1.5">
    <h3 class="line-clamp-2 text-center text-xl">{game.title}</h3>
    {#if facts}<p class="hint text-center">{facts}</p>{/if}
    {#if game.motivations.length > 0}
      <ul class="flex flex-wrap justify-center gap-1.5" aria-label="Para qué ánimo">
        {#each game.motivations.slice(0, BADGES_MAX) as motivation (motivation)}
          <li class="badge">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
              <path d={MOTIVATION_ICONS[motivation]} />
            </svg>
            {MOTIVATION_LABELS[motivation]}
          </li>
        {/each}
      </ul>
    {/if}
    {#if item?.cooldownNotice}<p class="note is-cooldown">{item.cooldownNotice}</p>{/if}
    {#each item?.alerts.slice(0, ALERTS_MAX) ?? [] as alert, index (index)}
      <p class="note">{alert.message}</p>
    {/each}
  </div>
</article>

<style>
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    height: 100%;
    padding: 1rem;
    overflow: hidden;
    border: 2px solid var(--line);
    border-radius: 1.5rem;
    background: var(--surface);
    box-shadow: 0 6px 0 var(--line);
  }

  .cover-box {
    flex: 1;
    min-height: 0;
    aspect-ratio: 2 / 3;
    margin-inline: auto;
    font-size: 1.125rem;
  }

  .score {
    position: absolute;
    top: 1rem;
    right: 1rem;
    padding: 0.375rem 0.625rem;
    border-radius: 0.875rem;
    background: var(--yellow);
    color: #1b1f4b;
    font-size: 0.75rem;
    text-align: center;
  }

  .score strong {
    display: block;
    font-family: var(--font-display);
    font-size: 1.25rem;
    line-height: 1.1;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.125rem 0.625rem;
    border: 2px solid var(--line);
    border-radius: 999px;
    font-size: 0.8125rem;
  }

  .note {
    padding: 0.25rem 0.625rem;
    border-left: 4px solid var(--yellow);
    background: color-mix(in srgb, var(--yellow) 14%, var(--surface));
    font-size: 0.8125rem;
  }

  .note.is-cooldown {
    border-color: var(--purple);
    background: color-mix(in srgb, var(--purple) 14%, var(--surface));
  }
</style>
