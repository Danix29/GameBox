<script lang="ts">
  import type { Game } from '@gamebox/core';
  import { playNowHash } from '../shelf.ts';
  import Cover from './Cover.svelte';

  const { game }: { game: Game } = $props();
  const playNow = $derived(playNowHash(game));
</script>

<div class="winner">
  <div class="w-20 flex-none text-[0.6875rem]"><Cover {game} /></div>
  <p class="min-w-0 flex-1 basis-32">
    <span class="block font-semibold">Hoy toca</span>
    <strong class="block text-2xl leading-tight break-words">{game.title}</strong>
  </p>
  {#if playNow}<a class="btn btn-invert flex-none" href={playNow}>Jugar ahora</a>{/if}
</div>

<style>
  .winner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem;
    padding: 1rem;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    animation: land 260ms var(--ease-out);
  }

  @keyframes land {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }
</style>
