<script lang="ts">
  import { isPlayableNow, type LibraryEntry } from '@gamebox/core';
  import Cover from '../../lib/components/Cover.svelte';
  import { countLabel, formatMinutes, playersLabel, STATUSES } from '../../lib/labels.ts';

  const { entry, onopen }: { entry: LibraryEntry; onopen: () => void } = $props();

  const { item, game, specs, expansions } = $derived(entry);
  const facts = $derived(
    [
      !isPlayableNow(item) && STATUSES[item.status],
      playersLabel(specs.min_players, specs.max_players),
      specs.duration_min && formatMinutes(specs.duration_min),
      expansions.length > 0 && countLabel(expansions.length, 'expansión', 'expansiones'),
    ].filter(Boolean),
  );
</script>

<button type="button" class="row game-row" onclick={onopen}>
  <span class="thumb"><Cover {game} /></span>
  <span class="min-w-0">
    <span class="block text-lg leading-tight font-semibold break-words">{game.title}</span>
    <span class="hint block">{facts.join(', ')}</span>
  </span>
</button>

<style>
  .row {
    display: grid;
    grid-template-columns: 2.5rem minmax(0, 1fr);
    align-items: center;
    gap: 0.875rem;
    width: 100%;
    min-height: 4.5rem;
    padding-block: 0.5rem;
    text-align: left;
    cursor: pointer;
    /* Skips the work of rows that are off screen. */
    content-visibility: auto;
    contain-intrinsic-size: auto 4.75rem;
  }

  .thumb {
    --cover-ratio: 1;
  }

  @media (hover: hover) {
    .row:hover span span:first-child {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
  }
</style>
