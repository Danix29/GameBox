<script lang="ts">
  import { MOTIVATION_LABELS } from '@gamebox/core/constants';
  import { options } from '../../lib/labels.ts';
  import Chip from './Chip.svelte';
  import { MOTIVATION_ICONS } from './motivation-icons.ts';
  import type { GameNight } from './night.svelte.ts';
  import { toggle } from './setup.ts';
  import Switch from './Switch.svelte';

  const TIMES = [
    [30, '30 min'],
    [60, '1 hora'],
    [90, '1 h 30'],
    [120, '2 horas'],
    [180, '3 horas'],
    [null, 'Sin prisa'],
  ] as const;

  const { night }: { night: GameNight } = $props();

  const filters = $derived(night.setup.filters);
  const minors = $derived(night.minors.map(({ name }) => name).join(', '));
</script>

<section class="panel grid gap-5" aria-labelledby="mood-title">
  <div>
    <h2 id="mood-title" class="mb-3">¿Qué os apetece?</h2>
    <div class="flex flex-wrap gap-2">
      {#each options(MOTIVATION_LABELS) as [motivation, label] (motivation)}
        <Chip
          pressed={filters.motivations.includes(motivation)}
          onclick={() => night.filter({ motivations: toggle(filters.motivations, motivation) })}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
            <path d={MOTIVATION_ICONS[motivation]} />
          </svg>
          {label}
        </Chip>
      {/each}
    </div>
  </div>

  <div>
    <h2 class="mb-3">¿Cuánto tiempo tenéis?</h2>
    <div class="flex flex-wrap gap-2">
      {#each TIMES as [minutes, label] (label)}
        <Chip
          pressed={filters.maxDurationMin === minutes}
          onclick={() => night.filter({ maxDurationMin: minutes })}
        >
          {label}
        </Chip>
      {/each}
    </div>
  </div>

  <div>
    <Switch
      label="Filtro parental"
      hint="Quita los juegos para mayores de 16."
      checked={night.hidesMature}
      onchange={(parentalFilter) => night.filter({ parentalFilter })}
    />
    {#if minors}
      <p class="mt-2 rounded-xl border-2 border-(--yellow) px-3 py-2 text-sm" role="status">
        {night.hidesMature
          ? `Está activado porque juega gente menor de 16: ${minors}.`
          : `Ojo: juega gente menor de 16 (${minors}) y pueden salir juegos para mayores.`}
      </p>
    {/if}
  </div>
</section>
