<script lang="ts">
  const {
    legend,
    labels,
    value,
    onchange,
  }: {
    legend: string;
    /** From 1 to 5, in words. */
    labels: readonly string[];
    value: number | null;
    onchange: (value: number | null) => void;
  } = $props();

  const name = $props.id();
</script>

<fieldset class="min-w-0">
  <legend class="mb-1.5 font-semibold">
    {legend}{#if value !== null}<span class="hint">: {labels[Math.round(value) - 1]}</span>{/if}
  </legend>
  <div class="flex gap-1.5">
    {#each labels as label, index (label)}
      <label class="step" title={label}>
        <input
          type="radio"
          class="sr-only"
          {name}
          value={index + 1}
          checked={value !== null && Math.round(value) === index + 1}
          onclick={() => {
            // Tapping the chosen one takes it back.
            if (value === index + 1) onchange(null);
          }}
          onchange={() => onchange(index + 1)}
        />
        <span aria-hidden="true">{index + 1}</span>
        <span class="sr-only">{label}</span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  .step {
    display: grid;
    place-items: center;
    width: var(--control);
    height: var(--control);
    border: 2px solid var(--line);
    border-radius: 0.875rem;
    background: var(--surface);
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 600;
    cursor: pointer;
    transition: transform 120ms ease-out;
  }

  .step:active {
    transform: scale(0.92);
  }

  .step:has(:checked) {
    border-color: var(--yellow);
    background: var(--yellow);
    color: #1b1f4b;
  }

  .step:has(:focus-visible) {
    outline: 3px solid var(--ink);
    outline-offset: 2px;
  }
</style>
