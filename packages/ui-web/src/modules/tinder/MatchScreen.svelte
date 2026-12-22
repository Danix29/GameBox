<script lang="ts">
  import type { Game } from '@gamebox/core';
  import Cover from '../../lib/components/Cover.svelte';
  import { openPlayForm, toPlayedGame, type PlayDraft } from '../../lib/play-draft.ts';
  import { WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import { effects } from '../../lib/effects.svelte.ts';
  import { playNowHash } from '../../lib/shelf.ts';
  import { viewHash } from './view.ts';

  const PIECES = 18;

  const {
    game,
    isMatch,
    detail = '',
    players,
    onagain,
  }: {
    game: Game;
    /** False when the tiebreak chose it. */
    isMatch: boolean;
    detail?: string;
    /** Everyone who voted, to write the match down without typing them again. */
    players: PlayDraft['players'];
    onagain?: () => void;
  } = $props();

  const playNow = $derived(playNowHash(game));
  // Wooden pieces that jump out of the box, spread like a fan.
  const pieces = Array.from({ length: PIECES }, (_, index) => {
    const angle = Math.PI * (1.05 + (0.9 * index) / (PIECES - 1));
    const reach = 9 + (index % 4) * 2.5;
    return {
      color: WHEEL_COLORS[index % WHEEL_COLORS.length]?.face,
      x: `${(Math.cos(angle) * reach).toFixed(1)}rem`,
      y: `${(Math.sin(angle) * reach).toFixed(1)}rem`,
      turn: `${(index % 2 ? 1 : -1) * (120 + index * 20)}deg`,
    };
  });

  $effect(() => effects.play('match'));
</script>

<section class="match" aria-live="assertive">
  <h2 class="title">{isMatch ? '¡Match!' : 'Hoy toca'}</h2>
  <div class="box">
    {#each pieces as { color, x, y, turn }, index (index)}
      <span
        class="piece"
        style:background={color}
        style:--x={x}
        style:--y={y}
        style:--turn={turn}
        aria-hidden="true"
      ></span>
    {/each}
    <div class="lid"><Cover {game} /></div>
  </div>
  <p class="font-display text-3xl leading-tight font-bold break-words">{game.title}</p>
  {#if detail}<p>{detail}</p>{/if}
  <div class="flex flex-wrap justify-center gap-3">
    <button
      type="button"
      class="btn"
      onclick={() => void openPlayForm({ game: toPlayedGame(game), players })}
    >
      Apuntar partida
    </button>
    {#if onagain}<button type="button" class="btn btn-quiet" onclick={onagain}>Otra partida</button>{/if}
    {#if playNow}
      <a class="btn [--face:var(--green)]" href={playNow}>Jugar ahora</a>
    {:else}
      <a class="btn btn-quiet" href={viewHash({ name: 'home', code: '' })}>¡A jugar!</a>
    {/if}
  </div>
</section>

<style>
  .match {
    display: grid;
    justify-items: center;
    gap: 1rem;
    width: 100%;
    max-width: 34rem;
    margin-inline: auto;
    padding: 1.5rem 1rem 2rem;
    overflow: hidden;
    border-radius: 2rem;
    background: var(--purple);
    color: #ffffff;
    text-align: center;
    contain: paint;
  }

  .title {
    font-size: clamp(2.75rem, 14vw, 4.5rem);
    line-height: 1;
    animation: pop 420ms cubic-bezier(0.2, 0.9, 0.3, 1.4) both;
  }

  .box {
    position: relative;
    width: min(40vw, 13rem);
    font-size: 1.25rem;
  }

  .lid {
    position: relative;
    animation: pop 420ms 90ms cubic-bezier(0.2, 0.9, 0.3, 1.4) both;
  }

  .piece {
    position: absolute;
    top: 40%;
    left: calc(50% - 0.5rem);
    width: 1rem;
    height: 1rem;
    border-radius: 0.25rem;
    opacity: 0;
    animation: jump 1100ms 260ms cubic-bezier(0.1, 0.7, 0.3, 1) both;
  }

  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.6);
    }
  }

  @keyframes jump {
    0% {
      opacity: 1;
      transform: none;
    }

    70% {
      opacity: 1;
    }

    100% {
      opacity: 0;
      transform: translate3d(var(--x), var(--y), 0) rotate(var(--turn));
    }
  }
</style>
