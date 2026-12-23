<script lang="ts">
  const { label, value, hint = '' }: { label: string; value: string; hint?: string } = $props();
</script>

<div class="panel grid content-start gap-0.5">
  <dt class="text-muted">{label}</dt>
  <dd class="text-[2.25rem] leading-none font-semibold tracking-[-0.03em] py-1">{value}</dd>
  {#if hint}<dd class="hint">{hint}</dd>{/if}
</div>
