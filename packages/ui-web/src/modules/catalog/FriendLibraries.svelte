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

  loadPeople(session.profile?.id ?? '').then(
    (list) => {
      people = list.filter(({ isGhost }) => !isGhost);
      personId = people[0]?.id ?? '';
    },
    (reason: unknown) => {
      error = toUserMessage(reason);
    },
  );

  $effect(() => {
    const id = personId;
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
  <p class="text-danger" role="alert">{error}</p>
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
