<script lang="ts">
  import type { RecommendationResult } from '@gamebox/core';
  import { library } from '../../lib/library.svelte.ts';
  import { explainWarning, isStrong, scoreParts } from './explain.ts';

  /** Why this game is here, and what to know before opening the box. */
  const { result, isDetailed, skip = 0 }: { result: RecommendationResult; isDetailed: boolean; skip?: number } = $props();

  const REASONS_MAX = 4;
  const reasons = $derived(result.reasons.slice(skip, isDetailed ? undefined : skip + REASONS_MAX));
</script>

{#if reasons.length > 0}
  <ul class="flex flex-wrap gap-1.5" aria-label="Motivos">
    {#each reasons as reason (reason.code)}<li class="tag">{reason.message}</li>{/each}
  </ul>
{/if}
{#if result.warnings.length > 0}
  <ul class="grid gap-1.5" aria-label="Avisos">
    {#each result.warnings as warning, index (index)}
      <li class={['notice-box text-sm', { 'is-strong': isStrong(warning) }]}>
        {explainWarning(warning, (id) => library.platformName(id))}
      </li>
    {/each}
  </ul>
{/if}
{#if isDetailed}
  <details class="text-sm">
    <summary class="w-fit cursor-pointer py-1 font-semibold">Cómo sale esta nota</summary>
    <dl class="data grid max-w-sm grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 pt-1">
      {#each scoreParts(result) as { label, value } (label)}
        <dt>{label}</dt>
        <dd class="text-right font-semibold">{value}</dd>
      {/each}
    </dl>
  </details>
{/if}

<style>
  .is-strong {
    background: none;
    border: 1px solid var(--danger);
    color: var(--danger);
  }
</style>
