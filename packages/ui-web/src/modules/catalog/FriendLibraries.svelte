<script lang="ts">
  import type { LibraryItem } from '@gamebox/core';
  import { toUserMessage } from '../../lib/errors.ts';
  import { listProfileLibrary } from '../../lib/library-api.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { indexCatalog, type Catalog } from '../../lib/catalog-index.ts';
  import LibraryView from './LibraryView.svelte';
  import { loadPeople, type Person } from '../../lib/people.ts';

  let people = $state.raw<Person[] | null>(null);
  let personId = $state('');
  let shelf = $state.raw<{ items: LibraryItem[]; catalog: Catalog } | null>(null);
  let error = $state('');

  const person = $derived(people?.find(({ id }) => id === personId));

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
  {#key personId}
    <LibraryView
      items={shelf.items}
      catalog={shelf.catalog}
      canEdit={false}
      emptyMessage="{person.name} no comparte ningún juego contigo."
    />
  {/key}
{:else if people === null || personId}
  <p class="text-muted" role="status">Cargando…</p>
{/if}
