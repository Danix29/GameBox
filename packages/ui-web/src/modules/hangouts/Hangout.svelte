<script lang="ts">
  import type { Group } from '@gamebox/core';
  import type { PersonRef } from '@gamebox/core/hangouts/expenses';
  import type { Component } from 'svelte';
  import * as z from 'zod/mini';
  import { loadGroups } from '../../lib/people.ts';
  import ToolHeader from '../../lib/components/ToolHeader.svelte';
  import { DEVICE_SCOPE } from '../../lib/db.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { readTool, writeTool } from '../../lib/tool-store.ts';
  import { HANGOUTS } from '../../lib/toolbox.ts';
  import type { HangoutTool } from '../../lib/toolbox-view.ts';
  import { loadCrowd } from './crowd.ts';
  import { HangoutStore } from './store.svelte.ts';

  const { tool }: { tool: HangoutTool } = $props();

  type Screen = Component<{ store: HangoutStore; crowd: readonly PersonRef[] }>;
  const SCREENS: Readonly<Record<HangoutTool, () => Promise<{ default: Screen }>>> = {
    gastos: () => import('./Expenses.svelte'),
    torneos: () => import('./Tournaments.svelte'),
    votaciones: () => import('./Polls.svelte'),
    listas: () => import('./BringLists.svelte'),
    sorteos: () => import('./Raffle.svelte'),
  };
  const KEY = 'hangout-scope';

  let groups = $state.raw<readonly Group[]>([]);
  let scope = $state(DEVICE_SCOPE);
  let store = $state.raw<HangoutStore | null>(null);
  let crowd = $state.raw<readonly PersonRef[] | null>(null);
  const isLoading = $derived(session.status === 'loading');

  async function loadScope(isSignedIn: boolean) {
    const saved = await readTool(KEY, z.string());
    if (!isSignedIn) return DEVICE_SCOPE;
    groups = await loadGroups();
    return groups.some(({ id }) => id === saved) && saved ? saved : DEVICE_SCOPE;
  }
  $effect(() => {
    if (isLoading) return;
    loadScope(session.myId !== null).then(
      (next) => (scope = next),
      (error: unknown) => console.warn('Groups not available', error),
    );
  });

  $effect(() => {
    if (isLoading) return;
    const me: PersonRef = { profile_id: session.myId, name: session.myName?.slice(0, 40) ?? 'Yo' };
    const current = new HangoutStore(scope, me);
    let isOpen = true;
    [store, crowd] = [current, null];
    loadCrowd(scope, me).then(
      (people) => {
        if (isOpen) crowd = people;
      },
      (error: unknown) => {
        console.warn('People not available', error);
        if (isOpen) crowd = [me];
      },
    );
    const close = current.open();
    return () => {
      isOpen = false;
      close();
    };
  });

  function choose(next: string) {
    scope = next;
    void writeTool(KEY, next);
  }
</script>

<ToolHeader title={HANGOUTS[tool].label} area="quedadas" />

{#if groups.length > 0}
  <label class="field mb-4 max-w-md">
    Quién lo ve
    <select class="input" value={scope} onchange={(event) => choose(event.currentTarget.value)}>
      <option value={DEVICE_SCOPE}>Solo este dispositivo</option>
      {#each groups as { id, name } (id)}<option value={id}>{name}</option>{/each}
    </select>
  </label>
{:else if session.profile}
  <p class="hint mb-4">Se guarda en este dispositivo. Para compartirlo, <a class="font-semibold text-ink underline underline-offset-4" href="#/grupos">crea un grupo</a>.</p>
{:else if !isLoading}
  <p class="hint mb-4">Se guarda en este dispositivo. Con cuenta y un grupo, cada persona lo ve en su móvil.</p>
{/if}

{#if store?.error}<p class="mb-4 text-danger" role="alert">{store.error}</p>{/if}
{#if store?.isShared && store.pending > 0}<p class="hint mb-4" role="status">Guardado aquí. Se enviará al grupo cuando haya conexión.</p>{/if}

{#if store?.value && crowd}
  {#key store}
    {#await SCREENS[tool]() then { default: Screen }}
      <Screen {store} {crowd} />
    {:catch}
      <p role="alert">No se ha podido abrir. Comprueba la conexión y recarga la página.</p>
    {/await}
  {/key}
{:else}
  <p class="text-muted" role="status">Abriendo…</p>
{/if}
