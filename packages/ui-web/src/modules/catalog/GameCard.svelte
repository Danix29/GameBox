<script lang="ts">
  import { isHeld, isPlayableNow, type LibraryEntry } from '@gamebox/core';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import Cover from '../../lib/components/Cover.svelte';
  import { formatNumber } from '../../lib/formats.ts';
  import { formatMinutes, playersLabel, STATUSES, SUBSCRIPTIONS } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';

  const { entry, onopen }: { entry: LibraryEntry; onopen: () => void } = $props();

  const { item, game, specs, expansions } = $derived(entry);
  const held = $derived(expansions.filter((expansion) => isHeld(expansion.item)).length);
  const players = $derived(playersLabel(specs.min_players, specs.max_players));
  const status = $derived(
    item.subscription_source ? SUBSCRIPTIONS[item.subscription_source] : STATUSES[item.status],
  );
  const isAdvanced = $derived(preferences.uiMode === 'advanced');
</script>

<!-- Some skins print the biggest table on the corner, as on a playing card. -->
<button type="button" class="card game-card" data-seats={specs.max_players} onclick={onopen}>
  <Cover {game} />
  <span class="title game-title">{game.title}</span>
  {#if !isPlayableNow(item) && !isAdvanced}<span class="font-semibold text-accent-text">{STATUSES[item.status]}</span>{/if}
  {#if players}<span class="hint game-seats">{players}</span>{/if}
  {#if held > 0}
    <span class="hint">{held === 1 ? 'Con 1 expansión' : `Con ${held} expansiones`}</span>
  {/if}
  {#if isAdvanced}
    <span class="hint">{library.platformName(item.platform_id)}</span>
    <span class="hint">{status}</span>
    {#if specs.duration_min}<span class="hint">{formatMinutes(specs.duration_min)}</span>{/if}
    {#if specs.weight}<span class="hint">Dificultad {formatNumber(specs.weight)} de 5</span>{/if}
  {/if}
</button>

<style>
  .card {
    display: grid;
    align-content: start;
    width: 100%;
    height: 100%;
    text-align: left;
    cursor: pointer;
    transition: transform 220ms var(--ease-out);
    /* Skips the work of cards that are off screen in long libraries. */
    content-visibility: auto;
    contain-intrinsic-size: auto 18rem;
  }

  @media (hover: hover) {
    .card:hover .title {
      text-decoration: underline;
      text-decoration-thickness: 2px;
      text-underline-offset: 3px;
    }
  }

  .card:active {
    transform: scale(0.985);
  }

  /* The size of the letters comes from the shelf, which makes some games bigger. */
  .title {
    display: -webkit-box;
    margin-top: 0.625rem;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    font-weight: 600;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
</style>
