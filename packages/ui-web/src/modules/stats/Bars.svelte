<script lang="ts">
  const {
    label,
    max,
    rows,
  }: {
    label: string;
    /** Value of a full bar. */
    max: number;
    rows: readonly { id: string; name: string; value: number; text: string; detail: string }[];
  } = $props();
</script>

<ul class="grid gap-2.5" aria-label={label}>
  {#each rows as { id, name, value, text, detail } (id)}
    <li title="{name}: {text} ({detail})">
      <div class="flex items-baseline justify-between gap-3">
        <span class="min-w-0 break-words">{name}</span>
        <span class="hint flex-none">{detail}</span>
      </div>
      <div class="flex items-center gap-2">
        <span class="track" aria-hidden="true">
          <span class="bar" style:transform="translateX({(Math.min(1, value / max) - 1) * 100}%)"></span>
        </span>
        <span class="flex-none font-semibold whitespace-nowrap tabular-nums">{text}</span>
      </div>
    </li>
  {/each}
</ul>

<style>
  .track {
    flex: 1;
    height: 0.75rem;
    overflow: hidden;
  }

  .bar {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 0 0.25rem 0.25rem 0;
    background: var(--data);
  }
</style>
