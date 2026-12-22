<script lang="ts">
  import type { Game } from '@gamebox/core';
  import { tick } from 'svelte';
  import Winner from './Winner.svelte';
  import { landingRotation, pickIndex, sliceColor } from '../tiebreak.ts';

  const SPIN_MS = 4200;

  const { games, onaccept }: { games: readonly Game[]; onaccept: (winner: Game) => void } = $props();

  let discarded = $state.raw<readonly string[]>([]);
  let winner = $state.raw<Game | null>(null);
  let isSpinning = $state(false);
  let rotation = $state(0);
  let wheel: HTMLElement;
  let outcome: HTMLElement;

  const options = $derived(games.filter((game) => !discarded.includes(game.id)));
  const slice = $derived(360 / options.length);
  const slices = $derived(
    options.map((game, index) => ({ game, color: sliceColor(index, options.length) })),
  );
  const gradient = $derived(
    slices
      .map(({ color }, index) => `${color.face} ${index * slice}deg ${(index + 1) * slice}deg`)
      .join(', '),
  );

  async function spin() {
    if (isSpinning) return;
    isSpinning = true;
    winner = null;
    // The winner is chosen first; the wheel only shows it.
    const index = pickIndex(options.length);
    const target = landingRotation(rotation, index, options.length, 0.2 + Math.random() * 0.6);
    const isReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animation = wheel.animate(
      [{ transform: `rotate(${rotation}deg)` }, { transform: `rotate(${target}deg)` }],
      { duration: isReduced ? 0 : SPIN_MS, easing: 'cubic-bezier(0.12, 0.75, 0.15, 1)', fill: 'forwards' },
    );
    try {
      await animation.finished;
    } catch {
      return; // Closed in the middle of the spin.
    }
    rotation = target % 360;
    animation.cancel();
    winner = options[index] ?? null;
    isSpinning = false;
    // On a phone it lands below the wheel and the list.
    await tick();
    outcome.scrollIntoView({ block: 'nearest' });
  }

  function spinWithoutWinner() {
    if (!winner) return;
    discarded = [...discarded, winner.id];
    const [last] = options;
    if (options.length === 1 && last) winner = last;
    else void spin();
  }
</script>

<div class="grid items-center gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
  <div class="frame" aria-hidden="true">
    <div class="pointer"></div>
    <div class="wheel" bind:this={wheel} style:background="conic-gradient({gradient})" style:transform="rotate({rotation}deg)">
      {#each slices as { game, color }, index (game.id)}
        <span
          class="number"
          style:color={color.ink}
          style:transform="rotate({(index + 0.5) * slice}deg)"
        >
          {index + 1}
        </span>
      {/each}
    </div>
  </div>

  <ol class="grid gap-2">
    {#each slices as { game, color }, index (game.id)}
      <li class="flex items-center gap-3">
        <span class="tag" style:background={color.face} style:color={color.ink}>{index + 1}</span>
        <span class="min-w-0 font-semibold break-words">{game.title}</span>
      </li>
    {/each}
  </ol>
</div>

<div bind:this={outcome}>
  <div class="mt-6" aria-live="polite">
    {#if winner}<Winner game={winner} />{/if}
  </div>
  <div class="mt-4 flex flex-wrap gap-3">
    {#if winner}
      <button type="button" class="btn" onclick={() => winner && onaccept(winner)}>¡A jugar!</button>
      {#if options.length > 1}
        <button type="button" class="btn btn-quiet" onclick={spinWithoutWinner}>
          {options.length === 2 ? 'Mejor el otro' : 'Girar otra vez sin este'}
        </button>
      {/if}
    {:else}
      <button type="button" class="btn" disabled={isSpinning} onclick={spin}>
        {isSpinning ? 'Girando…' : 'Girar la ruleta'}
      </button>
    {/if}
  </div>
</div>

<style>
  .frame {
    position: relative;
    width: min(100%, 18rem);
    margin-inline: auto;
    padding-top: 1rem;
    /* The corners of the turning square would make the dialog scroll sideways. */
    contain: paint;
  }

  .pointer {
    position: absolute;
    top: 0;
    left: 50%;
    z-index: 1;
    width: 2rem;
    height: 2rem;
    margin-left: -1rem;
    background: var(--ink);
    clip-path: polygon(0 0, 100% 0, 50% 100%);
  }

  .wheel {
    position: relative;
    aspect-ratio: 1;
    border-radius: 50%;
    box-shadow: inset 0 0 0 6px rgb(255 255 255 / 0.3);
    will-change: transform;
  }

  /* Each one spans the wheel from top to center, so turning it moves the number around. */
  .number {
    position: absolute;
    inset: 12% calc(50% - 1rem) 50%;
    transform-origin: 50% 100%;
    font-family: var(--font-display);
    font-size: 1.75rem;
    font-weight: 700;
    line-height: 1;
    text-align: center;
  }

  .tag {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 0.625rem;
    font-family: var(--font-display);
    font-weight: 700;
  }
</style>
