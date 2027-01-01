<script lang="ts">
  import type { BuiltinSlug } from '@gamebox/core/constants';
  import { performerOf, skipsLeft, turnPoints, winningTeams, type CardOutcome, type CardRound } from '@gamebox/core/party/card-round';
  import type { PackCard } from '@gamebox/core/party/types';
  import { Action } from '../../lib/action.svelte.ts';
  import type { Board } from '../../lib/board.svelte.ts';
  import { effects } from '../../lib/effects.svelte.ts';
  import type { LiveTable } from '../../lib/live/table.svelte.ts';
  import HoldToSee from './HoldToSee.svelte';
  import type { CardAction } from './logic.ts';
  import Outcome from './Outcome.svelte';
  import { TEAM_COLORS } from './team-colors.ts';
  import Timer from './Timer.svelte';

  const OUTCOMES: Readonly<Record<CardOutcome, string>> = { hit: 'Acertada', skip: 'Pasada', foul: 'Falta' };
  const VERBS: Partial<Record<BuiltinSlug, string>> = { tabu: 'explica', pictionary: 'dibuja', mimica: 'actúa' };

  const {
    game,
    board,
    me,
    table,
    draw,
    onagain,
  }: {
    game: BuiltinSlug;
    board: Board<CardRound, CardAction>;
    me: string | null;
    table: LiveTable | null;
    /** Only whoever performs asks for it. */
    draw: () => Promise<PackCard>;
    onagain?: (() => void) | undefined;
  } = $props();

  const round = $derived(board.state);
  const performer = $derived(performerOf(round));
  const isMine = $derived(me === null || performer.player.id === me);
  const color = $derived(TEAM_COLORS[performer.teamIndex % TEAM_COLORS.length] ?? TEAM_COLORS[0]);
  const skips = $derived(skipsLeft(round));
  const drawingId = $derived(round.turn * 1000 + round.results.length);

  /** The turn whose time has run out. */
  let overTurn = $state(-1);
  let card = $state.raw<PackCard | null>(null);
  const drawing = new Action();

  const next = () =>
    drawing.run(async () => {
      card = null;
      card = await draw();
    });
  $effect(() => {
    if (round.phase !== 'playing') card = null;
    else if (isMine && card === null && !drawing.busy && !drawing.error) void next();
  });

  function mark(outcome: CardOutcome) {
    if (!card) return;
    board.play({ type: 'mark', text: card.text, outcome });
    effects.play(outcome === 'hit' ? 'yes' : 'no');
    void next();
  }
</script>

