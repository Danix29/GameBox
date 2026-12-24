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
  const HOLD_MS = 400;
  const REPEAT_MS = 80;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Holding the button already moved it, so letting go must not add one more. */
  let hasRepeated = false;

  const move = (by: number) => onchange(Math.min(max, Math.max(min, value + by)));
  const release = () => clearTimeout(timer);
  $effect(() => release);

  function hold(by: number) {
    hasRepeated = false;
    const repeat = () => {
      const isOver = by < 0 ? value <= min : value >= max;
      if (isOver) return;
      hasRepeated = true;
      move(by);
      timer = setTimeout(repeat, REPEAT_MS);
    };
    release();
    timer = setTimeout(repeat, HOLD_MS);
  }

  function press({ detail }: MouseEvent, by: number) {
    // From the keyboard there is no pointer, and `detail` is 0.
    if (!hasRepeated || detail === 0) move(by);
    hasRepeated = false;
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
    onpointerdown={() => hold(by)}
    onpointerup={release}
    onpointerleave={release}
    onpointercancel={release}
    oncontextmenu={(event) => event.preventDefault()}
    onclick={(event) => press(event, by)}
  >
    {sign}
  </button>
{/snippet}
