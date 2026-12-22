<script lang="ts">
  import { drawNames } from '@gamebox/core/hangouts/draw';
  import type { PersonRef } from '@gamebox/core/hangouts/expenses';
  import Stepper from '../../lib/components/Stepper.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { pickIndex } from '../../lib/tiebreak.ts';
  import type { HangoutStore } from './store.svelte.ts';

  const { crowd }: { store: HangoutStore; crowd: readonly PersonRef[] } = $props();

  // svelte-ignore state_referenced_locally
  let text = $state(crowd.map(({ name }) => name).join('\n'));
  let count = $state(1);
  let canRepeat = $state(false);
  let winners = $state.raw<readonly string[]>([]);
  const names = $derived(text.split('\n').map((name) => name.trim()).filter((name) => name !== '').slice(0, 200));
  const max = $derived(canRepeat ? 20 : Math.max(1, Math.min(20, names.length)));

  function draw() {
    // Chance of the system, not of Math.random: nobody can say it was rigged.
    winners = drawNames(names, Math.min(count, max), canRepeat, () => pickIndex(2 ** 30) / 2 ** 30);
    effects.play('match');
  }
</script>

<div class="grid gap-4 md:grid-cols-2 md:items-start">
  <section class="panel grid gap-5">
    <label class="field">
      Un nombre o premio por línea ({names.length})
      <textarea class="input min-h-48 py-3" bind:value={text} spellcheck="false"></textarea>
    </label>
    <Stepper label="Cuántos salen" value={Math.min(count, max)} min={1} {max} onchange={(next) => (count = next)} />
    <Switch label="Puede salir el mismo varias veces" checked={canRepeat} onchange={(checked) => (canRepeat = checked)} />
    <button type="button" class="btn min-h-14 text-lg" disabled={names.length === 0} onclick={draw}>{winners.length > 0 ? 'Sortear otra vez' : 'Sortear'}</button>
  </section>
  <section aria-live="polite" aria-label="Resultado del sorteo">
    {#key winners}
      <ol class="grid gap-3">
        {#each winners as name, index (index)}
          <li class="ticket" style:--delay="{index * 120}ms">
            {#if winners.length > 1}<span class="font-display text-xl">{index + 1}</span>{/if}
            <strong class="min-w-0 font-display text-3xl break-words">{name}</strong>
          </li>
        {/each}
      </ol>
    {/key}
  </section>
</div>

<style>
  .ticket {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.125rem 1.25rem;
    border-radius: 1.25rem;
    background: var(--yellow);
    color: #1b1f4b;
    animation: out-of-hat 360ms var(--delay) cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
  }

  @keyframes out-of-hat {
    from {
      opacity: 0;
      transform: translateY(2rem) scale(0.9);
    }
  }
</style>
