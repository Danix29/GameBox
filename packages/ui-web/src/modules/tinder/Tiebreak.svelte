<script lang="ts">
  import type { Game, RelaxedFilters, TiebreakAction } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import Cover from '../../lib/components/Cover.svelte';
  import Roulette from '../../lib/components/Roulette.svelte';
  import { TIEBREAK_MAX, TIEBREAK_MIN } from '../../lib/tiebreak.ts';
  import type { RankedCard } from './deck.ts';

  const TOP = 3;

  const {
    ranked,
    waitingFor = '',
    computeRelaxed,
    onrelax,
    onchoose,
  }: {
    /** Best first, without the vetoed ones. */
    ranked: readonly RankedCard[];
    /** Who decides, when it is not me. */
    waitingFor?: string;
    computeRelaxed: () => RelaxedFilters | null;
    onrelax: (relaxed: RelaxedFilters) => Promise<void> | void;
    onchoose: (game: Game) => Promise<void> | void;
  } = $props();

  let open = $state<TiebreakAction | null>(null);
  let relaxed = $state.raw<RelaxedFilters | null>(null);
  const action = new Action();

  const finalists = $derived(ranked.slice(0, TIEBREAK_MAX).map(({ game }) => game));
  const points = (value: number) => (value === 1 ? '1 punto' : `${value} puntos`);

  function show(choice: TiebreakAction) {
    // It ranks every library several times, so only when someone asks.
    if (choice === 'relax') relaxed = computeRelaxed();
    open = choice;
  }

  /** On a phone it opens below the fold. */
  function reveal(element: HTMLElement) {
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'nearest', behavior: isStill ? 'auto' : 'smooth' });
  }

  function choose(game: Game) {
    void action.run(async () => {
      await onchoose(game);
    });
  }

  function relax() {
    const chosen = relaxed;
    if (!chosen) return;
    void action.run(async () => {
      await onrelax(chosen);
    });
  }
</script>

<section class="grid gap-4" aria-labelledby="tiebreak-title">
  <div>
    <h2 id="tiebreak-title" class="text-3xl">Se acabaron las cartas</h2>
    <p class="text-muted">
      {waitingFor
        ? `Ningún juego ha llegado a la mayoría. ${waitingFor} elige cómo seguir.`
        : 'Ningún juego ha llegado a la mayoría. ¿Cómo seguimos?'}
    </p>
  </div>

  <div class="grid gap-3 sm:grid-cols-3">
    <button
      type="button"
      class="exit [--face:var(--purple)]"
      aria-pressed={open === 'top3'}
      disabled={ranked.length === 0}
      onclick={() => show('top3')}
    >
      <span>Ver el top 3</span>
      <small>Los más votados, con sus puntos</small>
    </button>
    <button
      type="button"
      class="exit [--face:var(--green)]"
      aria-pressed={open === 'relax'}
      disabled={waitingFor !== ''}
      onclick={() => show('relax')}
    >
      <span>Relajar filtros</span>
      <small>Más cartas con lo mínimo que haya que ceder</small>
    </button>
    <button
      type="button"
      class="exit [--face:var(--blue)]"
      aria-pressed={open === 'roulette'}
      disabled={waitingFor !== '' || finalists.length < TIEBREAK_MIN}
      onclick={() => show('roulette')}
    >
      <span>Ruleta</span>
      <small>Que decida la suerte entre los mejores</small>
    </button>
  </div>
  {#if ranked.length === 0}<p>No queda ningún juego que elegir: o no encajan con los filtros o están vetados.</p>{/if}
  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}

  {#if open === 'top3'}
    <ol class="way grid gap-3" aria-label="Los más votados" {@attach reveal}>
      {#each ranked.slice(0, TOP) as { game, points: score, yesCount, superlikeCount }, index (game.id)}
        <li class="panel flex items-center gap-4">
          <span class="font-display text-3xl font-bold" aria-hidden="true">{index + 1}</span>
          <div class="w-14 flex-none text-[0.5rem]"><Cover {game} /></div>
          <div class="min-w-0 flex-1">
            <h3 class="break-words">{game.title}</h3>
            <p class="hint">
              {points(score)}: {yesCount} de sí y {superlikeCount} de súper
            </p>
          </div>
          {#if !waitingFor}
            <button type="button" class="btn" disabled={action.busy} aria-label="Elegir {game.title}" onclick={() => choose(game)}>
              Elegir
            </button>
          {/if}
        </li>
      {/each}
    </ol>
  {:else if open === 'relax'}
    <div class="way panel grid justify-items-start gap-3" role="status" {@attach reveal}>
      {#if relaxed}
        <h3>
          {relaxed.added.length === 1 ? 'Entra 1 juego más' : `Entran ${relaxed.added.length} juegos más`} si cedéis en esto:
        </h3>
        <ul class="list-disc pl-5">
          {#each relaxed.steps as step (step)}<li>{step}</li>{/each}
        </ul>
        <p class="hint">El filtro parental no cambia.</p>
        <button type="button" class="btn" disabled={action.busy} onclick={relax}>
          Relajar y seguir votando
        </button>
      {:else}
        <p>
          Aflojar los filtros no añade ningún juego: no hay más que podáis jugar en estas bibliotecas.
        </p>
      {/if}
    </div>
  {:else if open === 'roulette'}
    <div class="way panel" {@attach reveal}><Roulette games={finalists} onaccept={choose} /></div>
  {/if}
</section>

<style>
  /* Clear of the navigation at the bottom of a phone. */
  .way {
    scroll-margin-block: 1rem 6rem;
  }

  .exit {
    display: grid;
    gap: 0.25rem;
    align-content: center;
    min-height: 5rem;
    padding: 0.875rem 1rem;
    border-radius: 1.125rem;
    background: var(--face);
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    box-shadow: 0 5px 0 color-mix(in srgb, var(--face), #000 35%);
    transition: transform 120ms ease-out;
  }

  .exit small {
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 400;
  }

  .exit:active:not(:disabled) {
    transform: translateY(4px);
  }

  .exit[aria-pressed='true'] {
    outline: 3px solid var(--ink);
    outline-offset: 2px;
  }

  .exit:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
