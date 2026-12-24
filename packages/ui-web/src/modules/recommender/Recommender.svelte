<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { MOTIVATION_LABELS } from '@gamebox/core/constants';
  import { library } from '../../lib/library.svelte.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import LoadFailed from '../../lib/components/LoadFailed.svelte';
  import { formatMinutes } from '../../lib/labels.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { openPlayForm, toPlayedGame } from '../../lib/play-draft.ts';
  import type { Game } from '@gamebox/core';
  import AdvancedFilters from '../../lib/components/AdvancedFilters.svelte';
  import Modal from '../../lib/components/Modal.svelte';
  import FilterPanel from './FilterPanel.svelte';
  import { GameNight } from './night.svelte.ts';
  import ParticipantPicker from './ParticipantPicker.svelte';
  import BestResult from './BestResult.svelte';
  import ResultRow from './ResultRow.svelte';
  import { seatNames, TIEBREAK_MAX, TIEBREAK_MIN } from '../../lib/tiebreak.ts';
  import { share } from '../../lib/share.ts';

  const PAGE = 12;
  const OPTIONS_SHARED = 5;

  const { myId }: { myId: string } = $props();
  // svelte-ignore state_referenced_locally
  const night = new GameNight(myId);

  let limit = $state(PAGE);
  let isDeciding = $state(false);
  /** With room for it, the questions stay next to the answers. On a phone they wait in a sheet. */
  const isWide = new MediaQuery('min-width: 1024px');
  let isAsking = $state(false);

  /** Only games that suit everyone reach the tiebreak. */
  const finalists = $derived(
    night.results
      .filter(({ isOutOfRange }) => !isOutOfRange)
      .slice(0, TIEBREAK_MAX)
      .map(({ game }) => game),
  );
  const names = $derived(seatNames(night.participants.map(({ name }) => name), night.players));
  const total = $derived(night.results.length);
  const label = $derived(total === 1 ? '1 juego' : `${total} juegos`);
  const [best, others] = $derived([night.results[0], night.results.slice(1, limit)]);
  const people = $derived(
    night.participants.map(({ id, name }) => ({
      id,
      name,
      isGuest: night.setup.guests.some((guest) => guest.id === id),
    })),
  );
  const summary = $derived.by(() => {
    const { motivations, maxDurationMin } = night.filters;
    return [
      night.players === 1 ? '1 jugador' : `${night.players} jugadores`,
      maxDurationMin === null ? 'sin prisa' : `hasta ${formatMinutes(maxDurationMin)}`,
      ...motivations.map((motivation) => MOTIVATION_LABELS[motivation].toLowerCase()),
    ].join(', ');
  });

  /** Deciding is the beginning: what comes next is one tap away. */
  function accept(game: Game) {
    isDeciding = false;
    toasts.show(`Hoy toca ${game.title}.`, {
      label: 'Apuntar partida',
      run: () => void openPlayForm({ game: toPlayedGame(game), players: people }),
    });
  }

  /** To settle it in the chat before meeting. */
  const shareOptions = () =>
    void share({
      title: 'Opciones para hoy',
      text: ['¿A qué jugamos?', ...finalists.slice(0, OPTIONS_SHARED).map(({ title }, index) => `${index + 1}. ${title}`)].join('\n'),
    });

  function skip({ id, title }: Game) {
    night.skip(id);
    toasts.show(`${title} no saldrá hoy.`, { label: 'Deshacer', run: () => night.unskip(id) });
  }

  $effect(() => library.connect());
  $effect(() => plays.connect());
  const ready = night.restore().then(() => void night.load());
</script>

<svelte:window ononline={() => void night.load()} />

