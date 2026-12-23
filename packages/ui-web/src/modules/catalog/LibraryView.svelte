<script lang="ts">
  import { buildLibraryEntries, type LibraryFilters, type LibraryItem } from '@gamebox/core';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import type { Catalog } from '../../lib/catalog-index.ts';
  import GameCard from './GameCard.svelte';
  import { KINDS, options, STATUSES, SUBSCRIPTIONS } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';

  const PAGE = 60;
  /** With fewer games, a big one would leave holes. */
  const BIG_FROM = 4;

  const {
    items,
    catalog,
    canEdit,
    emptyMessage,
  }: {
    items: readonly LibraryItem[];
    catalog: Catalog;
    canEdit: boolean;
    emptyMessage: string;
  } = $props();

  let filters = $state<Omit<LibraryFilters, 'hideMature'>>({
    text: '',
    kind: null,
    platformId: null,
    status: null,
    subscription: null,
  });
  let limit = $state(PAGE);
  let openItemId = $state('');
  /** On a phone they would push the shelf off the screen. */
  let showFilters = $state(preferences.uiMode === 'advanced' && matchMedia('(min-width: 768px)').matches);

  const entries = $derived(
    buildLibraryEntries(items, catalog.games, { ...filters, hideMature: preferences.parentalFilter }),
  );
  /** Only the platforms that this library uses, in catalog order. */
  const platforms = $derived.by(() => {
    const used = new Set(items.map((item) => item.platform_id));
    return library.platforms.filter((platform) => used.has(platform.id));
  });
  const activeFilters = $derived(
    [filters.kind, filters.platformId, filters.status, filters.subscription].filter(Boolean).length,
  );
  const openItem = $derived(items.find((item) => item.id === openItemId && item.deleted_at === null));

  function clearFilters() {
    filters = { text: '', kind: null, platformId: null, status: null, subscription: null };
  }
</script>

{#snippet select<T extends string>(
  label: string,
  value: T | null,
  choices: readonly (readonly [T, string])[],
  onchange: (value: T | null) => void,
)}
  <label class="field">
    {label}
    <select
      class="input"
      value={value ?? ''}
      onchange={(event) => {
        const chosen = event.currentTarget.value;
        onchange(choices.find(([key]) => key === chosen)?.[0] ?? null);
        limit = PAGE;
      }}
    >
      <option value="">Todos</option>
      {#each choices as [key, text] (key)}<option value={key}>{text}</option>{/each}
    </select>
  </label>
{/snippet}

{#if items.some((item) => item.deleted_at === null)}
  <search class="grid gap-1">
    <label>
      <span class="sr-only">Buscar</span>
      <input
        class="input"
        type="search"
        placeholder="Buscar en la biblioteca"
        bind:value={filters.text}
        oninput={() => (limit = PAGE)}
        autocomplete="off"
        spellcheck="false"
      />
    </label>
    <details bind:open={showFilters}>
      <summary class="w-fit cursor-pointer py-2 font-semibold">
        Filtros
        {#if activeFilters > 0}
          <span class="count data" aria-hidden="true">{activeFilters}</span>
          <span class="sr-only">{activeFilters === 1 ? '1 activo' : `${activeFilters} activos`}</span>
        {/if}
      </summary>
      <div class="grid grid-cols-2 gap-3 pt-1 lg:grid-cols-4">
        {@render select('Tipo', filters.kind, options(KINDS), (kind) => (filters.kind = kind))}
        {@render select(
          'Plataforma',
          filters.platformId,
          platforms.map((platform) => [platform.id, platform.name] as const),
          (platformId) => (filters.platformId = platformId),
        )}
        {@render select('Estado', filters.status, options(STATUSES), (status) => (filters.status = status))}
        {@render select(
          'Suscripción',
          filters.subscription,
          options(SUBSCRIPTIONS),
          (subscription) => (filters.subscription = subscription),
        )}
      </div>
    </details>
  </search>

  <p class="hint mt-1 mb-3" role="status">
    {entries.length === 1 ? '1 juego' : `${entries.length} juegos`}
    {#if preferences.parentalFilter}
      <span class="block">
        El filtro parental oculta los juegos para mayores de 16. Los que no tienen edad indicada se
        muestran.
      </span>
    {/if}
  </p>

  {#if entries.length === 0}
    <div class="grid justify-items-start gap-3">
      <p>Ningún juego encaja con esta búsqueda.</p>
      <button class="btn btn-quiet" onclick={clearFilters}>Quitar filtros</button>
    </div>
  {:else}
    <ul class={['grid-games', { 'is-wide': entries.length >= BIG_FROM }]}>
      {#each entries.slice(0, limit) as entry (entry.item.id)}
        <li><GameCard {entry} onopen={() => (openItemId = entry.item.id)} /></li>
      {/each}
    </ul>
    {#if entries.length > limit}
      <button class="btn btn-quiet mt-6" onclick={() => (limit += PAGE)}>
        Ver más ({entries.length - limit})
      </button>
    {/if}
  {/if}
{:else}
  <p class="text-muted">{emptyMessage}</p>
{/if}

{#if openItem}
  {#await import('./GameDetail.svelte') then { default: GameDetail }}
    {#key openItem.id}
      <GameDetail
        item={openItem}
        {items}
        {catalog}
        {canEdit}
        onopen={(id) => (openItemId = id)}
        onclose={() => (openItemId = '')}
      />
    {/key}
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

  .grid-games {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1.5rem 1rem;
    font-size: 0.875rem;
  }

  /* The first one opens the shelf, like the cover of a magazine. */
  .is-wide li:first-child {
    grid-column: span 2;
    grid-row: span 2;
    font-size: 1.625rem;
    letter-spacing: -0.025em;
  }

  @media (min-width: 640px) {
    .grid-games {
      grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
      gap: 2rem 1.25rem;
    }
  }
</style>
