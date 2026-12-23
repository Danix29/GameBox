<script lang="ts">
  import type { Snippet } from 'svelte';

  const {
    pressed,
    onclick,
    children,
  }: { pressed: boolean; onclick: () => void; children: Snippet } = $props();
</script>

<button type="button" class="chip" aria-pressed={pressed} {onclick}>{@render children()}</button>

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    max-width: 100%;
    min-height: var(--control);
    padding-inline: 0.875rem;
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition: transform 160ms var(--ease-out);
  }

  .chip:active {
    transform: scale(0.97);
  }

  .chip[aria-pressed='true'] {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
</style>
