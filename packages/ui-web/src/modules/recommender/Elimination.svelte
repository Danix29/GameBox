<script lang="ts">
  import type { Game } from '@gamebox/core';
  import Cover from '../../lib/components/Cover.svelte';
  import { turnOf } from '../../lib/tiebreak.ts';
  import Winner from '../../lib/components/Winner.svelte';

  const {
    games,
    names,
    onaccept,
  }: { games: readonly Game[]; names: readonly string[]; onaccept: (winner: Game) => void } = $props();

  let discarded = $state.raw<readonly string[]>([]);

  const left = $derived(games.filter((game) => !discarded.includes(game.id)));
  const winner = $derived(left.length === 1 ? left[0] : undefined);
  const next = $derived(turnOf(names, discarded.length));
</script>

<div aria-live="polite">
  {#if winner}
    <Winner game={winner} />
  {:else}
    <h3 class="text-2xl">Turno de {next}</h3>
    <p class="text-muted">
      Toca el que menos te apetece{names.length > 1 ? ' y pasa el móvil' : ''}. Quedan {left.length}.
    </p>
  {/if}
</div>

{#if !winner}
  <ul class="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4">
    {#each left as game (game.id)}
      <li>
        <button
          type="button"
          class="discard"
          aria-label="Descartar {game.title}"
          onclick={() => (discarded = [...discarded, game.id])}
        >
          <Cover {game} />
          <span class="mt-1.5 line-clamp-2 text-sm font-semibold">{game.title}</span>
        </button>
      </li>
    {/each}
  </ul>
{/if}

<div class="mt-5 flex flex-wrap gap-3">
  {#if winner}<button type="button" class="btn" onclick={() => onaccept(winner)}>¡A jugar!</button>{/if}
  {#if discarded.length > 0}
    <button type="button" class="btn btn-quiet" onclick={() => (discarded = discarded.slice(0, -1))}>
      Deshacer
    </button>
  {/if}
</div>

<style>
  .discard {
    width: 100%;
    font-size: 0.75rem;
    text-align: left;
    cursor: pointer;
    transition: transform 120ms ease-out;
  }

  .discard:active {
    transform: scale(0.94);
  }
</style>
