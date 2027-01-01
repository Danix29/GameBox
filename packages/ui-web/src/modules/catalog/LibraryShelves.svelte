<script lang="ts">
  import type { Group } from '@gamebox/core';
  import * as z from 'zod/mini';
  import Icon from '../../lib/components/Icon.svelte';
  import LoadFailed from '../../lib/components/LoadFailed.svelte';
  import { wantedGame } from '../../lib/game-link.ts';
  import { toUserMessage } from '../../lib/errors.ts';
  import { session } from '../../lib/session.svelte.ts';
  import type { Owner } from '../../lib/importer.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { loadGroups } from '../../lib/people.ts';
  import { recall, remember } from '../../lib/remember.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import LibraryView from './LibraryView.svelte';
  import SyncStatus from '../../lib/components/SyncStatus.svelte';
  import Tabs from '../../lib/components/Tabs.svelte';

  const TABS = [
    { id: 'mine', label: 'Mi biblioteca' },
    { id: 'group', label: 'Estantería de grupo' },
    { id: 'friends', label: 'Bibliotecas de amigos' },
  ] as const;
  type Tab = (typeof TABS)[number]['id'];

  let tab = $state<Tab>(recall('library-tab', z.enum(['mine', 'group', 'friends']), 'mine'));
  let groups = $state.raw<readonly Group[] | null>(null);
  let groupsError = $state('');
  let groupId = $state(recall('library-group', z.string(), ''));
  let isAdding = $state(false);
  /** The game the address asks for, and then the copy of it that is opened. */
  let wantedGameId = $state(wantedGame(location.hash));
  let wantedItemId = $state('');

  const myId = $derived(session.profile?.id ?? '');
  const mine = $derived(library.items?.filter((item) => item.owner_user_id === myId) ?? []);
  const shelf = $derived(library.items?.filter((item) => item.owner_group_id === groupId) ?? []);
  const owner = $derived<Owner>(
    tab === 'group' && groupId
      ? { owner_user_id: null, owner_group_id: groupId }
      : { owner_user_id: myId, owner_group_id: null },
  );

  $effect(() => library.connect());

  function openTab(id: Tab) {
    tab = id;
    remember('library-tab', id);
  }

  async function showGroups() {
    groupsError = '';
    try {
      const list = await loadGroups();
      if (!list.some(({ id }) => id === groupId)) groupId = list[0]?.id ?? '';
      groups = list;
    } catch (error) {
      groupsError = toUserMessage(error);
    }
  }
  // My own shelf needs none of them.
  $effect(() => {
    if (tab === 'group' || isAdding) void showGroups();
  });

  $effect(() => {
    if (!wantedGameId || !library.items) return;
    const copies = library.items.filter((item) => item.game_id === wantedGameId && item.deleted_at === null);
    const copy = copies.find((item) => item.owner_user_id === myId) ?? copies[0];
    wantedGameId = '';
    // Reloading or closing the sheet must not open it again.
    history.replaceState(null, '', '#/biblioteca');
    if (!copy) {
      toasts.show('Ese juego no está en tu biblioteca ni en la de tus grupos.');
      return;
    }
    tab = copy.owner_group_id ? 'group' : 'mine';
    if (copy.owner_group_id) groupId = copy.owner_group_id;
    wantedItemId = copy.id;
  });
  const forgetWanted = () => (wantedItemId = '');
  const add = () => (isAdding = true);
</script>

<svelte:window onhashchange={() => (wantedGameId = wantedGame(location.hash))} ononline={() => groupsError && void showGroups()} />

<div class="page-head flex flex-wrap items-center justify-between gap-3">
  <h1>Biblioteca</h1>
  <div class="actions flex flex-wrap gap-2">
    <a class="btn btn-quiet" href="#/dispositivos" aria-label="Escanear dispositivo">
      <span class="sm:hidden" aria-hidden="true">Dispositivos</span>
      <span class="hidden sm:inline" aria-hidden="true">Escanear dispositivo</span>
    </a>
    <button class="btn" onclick={add}><Icon name="plus" size={16} />Añadir juegos</button>
  </div>
</div>

<Tabs label="Bibliotecas" tabs={TABS} selected={tab} panelId="shelf-panel" onselect={openTab} />

<div class="grid gap-3 empty:hidden"><SyncStatus /></div>

<div id="shelf-panel" role="tabpanel" aria-labelledby="tab-{tab}">
  {#if library.failed}
    <p role="alert">
      Este navegador no deja guardar datos en el dispositivo. Sal del modo privado o libera espacio y
      recarga la página.
    </p>
  {:else if tab === 'friends'}
    {#await import('./FriendLibraries.svelte') then { default: FriendLibraries }}
      <FriendLibraries />
    {:catch}
      <p role="alert">No se ha podido abrir. Comprueba la conexión y vuelve a intentarlo.</p>
    {/await}
  {:else if library.items === null}
    <p class="sr-only" role="status">Abriendo tu biblioteca…</p>
    <div class="ghosts" aria-hidden="true">{#each { length: 9 }, index (index)}<span></span>{/each}</div>
  {:else if tab === 'mine'}
    <LibraryView
      items={mine}
      catalog={library.catalog}
      canEdit
      emptyMessage="Todavía no hay juegos aquí. Puedes traerlos de Steam, de BoardGameGeek o de un archivo, hacer una foto a la estantería o escribirlos."
      onadd={add}
      wantedId={wantedItemId}
      onwanted={forgetWanted}
    />
  {:else if groupsError}
    <div class="grid justify-items-start gap-3" role="alert">
      <p class="text-danger">{groupsError}</p>
      <button class="btn btn-quiet" onclick={showGroups}>Volver a intentarlo</button>
    </div>
  {:else if groups === null}
    <p class="text-muted" role="status">Buscando tus grupos…</p>
  {:else if groups.length === 0}
    <div class="grid justify-items-start gap-3">
      <p>La estantería de grupo es para los juegos de casa, los que son de todos. Primero necesitas un grupo.</p>
      <a class="btn" href="#/grupos">Crear un grupo</a>
    </div>
  {:else}
    {#if groups.length > 1}
      <label class="field mb-4 max-w-sm">
        Grupo
        <select class="input" bind:value={groupId} onchange={() => remember('library-group', groupId)}>
          {#each groups as group (group.id)}<option value={group.id}>{group.name}</option>{/each}
        </select>
      </label>
    {/if}
    {#key groupId}
      <LibraryView
        items={shelf}
        catalog={library.catalog}
        canEdit
        emptyMessage="La estantería está vacía. Cualquier miembro del grupo puede añadir y cambiar juegos."
        onadd={add}
        wantedId={wantedItemId}
        onwanted={forgetWanted}
      />
    {/key}
  {/if}
</div>

{#if isAdding}
  {#await import('./AddGames.svelte') then { default: AddGames }}
    <AddGames {owner} groups={groups ?? []} onclose={() => (isAdding = false)} />
  {:catch}
    <LoadFailed onclose={() => (isAdding = false)} />
  {/await}
{/if}

<style>
  /* The place where the covers are about to appear, so that nothing jumps. */
  .ghosts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(9rem, 30%), 1fr));
    gap: 1.5rem 1rem;
    padding-top: 7rem;
  }

  .ghosts span {
    aspect-ratio: 2 / 3;
    border-radius: var(--radius);
    background: var(--surface);
  }

  /* Both fit in one row on a phone, also with larger letters, so the covers start higher. */
  .actions > :global(.btn) {
    padding-inline: 0.75rem;
    white-space: nowrap;
  }
</style>
