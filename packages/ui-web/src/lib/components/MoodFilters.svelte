<script lang="ts">
  import type { RecommenderFilters } from '@gamebox/core';
  import { MOTIVATION_LABELS } from '@gamebox/core/constants';
  import { options } from '../labels.ts';
  import { MOTIVATION_ICONS } from '../motivation-icons.ts';
  import { toggle } from '../players.ts';
  import Chip from './Chip.svelte';

  const TIMES = [
    [30, '30 min'],
    [60, '1 hora'],
    [90, '1 h 30'],
    [120, '2 horas'],
    [180, '3 horas'],
    [null, 'Sin prisa'],
  ] as const;

  const {
    filters,
    onfilter,
  }: {
    filters: Pick<RecommenderFilters, 'motivations' | 'maxDurationMin'>;
    onfilter: (patch: Partial<RecommenderFilters>) => void;
  } = $props();
</script>

<div>
  <h2 class="mb-3">¿Qué os apetece?</h2>
  <div class="flex flex-wrap gap-2">
    {#each options(MOTIVATION_LABELS) as [motivation, label] (motivation)}
      <Chip
        pressed={filters.motivations.includes(motivation)}
        onclick={() => onfilter({ motivations: toggle(filters.motivations, motivation) })}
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
        onclick={() => onfilter({ maxDurationMin: minutes })}
      >
        {label}
      </Chip>
    {/each}
  </div>
</div>
