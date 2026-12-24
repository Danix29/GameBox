<script lang="ts">
  import { untrack } from 'svelte';
  import { holdToRepeat } from '../hold-repeat.ts';

  const {
    label,
    value,
    min,
    max,
    step = 1,
    onchange,
  }: { label: string; value: number; min: number; max: number; step?: number; onchange: (value: number) => void } =
    $props();

  const id = $props.id();

  function move(by: number): boolean {
    const next = Math.min(max, Math.max(min, value + by));
    if (next === value) return false;
    onchange(next);
    return true;
  }
</script>

<div class="grid gap-1.5">
  <span class="font-semibold" id="{id}-label">{label}</span>
  <div class="flex items-center gap-2" role="group" aria-labelledby="{id}-label">
    {@render button('−', `Menos: ${label}`, -step, value <= min)}
    <output class="min-w-12 text-center text-2xl font-semibold tabular-nums">{value}</output>
    {@render button('+', `Más: ${label}`, step, value >= max)}
  </div>
</div>

{#snippet button(sign: string, name: string, by: number, isDisabled: boolean)}
  <button
    type="button"
    class="btn btn-quiet px-4 text-xl select-none"
    aria-label={name}
    disabled={isDisabled}
    {@attach untrack(() => holdToRepeat(() => move(by)))}
  >
    {sign}
  </button>
{/snippet}
