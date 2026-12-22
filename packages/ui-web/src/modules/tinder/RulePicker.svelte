<script lang="ts">
  import Chip from '../../lib/components/Chip.svelte';
  import type { Circle } from '../../lib/people.ts';
  import { DEADLINES, THRESHOLDS, VETOES, type TinderSetup } from './setup.svelte.ts';
  import type { NewRoomMode } from './view.ts';

  const TIMINGS = [
    ['round_end', 'Al acabar cada ronda'],
    ['instant', 'En cuanto coincidáis'],
  ] as const;

  const {
    setup,
    circle,
    mode,
    isNew,
  }: { setup: TinderSetup; circle: Circle | null; mode: NewRoomMode; isNew: boolean } = $props();
  const { choices } = $derived(setup);
  const groups = $derived(circle?.groups ?? []);
</script>

<section class="panel grid gap-5" aria-label="Reglas">
  <div>
    <h2 class="mb-3">¿Cuánta gente tiene que querer?</h2>
    <div class="flex flex-wrap gap-2" role="group" aria-label="Mayoría">
      {#each THRESHOLDS as [thresholdPct, label] (thresholdPct)}
        <Chip pressed={choices.thresholdPct === thresholdPct} onclick={() => setup.change({ thresholdPct })}>
          {label}
        </Chip>
      {/each}
    </div>
  </div>
  <div>
    <h2 class="mb-3">Vetos por persona</h2>
    <div class="flex flex-wrap gap-2" role="group" aria-label="Vetos por persona">
      {#each VETOES as vetoes (vetoes)}
        <Chip pressed={choices.vetoes === vetoes} onclick={() => setup.change({ vetoes })}>
          {vetoes === 0 ? 'Ninguno' : vetoes}
        </Chip>
      {/each}
    </div>
    <p class="hint mt-2">Un veto quita el juego para todo el mundo.</p>
  </div>
  {#if mode === 'local'}
    <div>
      <h2 class="mb-3">¿Cuándo hay match?</h2>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Momento del match">
        {#each TIMINGS as [matchTiming, label] (matchTiming)}
          <Chip pressed={choices.matchTiming === matchTiming} onclick={() => setup.change({ matchTiming })}>
            {label}
          </Chip>
        {/each}
      </div>
    </div>
  {:else if isNew}
    {#if mode === 'async'}
      <div>
        <h2 class="mb-3">¿Hasta cuándo se vota?</h2>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Plazo">
          {#each DEADLINES as days (days)}
            <Chip pressed={choices.days === days} onclick={() => setup.change({ days })}>
              {days === 1 ? '1 día' : `${days} días`}
            </Chip>
          {/each}
        </div>
      </div>
    {/if}
    {#if groups.length > 0}
      <label class="field">
        ¿Quién puede entrar?
        <select class="input" bind:value={setup.groupId}>
          <option value={null}>Cualquiera con el código</option>
          {#each groups as group (group.id)}
            <option value={group.id}>Solo gente de {group.name}</option>
          {/each}
        </select>
      </label>
    {/if}
  {/if}
</section>