{#snippet questions()}
  <ParticipantPicker {night} />
  <FilterPanel {night} />
  {#if night.isAdvanced}
    <AdvancedFilters filters={night.setup.filters} onfilter={(patch) => night.filter(patch)} />
  {/if}
  <button
    type="button"
    class="btn btn-quiet justify-self-start"
    aria-expanded={night.isAdvanced}
    onclick={() => (night.isAdvanced = !night.isAdvanced)}
  >
    {night.isAdvanced ? 'Quitar las opciones avanzadas' : 'Más opciones'}
  </button>
{/snippet}

<h1 class="sr-only">Recomendador</h1>

{#await ready}
  <p class="text-muted" role="status">Preparando la mesa…</p>
{:then}
  {#if library.failed}
    <p role="alert">
      Este navegador no deja guardar datos en el dispositivo. Sal del modo privado o libera espacio y
      recarga la página.
    </p>
  {:else}
    {#if night.error}
      <div class="panel mb-4 grid justify-items-start gap-3" role="alert">
        <p>{night.error}</p>
        <button type="button" class="btn btn-quiet" onclick={() => void night.load()}>
          Volver a intentarlo
        </button>
      </div>
    {/if}
    <div class="layout">
      <section class="answers" aria-label="A qué jugar">
        <p class="sr-only" role="status">{label} para hoy</p>
        {#if !isWide.current}
          <button type="button" class="asked" aria-haspopup="dialog" onclick={() => (isAsking = true)}>
            <span class="truncate">Para {summary}</span>
            <span class="flex-none font-semibold text-accent-text">Cambiar</span>
          </button>
        {/if}

        {#if library.items === null}
          <p class="text-muted" role="status">Abriendo tu biblioteca…</p>
        {:else if night.candidates.length === 0}
          <div class="grid justify-items-start gap-3">
            <h2>No hay juegos en las bibliotecas que habéis elegido</h2>
            <a class="btn" href="#/biblioteca">Añadir juegos</a>
          </div>
        {:else if !best}
          <div class="grid justify-items-start gap-3">
            <h2>Ninguno de los {night.candidates.length} juegos encaja</h2>
            <p>Prueba con más tiempo, otro número de jugadores o menos filtros.</p>
            <button type="button" class="btn" onclick={() => night.resetFilters()}>Quitar los filtros</button>
          </div>
        {:else}
          <BestResult
            result={best}
            players={night.players}
            {people}
            isDetailed={night.isAdvanced}
            canDecide={finalists.length >= TIEBREAK_MIN}
            ondecide={() => (isDeciding = true)}
            onskip={() => skip(best.game)}
            onpeople={isWide.current ? undefined : () => (isAsking = true)}
          />
          {#if others.length > 0}
            <div>
              <div class="mb-2 flex flex-wrap items-center justify-between gap-3">
                <h2>También encajan</h2>
                {#if finalists.length > 1}<button type="button" class="btn btn-quiet" onclick={shareOptions}>Compartir las opciones</button>{/if}
              </div>
              <ol class="rows">
                {#each others as result (result.game.id)}
                  <li><ResultRow {result} {people} isDetailed={night.isAdvanced} onskip={() => skip(result.game)} /></li>
                {/each}
              </ol>
            </div>
          {/if}
          {#if total > limit}
            <button type="button" class="btn btn-quiet justify-self-start" onclick={() => (limit += PAGE)}>
              Ver más ({total - limit})
            </button>
          {/if}
        {/if}
        {#if night.skippedCount > 0}
          <button type="button" class="btn btn-quiet justify-self-start" onclick={() => night.unskipAll()}>
            Recuperar los descartados ({night.skippedCount})
          </button>
        {/if}
      </section>

      {#if isWide.current}<div class="grid content-start gap-4">{@render questions()}</div>{/if}
    </div>
  {/if}
{/await}

{#if isAsking && !isWide.current}
  <Modal title="¿Quiénes y qué?" onclose={() => (isAsking = false)}>
    <div class="grid gap-4">{@render questions()}</div>
    <div class="done"><button type="button" class="btn w-full" onclick={() => (isAsking = false)}>Ver {label}</button></div>
  </Modal>
{/if}

{#if isDeciding}
  {#await import('./Tiebreak.svelte') then { default: Tiebreak }}
    <Tiebreak games={finalists} {names} onaccept={accept} onclose={() => (isDeciding = false)} />
  {:catch}
    <LoadFailed onclose={() => (isDeciding = false)} />
  {/await}
{/if}

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2.5rem;
  }

  .answers {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 1.75rem;
  }

  .asked {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 2.75rem;
    margin-block: -0.5rem -1.25rem;
    text-align: left;
    cursor: pointer;
  }

  .rows {
    border-block: 1px solid var(--ink);
  }

  .rows li + li {
    border-top: 1px solid var(--line);
  }

  /* Always at hand, however long the questions are. */
  .done {
    position: sticky;
    bottom: calc(-1.25rem - env(safe-area-inset-bottom));
    margin: 1rem -1.25rem calc(-1.25rem - env(safe-area-inset-bottom));
    padding: 0.75rem 1.25rem calc(0.75rem + env(safe-area-inset-bottom));
    border-top: 1px solid var(--line);
    background: var(--ground);
  }

  @media (min-width: 1024px) {
    .layout {
      grid-template-columns: minmax(0, 1fr) minmax(0, 21rem);
    }
  }
</style>
