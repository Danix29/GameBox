<script lang="ts">
  import type { Game } from '@gamebox/core';
  import Modal from '../../lib/components/Modal.svelte';
  import Chip from '../../lib/components/Chip.svelte';
  import Elimination from './Elimination.svelte';
  import Roulette from '../../lib/components/Roulette.svelte';
  import { TIEBREAK_MAX } from '../../lib/tiebreak.ts';

  const COUNT_MIN = 3;

  const {
    games,
    names,
    onaccept,
    onclose,
  }: { games: readonly Game[]; names: readonly string[]; onaccept: (winner: Game) => void; onclose: () => void } = $props();

  const most = $derived(Math.min(TIEBREAK_MAX, games.length));
  let wanted = $state(5);
  let mode = $state<'roulette' | 'elimination' | null>(null);

  const count = $derived(Math.min(wanted, most));
  const finalists = $derived(games.slice(0, count));
</script>

<Modal title="¿No os decidís?" {onclose}>
  {#if mode === 'roulette'}
    <Roulette games={finalists} {onaccept} />
  {:else if mode === 'elimination'}
    <Elimination games={finalists} {names} {onaccept} />
  {:else}
    {#if most > COUNT_MIN}
      <fieldset class="mb-5">
        <legend class="mb-2 font-semibold">¿Entre cuántos juegos?</legend>
        <div class="flex flex-wrap gap-2">
          {#each { length: most - COUNT_MIN + 1 }, step (step)}
            <Chip pressed={count === COUNT_MIN + step} onclick={() => (wanted = COUNT_MIN + step)}>
              {COUNT_MIN + step}
            </Chip>
          {/each}
        </div>
      </fieldset>
    {/if}
    <p class="mb-5 text-muted">{finalists.map(({ title }) => title).join(', ')}</p>
    <div class="grid gap-3 sm:grid-cols-2">
      <button type="button" class="btn h-auto flex-col py-4" onclick={() => (mode = 'roulette')}>
        <span class="text-xl">Ruleta</span>
        <span class="text-sm font-medium">Que decida la suerte</span>
      </button>
      <button
        type="button"
        class="btn h-auto flex-col py-4"
        onclick={() => (mode = 'elimination')}
      >
        <span class="text-xl">Descarte</span>
        <span class="text-sm font-medium">Cada persona quita uno hasta que quede el ganador</span>
      </button>
    </div>
  {/if}
</Modal>
