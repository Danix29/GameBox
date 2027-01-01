<script module lang="ts">
  import type { LibraryFilters } from '@gamebox/core';

  /** Enough to fill a screen. The rest arrives as one goes down. */
  const PAGE = 24;
  /** What was on the screen, so that going back finds the same place. */
  let last: { limit: number; filters: LibraryFilters } | null = null;
</script>

<script lang="ts">
  import {
    EMPTY_LIBRARY_FILTERS,
    filterLibrary,
    indexLibrary,
    isPlayableNow,
    LIBRARY_SORTS,
    type LibraryEntry,
    type LibraryItem,
    type LibrarySort,
  } from '@gamebox/core';
  import * as z from 'zod/mini';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import type { Catalog } from '../../lib/catalog-index.ts';
  import Fold from '../../lib/components/Fold.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import LoadFailed from '../../lib/components/LoadFailed.svelte';
  import Switch from '../../lib/components/Switch.svelte';
  import GameCard from './GameCard.svelte';
  import GameRow from './GameRow.svelte';
  import { FEATURES } from './looks/features.ts';
  import { countLabel, formatMinutes, KINDS, MOTIVATION_LABELS, options, playersLabel, STATUSES, SUBSCRIPTIONS } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { downloadLibrary } from '../../lib/library-export.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import { recall, remember } from '../../lib/remember.ts';
  import { pickIndex } from '../../lib/tiebreak.ts';
  import { whenNear } from '../../lib/near.ts';
  import { isComingBack } from '../../lib/scroll.ts';
  import { share } from '../../lib/share.ts';
  import { runtime } from '../../lib/native/runtime.ts';

  /** With fewer games, a big one would leave holes. */
  const BIG_FROM = 4;
  const TABLE_SIZES = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12];
  const DURATIONS = [15, 30, 45, 60, 90, 120, 180];
  const RATINGS = [5, 4, 3, 2];
  const WEIGHTS = [
    [1.5, 'Muy fácil'],
    [2.5, 'Fácil'],
    [3.5, 'Media'],
  ] as const;
  const AGES = [4, 6, 8, 10, 12, 14];
  const SHARED_MAX = 60;
  const SORTS: Record<LibrarySort, string> = {
    title: 'Por nombre',
    added: 'Los últimos añadidos',
    played: 'Los últimos jugados',
    forgotten: 'Más tiempo sin jugar',
    shortest: 'Los más cortos',
    easiest: 'Los más fáciles',
    rating: 'Los mejor puntuados',
    crowd: 'Para más gente',
  };

  const {
    items,
    catalog,
    canEdit,
    emptyMessage,
    wantedId = '',
    onwanted,
    onadd,
  }: {
    items: readonly LibraryItem[];
    catalog: Catalog;
    canEdit: boolean;
    emptyMessage: string;
    /** A copy to open at once, because the address asked for its game. */
    wantedId?: string;
    onwanted?: () => void;
    onadd?: () => void;
  } = $props();

  const before = isComingBack() ? last : null;
  let filters = $state.raw<LibraryFilters>(before?.filters ?? EMPTY_LIBRARY_FILTERS);
  let sort = $state(recall('library-sort', z.enum(LIBRARY_SORTS), 'title'));
  let look = $state(recall('library-look', z.enum(['covers', 'list']), 'covers'));
  let limit = $state(before?.limit ?? PAGE);
  $effect(() => void (last = { limit, filters }));
  /** Attached again with each page, in case the next one does not fill the screen either. */
  const grow = (shown: number) => whenNear(() => (limit = shown + 2 * PAGE));
  let openItemId = $state('');
  let surpriseId = '';
  let searchBox = $state<HTMLInputElement>();
  /** On a phone they would push the shelf off the screen. */
  let showFilters = $state(preferences.uiMode === 'advanced' && matchMedia('(min-width: 768px)').matches);

  $effect(() => plays.connect());
  $effect(() => {
    if (!wantedId) return;
    openItemId = wantedId;
    onwanted?.();
  });

  // Apart from the filters: typing does not read, join and sort the whole library again.
  const index = $derived.by(() => {
    const names = new Map(library.platforms.map(({ id, name }) => [id, name]));
    return indexLibrary(items, catalog.games, {
      hideMature: preferences.parentalFilter,
      platformName: (id) => names.get(id) ?? id,
    });
  });
  /** Otherwise a new match would sort the shelf again for nothing. */
  const needsMatches = $derived(sort === 'played' || sort === 'forgotten' || filters.onlyUnplayed);
  const entries = $derived(
    filterLibrary(index, filters, { sort, ...(needsMatches && { lastPlayed: plays.lastPlayed }) }),
  );
  const expansions = $derived(entries.reduce((total, entry) => total + entry.expansions.length, 0));
  const playable = $derived(entries.filter(({ item }) => isPlayableNow(item)));
  /** Only the platforms that this library uses, in catalog order. */
  const platforms = $derived.by(() => {
    const used = new Set(items.map((item) => item.platform_id));
    return library.platforms.filter((platform) => used.has(platform.id));
  });
  const active = $derived.by(() => {
    const { kind, platformId, status, subscription, players, maxDuration, minRating, maxWeight, youngest, motivation } = filters;
    const all: [string | null | false, Partial<LibraryFilters>][] = [
      [kind && KINDS[kind], { kind: null }],
      [platformId && library.platformName(platformId), { platformId: null }],
      [status && STATUSES[status], { status: null }],
      [subscription && SUBSCRIPTIONS[subscription], { subscription: null }],
      [players !== null && countLabel(players, 'jugador', 'jugadores'), { players: null }],
      [maxDuration !== null && `Hasta ${formatMinutes(maxDuration)}`, { maxDuration: null }],
      [minRating !== null && ratingLabel(minRating), { minRating: null }],
      [maxWeight !== null && weightLabel(maxWeight), { maxWeight: null }],
      [youngest !== null && `Desde ${youngest} años`, { youngest: null }],
      [motivation && MOTIVATION_LABELS[motivation], { motivation: null }],
      [filters.onlyKnownRules && RULES, { onlyKnownRules: false }],
      [filters.onlyUnplayed && 'Sin estrenar', { onlyUnplayed: false }],
    ];
    return all.flatMap(([label, off]) => (label ? [{ label, off }] : []));
  });
  const openItem = $derived(items.find((item) => item.id === openItemId && item.deleted_at === null));

  const RULES = $derived(canEdit ? 'Me sé las reglas' : 'Se sabe las reglas');
  const weightLabel = (weight: number) => `Dificultad ${WEIGHTS.find(([max]) => max === weight)?.[1].toLowerCase() ?? ''}`;
  const ratingLabel = (rating: number) => (rating === 5 ? 'Nota 5' : `Nota ${rating} o más`);

  function filter(patch: Partial<LibraryFilters>) {
    filters = { ...filters, ...patch };
    limit = PAGE;
  }

  const clearFilters = () => filter(EMPTY_LIBRARY_FILTERS);

  /** One that can be on the table tonight, and never the same twice in a row. */
  function surprise() {
    const others = playable.filter(({ item }) => item.id !== surpriseId);
    surpriseId = others[pickIndex(others.length)]?.item.id ?? '';
    openItemId = surpriseId;
  }

  const place = $derived(entries.findIndex(({ item }) => item.id === openItemId));
  const step = (by: number) => {
    const next = place < 0 ? undefined : entries[place + by];
    return next && { title: next.game.title, open: () => (openItemId = next.item.id) };
  };

  /** For a chat: names and how many can play. Without what is only wanted or already sold. */
  function shareList(list: readonly LibraryEntry[]) {
    const lines = list.slice(0, SHARED_MAX).map(({ game, specs }) => {
      const seats = playersLabel(specs.min_players, specs.max_players);
      return `- ${game.title}${seats ? ` (${seats})` : ''}`;
    });
    const more = list.length - lines.length;
    void share({ title: 'Juegos', text: [...lines, ...(more > 0 ? [`Y ${more} más.`] : [])].join('\n') });
  }

  /** The key that searches in most websites. */
  function onkeydown(event: KeyboardEvent) {
    const isTyping = event.target instanceof Element && event.target.closest('input, textarea, select, dialog');
    if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey || isTyping) return;
    event.preventDefault();
    searchBox?.focus();
  }
