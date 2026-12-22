<script lang="ts">
  import type { Achievement } from '@gamebox/core';
  import { WHEEL_COLORS } from '../tiebreak.ts';
  import Icon from './Icon.svelte';
  import Medal from './Medal.svelte';

  const PIECES = 12;

  const { achievements, onclose }: { achievements: readonly Achievement[]; onclose: () => void } =
    $props();

  const first = $derived(achievements[0]);
  const pieces = Array.from({ length: PIECES }, (_, index) => {
    const angle = Math.PI * (1.1 + (0.8 * index) / (PIECES - 1));
    const reach = 5 + (index % 3) * 1.5;
    return {
      color: WHEEL_COLORS[index % WHEEL_COLORS.length]?.face,
      x: `${(Math.cos(angle) * reach).toFixed(1)}rem`,
      y: `${(Math.sin(angle) * reach).toFixed(1)}rem`,
    };
  });
</script>

{#if first}
  <div class="toast panel" role="status">
    <div class="relative">
      {#each pieces as { color, x, y }, index (index)}
        <span class="piece" style:background={color} style:--x={x} style:--y={y} aria-hidden="true"></span>
      {/each}
      <div class="pop"><Medal icon={first.icon} tier={first.tier} size={3.5} /></div>
    </div>
    <div class="min-w-0 flex-1">
      <p class="font-display text-lg leading-tight font-semibold">
        {achievements.length === 1 ? 'Logro conseguido' : `${achievements.length} logros conseguidos`}
      </p>
      <p class="break-words">{achievements.map(({ title }) => title).join(', ')}</p>
      <a class="font-semibold underline underline-offset-4" href="#/partidas?ver=logros" onclick={onclose}>
        Ver mis logros
      </a>
    </div>
    <button type="button" class="btn btn-quiet self-start px-3" aria-label="Cerrar" onclick={onclose}>
      <Icon name="close" size={16} />
    </button>
  </div>
{/if}

<style>
  .toast {
    position: fixed;
    right: 1rem;
    bottom: calc(6.5rem + env(safe-area-inset-bottom));
    left: 1rem;
    z-index: 30;
    display: flex;
    gap: 1rem;
    align-items: center;
    max-width: 28rem;
    margin-inline: auto;
    border-color: var(--ink);
    animation: rise 320ms cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
  }

  .pop {
    animation: pop 420ms 120ms cubic-bezier(0.2, 0.9, 0.3, 1.4) both;
  }

  .piece {
    position: absolute;
    top: 40%;
    left: 40%;
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 0.2rem;
    opacity: 0;
    animation: jump 900ms 260ms cubic-bezier(0.1, 0.7, 0.3, 1) both;
  }

  @media (min-width: 768px) {
    .toast {
      right: 2rem;
      bottom: 2rem;
      left: auto;
      width: 28rem;
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(1.5rem);
    }
  }

  @keyframes pop {
    from {
      transform: scale(0.5);
    }
  }

  @keyframes jump {
    0% {
      opacity: 1;
      transform: none;
    }

    100% {
      opacity: 0;
      transform: translate3d(var(--x), var(--y), 0) rotate(160deg);
    }
  }
</style>
