<script lang="ts">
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
  const move = (by: number) => onchange(Math.min(max, Math.max(min, value + by)));
</script>

<div class="grid gap-1.5">
  <span class="font-semibold" id="{id}-label">{label}</span>
  <div class="flex items-center gap-2" role="group" aria-labelledby="{id}-label">
    <button type="button" class="btn btn-quiet px-4 text-xl" aria-label="Menos" disabled={value <= min} onclick={() => move(-step)}>−</button>
    <output class="min-w-12 text-center font-display text-2xl font-semibold tabular-nums">{value}</output>
    <button type="button" class="btn btn-quiet px-4 text-xl" aria-label="Más" disabled={value >= max} onclick={() => move(step)}>+</button>
  </div>
</div>
