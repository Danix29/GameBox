<script lang="ts">
  import Icon from '../../lib/components/Icon.svelte';
  import { TIEBREAK_MAX, WHEEL_COLORS } from '../../lib/tiebreak.ts';
  import { effects } from '../../lib/effects.svelte.ts';
  import MatchScreen from './MatchScreen.svelte';
  import type { LocalGame } from './pass-and-play.svelte.ts';
  import SwipeDeck from './SwipeDeck.svelte';
  import Tiebreak from './Tiebreak.svelte';
  import { openView, viewHash } from './view.ts';

  const { game, missing }: { game: LocalGame; missing: number } = $props();

  const { state, player } = $derived(game);
  const canStop = $derived(state.phase === 'handoff' || state.phase === 'swiping');
  const color = $derived(WHEEL_COLORS[state.turn % WHEEL_COLORS.length]);

  function takePhone() {
    effects.play('handoff');
    game.play({ type: 'start_turn' });
  }
</script>

{#if missing > 0}
  <p class="hint mb-3" role="status">
    {missing === 1 ? 'Falta una biblioteca' : `Faltan ${missing} bibliotecas`} que este dispositivo todavía no ha descargado.
  </p>
{/if}
<div class="mx-auto grid max-w-3xl gap-4">
  {#if state.phase === 'handoff' && player}
    <section class="handoff" style:background={color?.face} style:color={color?.ink}>
      <Icon name="meeple" size={88} />
      <h2 class="text-4xl break-words">Pasa el móvil a {player.name}</h2>
      <p>
        Ronda {state.round + 1} de {game.rounds}. {game.remaining.length === 1
          ? 'Le toca votar 1 carta.'
          : `Le toca votar ${game.remaining.length} cartas.`} Que nadie más mire.
      </p>
      <button type="button" class="btn text-xl [--face:#120a24]" onclick={takePhone}>
        Soy {player.name}, empezar
      </button>
    </section>
  {:else if state.phase === 'swiping' && player}
    <div class="mx-auto grid w-full max-w-120 gap-4">
      <div class="flex items-center justify-between gap-3 font-semibold">
        <p>Vota {player.name}</p>
        <p class="hint">{game.remaining.length === 1 ? 'Última carta' : `Quedan ${game.remaining.length}`}</p>
      </div>
      <SwipeDeck
        cards={game.remaining}
        vetoesLeft={game.vetoesLeft}
        canUndo={state.lastVotedId !== null}
        onvote={(_, vote) => game.play({ type: 'vote', vote })}
        onundo={() => game.play({ type: 'undo' })}
      />
    </div>
  {:else if state.phase === 'finished' && game.winner}
    <MatchScreen
      game={game.winner}
      isMatch={game.isMatch}
      players={game.players}
      onagain={() => openView({ name: 'new', mode: 'local' })}
    />
  {:else}
    <Tiebreak
      ranked={game.rank(TIEBREAK_MAX)}
      computeRelaxed={() => game.computeRelaxed()}
      onrelax={(relaxed) => game.relax(relaxed)}
      onchoose={({ id }) => game.play({ type: 'choose', gameId: id })}
    />
    {#if game.rank(1).length === 0}
      <a class="btn justify-self-start" href={viewHash({ name: 'new', mode: 'local' })}>Preparar otra partida</a>
    {/if}
  {/if}
  {#if canStop}
    <button type="button" class="btn btn-quiet justify-self-center" onclick={() => game.play({ type: 'stop' })}>
      Terminar ya de votar
    </button>
  {/if}
</div>

<style>
  .handoff {
    display: grid;
    justify-items: center;
    gap: 1.25rem;
    padding: 2.5rem 1.25rem;
    border-radius: var(--radius);
    text-align: center;
  }
</style>
