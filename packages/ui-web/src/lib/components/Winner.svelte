<script lang="ts">
  import type { Game } from '@gamebox/core';
  import { playNowHash } from '../shelf.ts';
  import Cover from './Cover.svelte';

  const { game }: { game: Game } = $props();
  const playNow = $derived(playNowHash(game));
</script>

<div class="winner">
  <div class="w-20 flex-none text-[0.6875rem]"><Cover {game} /></div>
  <p class="min-w-0 flex-1">
    <span class="block font-semibold">Hoy toca</span>
    <strong class="block font-display text-2xl leading-tight break-words">{game.title}</strong>
  </p>
  {#if playNow}<a class="btn flex-none" href={playNow}>Jugar ahora</a>{/if}
</div>

<style>
  .winner {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem;
    border-radius: 1.25rem;
    background: var(--yellow);
    color: #1b1f4b;
    animation: land 260ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
  }

  @keyframes land {
    from {
      opacity: 0;
      transform: scale(0.94);
    }
  }
</style>