{#snippet word(current: PackCard)}
  <strong class="text-4xl leading-tight break-words">{current.text}</strong>
  {#if current.list}
    <span class="grid gap-1 text-lg" aria-label="Palabras prohibidas">
      {#each current.list as forbidden (forbidden)}<span class="forbidden">{forbidden}</span>{/each}
    </span>
  {:else if current.hint}
    <span>{current.hint}</span>
  {/if}
{/snippet}

<ul class="mb-4 flex flex-wrap gap-2" aria-label="Puntos">
  {#each round.teams as team, index (index)}
    {const face = $derived(TEAM_COLORS[index % TEAM_COLORS.length] ?? TEAM_COLORS[0])}
    <li class={['team', { 'is-on': index === performer.teamIndex && round.phase !== 'over' }]} style:--team={face.face} style:--on-team={face.ink}>
      <span class="min-w-0 truncate font-semibold">{team.name}</span>
      <strong class="text-2xl leading-none tabular-nums">{team.score}</strong>
    </li>
  {/each}
</ul>

{#if round.phase === 'ready'}
  <section class="mx-auto grid max-w-md gap-4 text-center">
    <div class="p-6" style:background={color.face} style:color={color.ink}>
      <p class="font-semibold">Turno de {performer.team.name}</p>
      <h2 class="text-4xl break-words">{performer.player.name} {VERBS[game]}</h2>
      <p class="mt-2">Ronda {Math.floor(round.turn / round.teams.length) + 1} de {round.rounds}</p>
    </div>
    {#if isMine}
      <button type="button" class="btn min-h-16 text-xl" onclick={() => board.play({ type: 'start' })}>Empezar</button>
    {:else}
      <p class="text-muted" role="status">Empieza cuando {performer.player.name} pulse en su móvil.</p>
    {/if}
  </section>
{:else if round.phase === 'playing'}
  <section class="mx-auto grid max-w-xl gap-4">
    <Timer timer={round.timer} onover={() => (overTurn = round.turn)} />
    {#if isMine}
      {#if card}
        {#if game === 'pictionary' && me === null}
          <!-- One phone: the rest of the team looks at this same screen. -->
          {#key card}<HoldToSee label="Ver la palabra" isLow>{@render word(card)}</HoldToSee>{/key}
        {:else}
          <div class={['word', { 'is-low': game === 'pictionary' }]} aria-live="polite">{@render word(card)}</div>
        {/if}
      {:else if drawing.error}
        <div class="panel grid justify-items-start gap-3" role="alert">
          <p>{drawing.error}</p>
          <button type="button" class="btn" onclick={() => void next()}>Volver a pedir carta</button>
        </div>
      {:else}
        <div class="word" role="status">Sacando una carta…</div>
      {/if}
    {:else}
      <h2 class="text-center break-words">{performer.player.name} {VERBS[game]}</h2>
    {/if}
    {#if game === 'pictionary'}
      {#await import('./DrawPad.svelte') then { default: DrawPad }}
        {#key drawingId}
          <DrawPad performerId={performer.player.id} turn={drawingId} canDraw={isMine} {table} />
        {/key}
      {/await}
    {/if}
    {#if isMine}
      <div class={['grid gap-2', game === 'tabu' ? 'grid-cols-3' : 'grid-cols-2']}>
        {#if game === 'tabu'}
          <button type="button" class="btn btn-danger min-h-16 px-2" disabled={!card} onclick={() => mark('foul')}>Falta</button>
        {/if}
        <button type="button" class="btn btn-quiet min-h-16 px-2" disabled={!card || skips === 0} onclick={() => mark('skip')}>
          Pasar{skips === null ? '' : ` (${skips})`}
        </button>
        <button type="button" class="btn min-h-16 px-2 [--face:var(--green)] [--label:#ffffff]" disabled={!card} onclick={() => mark('hit')}>¡Acertada!</button>
      </div>
      <button type="button" class="btn btn-quiet justify-self-center" onclick={() => board.play({ type: 'stop' })}>Terminar el turno</button>
    {:else}
      <p class="text-center text-muted">{round.results.filter(({ outcome }) => outcome === 'hit').length} acertadas en este turno</p>
      {#if overTurn === round.turn}
        <button type="button" class="btn justify-self-center" onclick={() => board.play({ type: 'stop' })}>Se acabó el tiempo: terminar el turno</button>
      {/if}
    {/if}
  </section>
{:else if round.phase === 'summary'}
  <section class="mx-auto grid max-w-xl gap-4">
    <h2 class="text-center text-3xl" aria-live="polite">
      {performer.team.name}: {turnPoints(round) > 0 ? '+' : ''}{turnPoints(round)}
    </h2>
    {#if round.results.length > 0}
      <p class="hint text-center">Toca una palabra para corregirla.</p>
      <ul class="grid gap-2">
        {#each round.results as { text, outcome }, index (index)}
          <li>
            <button type="button" class="result" data-outcome={outcome} onclick={() => board.play({ type: 'correct', index })}>
              <span class="min-w-0 flex-1 text-left break-words">{text}</span>
              <strong>{OUTCOMES[outcome]}</strong>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-center">Ninguna palabra en este turno.</p>
    {/if}
    <button type="button" class="btn min-h-14 text-lg" onclick={() => board.play({ type: 'next' })}>Sumar y seguir</button>
  </section>
{:else}
  {const winners = $derived(winningTeams(round))}
  <Outcome title={winners.length > 1 ? '¡Empate!' : `Gana ${winners[0]?.name}`} againLabel="Otra partida" {onagain}>
    <p class="text-lg">{winners.map(({ name, score }) => `${name}: ${score}`).join(', ')}</p>
  </Outcome>
{/if}

<style>
  .team {
    display: flex;
    flex: 1 1 8rem;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.5rem 0.875rem;
    border-radius: var(--radius);
    box-shadow: inset 0.375rem 0 0 var(--team);
    background: var(--surface);
  }

  /* The other team stays readable: only its edge keeps the color. */
  .team.is-on {
    background: var(--team);
    color: var(--on-team);
  }

  .word {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 0.75rem;
    min-height: 9rem;
    padding: 1rem;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    text-align: center;
  }

  .word.is-low {
    gap: 0.25rem;
    min-height: 6.5rem;
    padding: 0.5rem;
  }

  .forbidden {
    text-decoration: line-through;
    text-decoration-thickness: 2px;
  }

  .result {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: var(--control);
    padding: 0.5rem 1rem;
    border: 1px solid var(--line);
    border-left: 10px solid var(--muted);
    border-radius: var(--radius);
    background: var(--surface);
    cursor: pointer;
  }

  .result[data-outcome='hit'] {
    border-left-color: var(--green);
  }

  .result[data-outcome='foul'] {
    border-left-color: var(--red);
  }
</style>
