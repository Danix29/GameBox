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
    border: 2px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition: transform 120ms ease-out;
  }

  .chip:active {
    transform: scale(0.96);
  }

  .chip[aria-pressed='true'] {
    border-color: var(--yellow);
    background: var(--yellow);
    color: #1b1f4b;
  }
</style>
