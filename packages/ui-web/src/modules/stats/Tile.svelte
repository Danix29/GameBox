<script lang="ts">
  const { label, value, hint = '' }: { label: string; value: string; hint?: string } = $props();
</script>

<div class="panel grid content-start gap-0.5">
  <dt class="text-muted">{label}</dt>
  <dd class="font-display text-3xl leading-tight font-bold">{value}</dd>
  {#if hint}<dd class="hint">{hint}</dd>{/if}
</div>
