<script lang="ts">
  import type { GameKind, RecommenderFilters } from '@gamebox/core';
  import {
    EXPERIENCE_LABELS,
    KINDS,
    NOISE_LABELS,
    options,
    TABLE_SPACE_LABELS,
    TEXT_DEPENDENCY_LABELS,
  } from '../../lib/labels.ts';
  import Chip from './Chip.svelte';
  import type { GameNight } from './night.svelte.ts';
  import { toggle } from './setup.ts';
  import Switch from './Switch.svelte';

  const SETUP_TIMES = [5, 10, 20, 30];
  const PLAYABLE = options(KINDS).filter(([kind]) => kind !== 'utility');
  const SWITCHES = [
    ['pileOfShameMode', 'Rescate de olvidados', 'Da más puntos a los que nadie ha estrenado.'],
    ['requireKnowsRules', 'Solo si alguien se sabe las reglas', ''],
    ['onlyCompleteCopies', 'Solo con copias para todos', 'Quita los juegos en línea a los que les falta una copia.'],
    ['includeSubscriptions', 'Contar los juegos de suscripción', ''],
    ['includeFamilyShared', 'Contar los compartidos en familia', ''],
    ['includeUnofficialLocal', 'Contar las copias locales', ''],
    ['showOutOfRange', 'Mostrar los que se salen de vuestro nivel', 'Aparecen al final, con un aviso.'],
  ] as const satisfies readonly (readonly [keyof RecommenderFilters, string, string])[];

  const { night }: { night: GameNight } = $props();
  const filters = $derived(night.setup.filters);

  function toggleKind(kind: GameKind) {
    night.filter({ kinds: toggle(filters.kinds, kind) });
  }
</script>

{#snippet select<T extends string | number>(
  label: string,
  value: T | null,
  choices: readonly (readonly [T, string])[],
  onchange: (value: T | null) => void,
)}
  <label class="field">
    {label}
    <select
      class="input"
      value={value === null ? '' : String(value)}
      onchange={(event) => {
        const chosen = event.currentTarget.value;
        onchange(choices.find(([key]) => String(key) === chosen)?.[0] ?? null);
      }}
    >
      <option value="">Da igual</option>
      {#each choices as [key, text] (key)}<option value={String(key)}>{text}</option>{/each}
    </select>
  </label>
{/snippet}

<section class="panel grid gap-5" aria-labelledby="advanced-title">
  <h2 id="advanced-title">Más opciones</h2>
  <div class="flex flex-wrap gap-2" role="group" aria-label="Tipo de juego">
    {#each PLAYABLE as [kind, label] (kind)}
      <Chip pressed={filters.kinds.includes(kind)} onclick={() => toggleKind(kind)}>{label}</Chip>
    {/each}
  </div>
  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
    {@render select(
      'Preparación, como mucho',
      filters.maxSetupMin,
      SETUP_TIMES.map((minutes) => [minutes, `${minutes} min`] as const),
      (maxSetupMin) => night.filter({ maxSetupMin }),
    )}
    {@render select('La mesa que hay', filters.tableSpace, options(TABLE_SPACE_LABELS), (tableSpace) =>
      night.filter({ tableSpace }),
    )}
    {@render select('Ruido, como mucho', filters.noiseLevel, options(NOISE_LABELS), (noiseLevel) =>
      night.filter({ noiseLevel }),
    )}
    {@render select(
      'Texto, como mucho',
      filters.maxTextDependency,
      options(TEXT_DEPENDENCY_LABELS),
      (maxTextDependency) => night.filter({ maxTextDependency }),
    )}
    {@render select(
      'Experiencia del grupo',
      filters.experienceLevel,
      EXPERIENCE_LABELS.map((label, index) => [index + 1, `${index + 1}: ${label}`] as const),
      (experienceLevel) => night.filter({ experienceLevel }),
    )}
  </div>
  <div class="grid gap-1">
    {#each SWITCHES as [key, label, hint] (key)}
      <Switch {label} {hint} checked={filters[key]} onchange={(checked) => night.filter({ [key]: checked })} />
    {/each}
  </div>
</section>
