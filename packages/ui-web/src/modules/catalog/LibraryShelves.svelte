<script lang="ts">
  import type { Group } from '@gamebox/core';
  import * as api from '../../lib/api.ts';
  import Icon from '../../lib/components/Icon.svelte';
  import { toUserMessage } from '../../lib/errors.ts';
  import { session } from '../../lib/session.svelte.ts';
  import FriendLibraries from './FriendLibraries.svelte';
  import type { Owner } from './importer.ts';
  import { library } from '../../lib/library.svelte.ts';
  import LibraryView from './LibraryView.svelte';
  import SyncStatus from '../../lib/components/SyncStatus.svelte';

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

  /** Arrow keys move between tabs, as screen readers announce. */
  function onkeydown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = TABS.findIndex(({ id }) => id === tab);
    const next = TABS[(index + step + TABS.length) % TABS.length];
    if (!next) return;
    tab = next.id;
    document.getElementById(`tab-${next.id}`)?.focus();
  }
</script>

<div class="flex flex-wrap items-center justify-between gap-3">
  <h1>Biblioteca</h1>
  <button class="btn" onclick={() => (isAdding = true)}><Icon name="plus" size={16} />Añadir juegos</button>
</div>

<div role="tablist" aria-label="Bibliotecas" class="tabs">
  {#each TABS as { id, label } (id)}
    <button
      type="button"
      role="tab"
      id="tab-{id}"
      aria-selected={tab === id}
      aria-controls="shelf-panel"
      tabindex={tab === id ? 0 : -1}
      onclick={() => (tab = id)}
      {onkeydown}
    >
      {label}
    </button>
  {/each}
</div>

<div class="grid gap-3 empty:hidden"><SyncStatus /></div>

<div id="shelf-panel" role="tabpanel" aria-labelledby="tab-{tab}" class="mt-4">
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
  .tabs {
    display: flex;
    gap: 0.5rem;
    margin-block: 1.25rem 0.75rem;
    padding-bottom: 0.25rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  [role='tab'] {
    flex: none;
    min-height: var(--control);
    padding-inline: 1rem;
    border: 2px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    font-family: var(--font-display);
    font-weight: 600;
    cursor: pointer;
  }

  [role='tab'][aria-selected='true'] {
    border-color: var(--red);
    background: var(--red);
    color: #ffffff;
  }
</style>
