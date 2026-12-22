<script lang="ts">
  import { library } from '../../lib/library.svelte.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import AdvancedFilters from '../../lib/components/AdvancedFilters.svelte';
  import FilterPanel from './FilterPanel.svelte';
  import { GameNight } from './night.svelte.ts';
  import ParticipantPicker from './ParticipantPicker.svelte';
  import ResultCard from './ResultCard.svelte';
  import { seatNames, TIEBREAK_MAX, TIEBREAK_MIN } from '../../lib/tiebreak.ts';

  const PAGE = 12;

  const { myId }: { myId: string } = $props();
  // svelte-ignore state_referenced_locally
  const night = new GameNight(myId);

  let limit = $state(PAGE);
  let isDeciding = $state(false);
  let results: HTMLElement | undefined = $state();
  let areResultsVisible = $state(true);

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

  $effect(() => library.connect());
  $effect(() => plays.connect());
  const ready = night.restore().then(() => void night.load());

  $effect(() => {
    if (!results) return;
    const observer = new IntersectionObserver(([entry]) => {
      areResultsVisible = entry?.isIntersecting ?? true;
    });
    observer.observe(results);
    return () => observer.disconnect();
  });

  function showResults() {
    const isReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    results?.scrollIntoView({ behavior: isReduced ? 'auto' : 'smooth' });
    results?.focus({ preventScroll: true });
  }
</script>

<svelte:window ononline={() => void night.load()} />

<h1 class="mb-5">Recomendador</h1>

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
      <div class="grid content-start gap-4">
        <ParticipantPicker {night} />
        <FilterPanel {night} />
        {#if night.isAdvanced}<AdvancedFilters
            filters={night.setup.filters}
            onfilter={(patch) => night.filter(patch)}
          />{/if}
        <button
          type="button"
          class="btn btn-quiet justify-self-start"
          aria-expanded={night.isAdvanced}
          onclick={() => (night.isAdvanced = !night.isAdvanced)}
        >
          {night.isAdvanced ? 'Quitar las opciones avanzadas' : 'Más opciones'}
        </button>
      </div>

      <section
        bind:this={results}
        class="grid content-start gap-4 outline-none"
        aria-labelledby="results-title"
        tabindex="-1"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="results-title" aria-live="polite">{label} para hoy</h2>
          {#if finalists.length >= TIEBREAK_MIN}
            <button type="button" class="btn" onclick={() => (isDeciding = true)}>¿No os decidís?</button>
          {/if}
        </div>

        {#if library.items === null}
          <p class="text-muted" role="status">Abriendo tu biblioteca…</p>
        {:else if night.candidates.length === 0}
          <div class="panel grid justify-items-start gap-3">
            <p>No hay juegos en las bibliotecas que habéis elegido.</p>
            <a class="btn" href="#/biblioteca">Añadir juegos</a>
          </div>
        {:else if total === 0}
          <div class="panel grid justify-items-start gap-3">
            <p>
              Ninguno de los {night.candidates.length} juegos encaja. Prueba con más tiempo, otro número
              de jugadores o menos filtros.
            </p>
            <button type="button" class="btn btn-quiet" onclick={() => night.resetFilters()}>
              Quitar los filtros
            </button>
          </div>
        {:else}
          <ol class="grid gap-3">
            {#each night.results.slice(0, limit) as result (result.game.id)}
              <li><ResultCard {result} isDetailed={night.isAdvanced} /></li>
            {/each}
          </ol>
          {#if total > limit}
            <button type="button" class="btn btn-quiet justify-self-start" onclick={() => (limit += PAGE)}>
              Ver más ({total - limit})
            </button>
          {/if}
        {/if}
      </section>
    </div>

    {#if total > 0 && !areResultsVisible}
      <button type="button" class="btn jump" onclick={showResults}>Ver {label}</button>
    {/if}
  {/if}
{/await}

{#if isDeciding}
  {#await import('./Tiebreak.svelte') then { default: Tiebreak }}
    <Tiebreak games={finalists} {names} onclose={() => (isDeciding = false)} />
  {/await}
{/if}

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.5rem;
  }

  section {
    scroll-margin-top: 1rem;
  }

  /* On a phone the answers are below the questions: this keeps them one tap away. */
  .jump {
    position: fixed;
    right: 1rem;
    bottom: calc(6.75rem + env(safe-area-inset-bottom));
    z-index: 5;
  }

  @media (min-width: 1024px) {
    .layout {
      grid-template-columns: minmax(0, 23rem) minmax(0, 1fr);
    }

    .jump {
      display: none;
    }
  }
</style>
