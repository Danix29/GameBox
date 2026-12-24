<script module lang="ts">
  /** Coming and going between sections is not a reason to work them all out again. */
  const REVIEW_MS = 10 * 60_000;
  let reviewedAt = 0;
</script>

<script lang="ts">
  import type { PlaySession } from '@gamebox/core';
  import { activity } from '../../lib/activity.svelte.ts';
  import Icon from '../../lib/components/Icon.svelte';
  import SyncStatus from '../../lib/components/SyncStatus.svelte';
  import Tabs from '../../lib/components/Tabs.svelte';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { evaluateAchievements } from '../../lib/plays-api.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import { openView, parseView, TABS, viewHash } from './view.ts';

  const { myId }: { myId: string } = $props();

  let hash = $state(location.hash);
  const view = $derived(parseView(hash));
  /** Kept while the form is open: a sync may give the match another id meanwhile. */
  let editing = $state.raw<PlaySession | null>(null);

  $effect(() => library.connect());
  $effect(() => plays.connect());
  $effect(() => activity.connect());
  $effect(() => {
    if (view.name !== 'edit') editing = null;
    else editing ??= plays.sessions?.find(({ id }) => id === view.id) ?? null;
  });

  // Some achievements depend on the library, which changes without any match being written down.
  async function reviewAchievements() {
    if (!navigator.onLine) return;
    try {
      const unlocked = await evaluateAchievements();
      if (unlocked.length === 0) return;
      librarySync.unlocked = [...librarySync.unlocked, ...unlocked];
      await librarySync.request();
    } catch (error) {
      console.warn('Achievements will be reviewed next time', error);
    }
  }
  if (Date.now() - reviewedAt > REVIEW_MS) {
    reviewedAt = Date.now();
    void reviewAchievements();
  }
</script>

<svelte:window onhashchange={() => (hash = location.hash)} />

{#snippet failed()}
  <p role="alert">No se ha podido abrir esta pantalla. Recarga la página.</p>
{/snippet}

{#if view.name === 'new'}
  {#await import('./PlayForm.svelte') then { default: PlayForm }}
    <PlayForm {myId} session={null} />
  {:catch}{@render failed()}{/await}
{:else if view.name === 'edit'}
  {#if editing}
    {#await import('./PlayForm.svelte') then { default: PlayForm }}
      {#key editing.id}<PlayForm {myId} session={editing} />{/key}
    {:catch}{@render failed()}{/await}
  {:else if plays.sessions === null}
    <p class="text-muted" role="status">Buscando la partida…</p>
  {:else}
    <h1>Partidas</h1>
    <div class="panel mt-6 grid max-w-xl justify-items-start gap-4">
      <p>Esta partida ya no está en este dispositivo.</p>
      <a class="btn" href={viewHash({ name: 'tab', tab: 'historial' })}>Ver el historial</a>
    </div>
  {/if}
{:else}
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h1>Partidas</h1>
    <a class="btn" href={viewHash({ name: 'new' })}><Icon name="plus" size={16} />Apuntar partida</a>
  </div>
  <Tabs
    label="Partidas"
    tabs={TABS}
    selected={view.tab}
    panelId="stats-panel"
    onselect={(tab) => openView({ name: 'tab', tab })}
  />
  <div class="grid gap-3 empty:hidden"><SyncStatus /></div>

  <!-- Each tab brings its own code. -->
  <div id="stats-panel" role="tabpanel" aria-labelledby="tab-{view.tab}">
    {#if library.failed}
      <p role="alert">
        Este navegador no deja guardar datos en el dispositivo. Sal del modo privado o libera espacio
        y recarga la página.
      </p>
    {:else if view.tab === 'resumen'}
      {#await import('./Overview.svelte') then { default: Overview }}
        <Overview {myId} />
      {:catch}{@render failed()}{/await}
    {:else if view.tab === 'historial'}
      {#await import('./History.svelte') then { default: History }}
        <History {myId} />
      {:catch}{@render failed()}{/await}
    {:else if view.tab === 'prestamos'}
      {#await import('./Loans.svelte') then { default: Loans }}
        <Loans />
      {:catch}{@render failed()}{/await}
    {:else}
      {#await import('./Achievements.svelte') then { default: Achievements }}
        <Achievements />
      {:catch}{@render failed()}{/await}
    {/if}
  </div>
{/if}
