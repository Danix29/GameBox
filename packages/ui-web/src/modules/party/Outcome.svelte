<script lang="ts">
  import type { Snippet } from 'svelte';
  import { effects } from '../../lib/effects.svelte.ts';

  const {
    title,
    color = 'var(--accent)',
    ink = 'var(--on-accent)',
    againLabel = 'Otra ronda',
    onagain,
    children,
  }: {
    title: string;
    color?: string;
    ink?: string;
    againLabel?: string;
    /** Missing when only whoever created the room can start again. */
    onagain?: (() => void) | undefined;
    children?: Snippet;
  } = $props();

  $effect(() => effects.play('match'));
</script>

<section class="mx-auto grid max-w-xl gap-4" aria-live="polite">
  <div class="banner" style:background={color} style:color={ink}>
    <h2 class="text-4xl">{title}</h2>
    {@render children?.()}
  </div>
  {#if onagain}
    <button type="button" class="btn min-h-14 text-lg" onclick={onagain}>{againLabel}</button>
  {:else}
    <p class="hint text-center">Quien creó la sala puede empezar otra ronda.</p>
  {/if}
</section>

<style>
  .banner {
    display: grid;
    gap: 0.75rem;
    padding: 1.75rem 1.25rem;
    border-radius: var(--radius);
    text-align: center;
    overflow-wrap: anywhere;
    animation: land 320ms var(--ease-out);
  }

  @keyframes land {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }
</style>
