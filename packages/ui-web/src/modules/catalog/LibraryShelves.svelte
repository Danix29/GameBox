<script lang="ts">
  import type { Group } from '@gamebox/core';
  import * as api from '../../lib/api.ts';
  import Icon from '../../lib/components/Icon.svelte';
  import { toUserMessage } from '../../lib/errors.ts';
  import { session } from '../../lib/session.svelte.ts';
  import FriendLibraries from './FriendLibraries.svelte';
  import type { Owner } from '../../lib/importer.ts';
  import { library } from '../../lib/library.svelte.ts';
  import LibraryView from './LibraryView.svelte';
  import SyncStatus from '../../lib/components/SyncStatus.svelte';
  import Tabs from '../../lib/components/Tabs.svelte';

  const TABS = [
    { id: 'mine', label: 'Mi biblioteca' },
    { id: 'group', label: 'Estantería de grupo' },
    { id: 'friends', label: 'Bibliotecas de amigos' },
  ] as const;
  type Tab = (typeof TABS)[number]['id'];

  let tab = $state<Tab>('mine');
  let groups = $state.raw<Group[] | null>(null);
  let groupsError = $state('');
  let groupId = $state('');
  let isAdding = $state(false);

  const myId = $derived(session.profile?.id ?? '');
  const mine = $derived(library.items?.filter((item) => item.owner_user_id === myId) ?? []);
  const shelf = $derived(library.items?.filter((item) => item.owner_group_id === groupId) ?? []);
  const owner = $derived<Owner>(
    tab === 'group' && groupId
      ? { owner_user_id: null, owner_group_id: groupId }
      : { owner_user_id: myId, owner_group_id: null },
  );

  $effect(() => library.connect());

  api.listGroups().then(
    (list) => {
      groups = list;
      groupId = list[0]?.id ?? '';
    },
    (error: unknown) => {
      groupsError = toUserMessage(error);
    },
  );
</script>

<div class="flex flex-wrap items-center justify-between gap-3">
  <h1>Biblioteca</h1>
  <div class="actions flex flex-wrap gap-2">
    <a class="btn btn-quiet" href="#/dispositivos" aria-label="Escanear dispositivo">
      <span class="sm:hidden" aria-hidden="true">Dispositivos</span>
      <span class="hidden sm:inline" aria-hidden="true">Escanear dispositivo</span>
    </a>
    <button class="btn" onclick={() => (isAdding = true)}><Icon name="plus" size={16} />Añadir juegos</button>
  </div>
</div>

<Tabs label="Bibliotecas" tabs={TABS} selected={tab} panelId="shelf-panel" onselect={(id) => (tab = id)} />

<div class="grid gap-3 empty:hidden"><SyncStatus /></div>

<div id="shelf-panel" role="tabpanel" aria-labelledby="tab-{tab}">
  {#if library.failed}
    <p role="alert">
      Este navegador no deja guardar datos en el dispositivo. Sal del modo privado o libera espacio y
      recarga la página.
    </p>
  {:else if tab === 'friends'}
    <FriendLibraries />
  {:else if library.items === null}
    <p class="text-muted" role="status">Abriendo tu biblioteca…</p>
  {:else if tab === 'mine'}
    <LibraryView
      items={mine}
      catalog={library.catalog}
      canEdit
      emptyMessage="Todavía no hay juegos aquí. Pulsa «Añadir juegos» para traerlos de Steam, de un archivo o escribirlos tú."
    />
  {:else if groupsError}
    <p class="text-danger" role="alert">{groupsError}</p>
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
        <select class="input" bind:value={groupId}>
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
      />
    {/key}
  {/if}
</div>

{#if isAdding}
  {#await import('./AddGames.svelte') then { default: AddGames }}
    <AddGames {owner} groups={groups ?? []} onclose={() => (isAdding = false)} />
  {/await}
{/if}

<style>
  /* Both fit in one row on a phone, also with larger letters, so the covers start higher. */
  .actions > :global(.btn) {
    padding-inline: 0.75rem;
    white-space: nowrap;
  }
</style>