</script>

<svelte:window {onkeydown} />

{#snippet select<T extends string | number>(
  label: string,
  value: T | null,
  choices: readonly (readonly [T, string])[],
  anyLabel: string,
  onchange: (value: T | null) => void,
)}
  <label class="field">
    {label}
    <select
      class="input"
      value={value === null ? '' : String(value)}
      onchange={(event) => {
        const chosen = event.currentTarget.value;
        onchange(choices.find(([key]) => String(key) === chosen)?.[0] ?? null);
      }}
    >
      <option value="">{anyLabel}</option>
      {#each choices as [key, text] (key)}<option value={String(key)}>{text}</option>{/each}
    </select>
  </label>
{/snippet}

{#if items.some((item) => item.deleted_at === null)}
  {const feature = $derived(FEATURES[preferences.skin])}
  {#if feature && filters.text === ''}
    {#await feature() then { default: Feature }}
      <Feature entries={playable} {filters} onfilter={filter} onopen={({ item }) => (openItemId = item.id)} />
    {:catch}<!-- The library is complete without it. -->{/await}
  {/if}
  <search class="grid gap-1">
    <label>
      <span class="sr-only">Buscar</span>
      <input
        bind:this={searchBox}
        class="input"
        type="search"
        placeholder="Nombre, plataforma o notas"
        aria-keyshortcuts="/"
        enterkeyhint="search"
        value={filters.text}
        oninput={(event) => filter({ text: event.currentTarget.value })}
        autocomplete="off"
        spellcheck="false"
      />
    </label>
    <Fold bind:open={showFilters} summaryClass="w-fit cursor-pointer py-2 font-semibold">
      {#snippet summary()}
        Filtros
        {#if active.length > 0}
          <span class="count data" aria-hidden="true">{active.length}</span>
          <span class="sr-only">{countLabel(active.length, 'activo', 'activos')}</span>
        {/if}
      {/snippet}
      <div class="grid grid-cols-2 gap-3 pt-1 lg:grid-cols-4">
        {@render select(
          'Cuántos sois',
          filters.players,
          TABLE_SIZES.map((size) => [size, countLabel(size, 'jugador', 'jugadores')] as const),
          'Da igual',
          (players) => filter({ players }),
        )}
        {@render select(
          'Cuánto dura',
          filters.maxDuration,
          DURATIONS.map((minutes) => [minutes, `Hasta ${formatMinutes(minutes)}`] as const),
          'Da igual',
          (maxDuration) => filter({ maxDuration }),
        )}
        {@render select('Tipo', filters.kind, options(KINDS), 'Todos', (kind) => filter({ kind }))}
        {@render select('Estado', filters.status, options(STATUSES), 'Todos', (status) => filter({ status }))}
        {@render select(
          'Plataforma',
          filters.platformId,
          platforms.map((platform) => [platform.id, platform.name] as const),
          'Todas',
          (platformId) => filter({ platformId }),
        )}
        {@render select(
          'Suscripción',
          filters.subscription,
          options(SUBSCRIPTIONS),
          'Todas',
          (subscription) => filter({ subscription }),
        )}
        {@render select('Dificultad', filters.maxWeight, WEIGHTS, 'Da igual', (maxWeight) => filter({ maxWeight }))}
        {@render select(
          'Edad del más pequeño',
          filters.youngest,
          AGES.map((age) => [age, `${age} años`] as const),
          'Da igual',
          (youngest) => filter({ youngest }),
        )}
        {@render select('Qué ofrece', filters.motivation, options(MOTIVATION_LABELS), 'De todo', (motivation) => filter({ motivation }))}
        {#if canEdit}
          {@render select(
            'Tu nota',
            filters.minRating,
            RATINGS.map((rating) => [rating, ratingLabel(rating)] as const),
            'Cualquiera',
            (minRating) => filter({ minRating }),
          )}
        {/if}
      </div>
      <div class="flex flex-wrap gap-x-8 pt-2">
        <Switch label={RULES} checked={filters.onlyKnownRules} onchange={(onlyKnownRules) => filter({ onlyKnownRules })} />
        {#if canEdit}
          <Switch
            label="Sin estrenar"
            checked={filters.onlyUnplayed}
            onchange={(onlyUnplayed) => filter({ onlyUnplayed })}
          />
        {/if}
      </div>
    </Fold>
  </search>

  {#if active.length > 0}
    <ul class="mb-2 flex flex-wrap gap-2" aria-label="Filtros puestos">
      {#each active as { label, off } (label)}
        <li>
          <button type="button" class="off" onclick={() => filter(off)}>
            <span class="sr-only">Quitar</span>{label}<Icon name="close" size={11} />
          </button>
        </li>
      {/each}
      <li><button type="button" class="off border-transparent underline underline-offset-4" onclick={clearFilters}>Quitar todos</button></li>
    </ul>
  {/if}

  <div class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <!-- On a phone it has a line of its own, so that the order fits whole in the next one. -->
    <div class="flex grow items-center justify-between gap-4 md:grow-0">
      <p class="hint" role="status">
        {countLabel(entries.length, 'juego', 'juegos')}{expansions > 0 ? ` y ${countLabel(expansions, 'expansión', 'expansiones')}` : ''}
      </p>
      <button
        type="button"
        class="btn btn-quiet px-3"
        aria-label={look === 'covers' ? 'Ver como lista' : 'Ver las portadas'}
        onclick={() => remember('library-look', (look = look === 'covers' ? 'list' : 'covers'))}
      >
        <Icon name={look === 'covers' ? 'list' : 'grid'} size={18} />
      </button>
    </div>
    <div class="flex min-w-0 gap-2">
      {#if canEdit && playable.length > 1}
        <button type="button" class="btn btn-quiet px-3" onclick={surprise}>
          <Icon name="die" size={18} />Sorpréndeme
        </button>
      {/if}
      <label class="min-w-0">
        <span class="sr-only">Orden</span>
        <select class="input font-semibold" bind:value={sort} onchange={() => remember('library-sort', sort)}>
          {#each options(SORTS) as [key, text] (key)}<option value={key}>{text}</option>{/each}
        </select>
      </label>
    </div>
  </div>
  {#if preferences.parentalFilter}
    <p class="hint mb-3">
      El filtro parental oculta los juegos para mayores de 16. Los que no tienen edad indicada se muestran.
    </p>
  {/if}

  {#if entries.length === 0}
    <div class="grid justify-items-start gap-3">
      <p>Ningún juego encaja con esta búsqueda.</p>
      <button class="btn btn-quiet" onclick={clearFilters}>Ver todos los juegos</button>
    </div>
  {:else}
    {#if look === 'list'}
      <ul class="rows game-rows">
        {#each entries.slice(0, limit) as entry (entry.item.id)}
          <li><GameRow {entry} onopen={() => (openItemId = entry.item.id)} /></li>
        {/each}
      </ul>
    {:else if preferences.skin === 'shelf'}
      {#await import('./looks/Bookcase.svelte') then { default: Bookcase }}
        <Bookcase entries={entries.slice(0, limit)} {sort} onopen={({ item }) => (openItemId = item.id)} />
      {:catch}
        <p role="alert">No se ha podido abrir la estantería. Comprueba la conexión o míralos como lista.</p>
      {/await}
    {:else}
      <ul class={['grid-games game-grid', { 'is-wide': entries.length >= BIG_FROM }]}>
        {#each entries.slice(0, limit) as entry (entry.item.id)}
          <li><GameCard {entry} onopen={() => (openItemId = entry.item.id)} /></li>
        {/each}
      </ul>
    {/if}
    <div class="mt-8 flex flex-wrap gap-3">
      {#if entries.length > limit}
        <button class="btn btn-quiet" {@attach grow(limit)} onclick={() => (limit += 2 * PAGE)}>Ver más ({entries.length - limit})</button>
      {/if}
      <!-- The Android app cannot save files. -->
      {#if canEdit && runtime !== 'android'}
        <button class="btn btn-quiet" onclick={() => downloadLibrary(entries, (id) => library.platformName(id))}>
          Descargar esta lista
        </button>
      {/if}
      {#if playable.length > 0}
        <button class="btn btn-quiet" onclick={() => shareList(playable)}>Compartir esta lista</button>
      {/if}
    </div>
  {/if}
{:else}
  <div class="grid max-w-xl justify-items-start gap-4">
    <p class="text-muted">{emptyMessage}</p>
    {#if onadd}<button class="btn" onclick={onadd}><Icon name="plus" size={16} />Añadir el primero</button>{/if}
  </div>
{/if}

{#if openItem}
  {#await import('./GameDetail.svelte') then { default: GameDetail }}
    {#key openItem.id}
      <GameDetail
        item={openItem}
        {items}
        {catalog}
        {canEdit}
        previous={step(-1)}
        next={step(1)}
        onopen={(id) => (openItemId = id)}
        onclose={() => (openItemId = '')}
      />
    {/key}
  {:catch}
    <LoadFailed onclose={() => (openItemId = '')} />
  {/await}
{/if}

<style>
  .count {
    display: inline-block;
    min-width: 1.5rem;
    padding-inline: 0.375rem;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--on-accent);
    text-align: center;
  }

  .off {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.5rem;
    padding-inline: 0.75rem;
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
  }

  .grid-games {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1.5rem 1rem;
    font-size: 0.875rem;
  }

  .rows {
    border-block: 1px solid var(--ink);
  }

  .rows li + li {
    border-top: 1px solid var(--line);
  }

  /* The first one opens the shelf, like the cover of a magazine. */
  .is-wide li:first-child {
    grid-column: span 2;
    grid-row: span 2;
    font-size: 1.625rem;
    letter-spacing: -0.025em;
  }

  @media (min-width: 900px) {
    .rows {
      /* Not columns: they would move every game each time more are shown. */
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 2rem;
    }
  }

  @media (min-width: 640px) {
    .grid-games {
      grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
      gap: 2rem 1.25rem;
    }
  }
</style>
