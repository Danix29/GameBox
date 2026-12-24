<script lang="ts">
  import type { LibraryItem } from '@gamebox/core';
  import { toUserMessage } from '../../lib/errors.ts';
  import { listProfileLibrary } from '../../lib/library-api.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { indexCatalog, type Catalog } from '../../lib/catalog-index.ts';
  import LibraryView from './LibraryView.svelte';
  import { loadPeople, type Person } from '../../lib/people.ts';
  import Switch from '../../lib/components/Switch.svelte';
  import { countLabel } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';

  let people = $state.raw<Person[] | null>(null);
  let personId = $state('');
  let shelf = $state.raw<{ items: LibraryItem[]; catalog: Catalog } | null>(null);
  let error = $state('');

  const person = $derived(people?.find(({ id }) => id === personId));

  /** To know what to ask for. */
  let onlyNew = $state(false);
  $effect(() => library.connect());
  const shared = $derived(shelf?.items.filter(({ game_id, deleted_at }) => deleted_at === null && library.shelved.has(game_id)).length ?? 0);
  const shown = $derived(onlyNew ? shelf?.items.filter(({ game_id }) => !library.shelved.has(game_id)) : shelf?.items);

  let attempt = $state(0);

  async function load() {
    error = '';
    try {
      const list = (await loadPeople(session.profile?.id ?? '')).filter(({ isGhost }) => !isGhost);
      if (!list.some(({ id }) => id === personId)) personId = list[0]?.id ?? '';
      people = list;
    } catch (reason) {
      error = toUserMessage(reason);
    }
  }
  void load();

  const retry = () => (people ? (attempt += 1) : void load());

  $effect(() => {
    const id = personId;
    // Asking again for the same person is a new attempt.
    void attempt;
    if (!id) return;
    shelf = null;
    error = '';
    let isCurrent = true;
    listProfileLibrary(id).then(
      ({ items, ...data }) => {
        if (isCurrent) shelf = { items, catalog: indexCatalog(data) };
      },
      (reason: unknown) => {
        if (isCurrent) error = toUserMessage(reason);
      },
    );
    return () => {
      isCurrent = false;
    };
  });
</script>

<svelte:window ononline={() => error && retry()} />

{#if people?.length === 0}
  <div class="grid justify-items-start gap-3">
    <p>Aquí verás los juegos de tus amigos y de la gente de tus grupos.</p>
    <a class="btn" href="#/grupos">Añadir amigos</a>
  </div>
{:else if people}
  <label class="field mb-4 max-w-sm">
    De quién
    <select class="input" bind:value={personId}>
      {#each people as { id, name } (id)}<option value={id}>{name}</option>{/each}
    </select>
  </label>
{/if}

{#if error}
  <div class="grid justify-items-start gap-3" role="alert">
    <p class="text-danger">{error}</p>
    <button class="btn btn-quiet" onclick={retry}>Volver a intentarlo</button>
  </div>
{:else if shelf && person}
  {#if shared > 0}
    <div class="mb-3 flex flex-wrap items-center justify-between gap-x-6">
      <p class="hint">{countLabel(shared, 'juego lo tenéis', 'juegos los tenéis')} los dos.</p>
      <Switch label="Solo los que no tengo" checked={onlyNew} onchange={(checked) => (onlyNew = checked)} />
    </div>
  {/if}
  {#key personId}
    <LibraryView
      items={shown ?? []}
      catalog={shelf.catalog}
      canEdit={false}
      emptyMessage={onlyNew ? `Tienes todos los juegos de ${person.name}.` : `${person.name} no comparte ningún juego contigo.`}
    />
  {/key}
{:else if people === null || personId}
  <p class="text-muted" role="status">Cargando…</p>
{/if}
