<script lang="ts">
  const {
    label,
    hint = '',
    checked,
    onchange,
  }: { label: string; hint?: string; checked: boolean; onchange: (checked: boolean) => void } =
    $props();
</script>

<label class="flex cursor-pointer items-start gap-3 py-1">
  <input
    type="checkbox"
    class="mt-0.5 size-5 flex-none accent-(--blue)"
    {checked}
    onchange={(event) => onchange(event.currentTarget.checked)}
  />
  <span class="grid">
    <span class="font-semibold">{label}</span>
    {#if hint}<span class="hint">{hint}</span>{/if}
  </span>
</label>
