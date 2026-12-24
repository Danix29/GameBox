<script lang="ts">
  import { drawNames } from '@gamebox/core/hangouts/draw';
  import type { PersonRef } from '@gamebox/core/hangouts/expenses';
  import Stepper from '../../lib/components/Stepper.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import { effects } from '../../lib/effects.svelte.ts';
  import { share } from '../../lib/share.ts';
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

  /** Whoever has won once is out of the hat for the next one. */
  function takeOut() {
    const left = [...names];
    for (const winner of new Set(winners)) left.splice(left.indexOf(winner), 1);
    [text, winners] = [left.join('\n'), []];
  }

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
            {#if winners.length > 1}<span class="text-xl">{index + 1}</span>{/if}
            <strong class="min-w-0 text-3xl break-words">{name}</strong>
          </li>
        {/each}
      </ol>
    {/key}
    {#if winners.length > 0}
      <button
        type="button"
        class="btn btn-quiet mt-4"
        onclick={() => void share({ title: 'Sorteo', text: winners.length === 1 ? `Ha salido ${winners[0]}.` : ['Han salido:', ...winners.map((name, index) => `${index + 1}. ${name}`)].join('\n') })}
      >
        Compartir el resultado
      </button>
      {#if names.length > new Set(winners).size}
        <button type="button" class="btn btn-quiet mt-4" onclick={takeOut}>Quitar del sombrero a quien ha salido</button>
      {/if}
    {/if}
  </section>
</div>

<style>
  .ticket {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.125rem 1.25rem;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    animation: out-of-hat 360ms var(--delay) var(--ease-out) both;
  }

  @keyframes out-of-hat {
    from {
      opacity: 0;
      transform: translateY(2rem) scale(0.9);
    }
  }
</style>
