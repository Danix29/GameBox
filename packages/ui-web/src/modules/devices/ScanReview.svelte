<script lang="ts">
  import {
    compareKeys,
    computeLibraryScanDiff,
    type DetectedLocalGame,
    type PlatformId,
    type ScanDiffResult,
  } from '@gamebox/core';
  import { SvelteSet } from 'svelte/reactivity';
  import Fold from '../../lib/components/Fold.svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import SyncStatus from '../../lib/components/SyncStatus.svelte';
  import type { Destination } from '../../lib/importer.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { saveScan, scanKey, toScannedItems } from './scan.ts';

  const { games, scannedPlatforms }: { games: DetectedLocalGame[]; scannedPlatforms: PlatformId[] } = $props();

  const ownerId = $derived(session.profile?.id ?? '');
  const diff = $derived<ScanDiffResult | null>(
    library.items &&
      computeLibraryScanDiff(games, toScannedItems(library.items, library.catalog.games), { ownerId, scannedPlatforms }),
  );
  const byTitle = (a: DetectedLocalGame, b: DetectedLocalGame) => compareKeys(a.normalizedTitle, b.normalizedTitle);
  const newGames = $derived(diff?.toAdd.toSorted(byTitle) ?? []);

  /** Games whose box is not as it started: marked when it is surely a game, empty when it may not be. */
  const flipped = new SvelteSet<string>();
  const isChosen = (game: DetectedLocalGame) => (game.confidence === 'high') !== flipped.has(scanKey(game));
  function choose(game: DetectedLocalGame, isOn: boolean) {
    if (isOn === (game.confidence === 'high')) flipped.delete(scanKey(game));
    else flipped.add(scanKey(game));
  }

  const chosen = $derived(newGames.filter(isChosen));
  const toMark = $derived(diff?.toMarkInstalled.filter(({ detected }) => isChosen(detected)) ?? []);
  const changes = $derived(chosen.length + toMark.length);

  const action = new Action();
  let progress = $state('');
  let notice = $state('');

  const save = () =>
    action.run(async () => {
      const destination: Destination = {
        owner: { owner_user_id: ownerId, owner_group_id: null },
        visibility: session.profile?.privacy_default ?? 'friends',
      };
      notice = '';
      progress = 'Guardando…';
      try {
        const saved = await saveScan(
          { toAdd: chosen, toMarkInstalled: toMark },
          destination,
          (message) => (progress = message),
        );
        void librarySync.request('library');
        notice = saved === 1 ? 'Hemos guardado 1 juego.' : `Hemos guardado ${saved} juegos.`;
      } finally {
        progress = '';
      }
    });
</script>

{#snippet row(game: DetectedLocalGame)}
  <li class="row">
    <label class="flex cursor-pointer items-center gap-3 py-2">
      <input
        type="checkbox"
        class="size-5 flex-none"
        checked={isChosen(game)}
        onchange={(event) => choose(game, event.currentTarget.checked)}
      />
      <span class="min-w-0">
        <span class="block font-semibold break-words">{game.title}</span>
        <span class="hint">{library.platformName(game.platformId)}</span>
      </span>
    </label>
  </li>
{/snippet}

<div class="grid gap-5" aria-live="polite">
  {#if library.failed}
    <p role="alert">No se puede leer tu biblioteca en este dispositivo. Libera espacio y abre GameBox otra vez.</p>
  {:else if !diff}
    <p class="text-muted">Comparando con tu biblioteca…</p>
  {:else if games.length === 0}
    <p>No hemos encontrado juegos.</p>
  {:else}
    {#if newGames.length > 0}
      <section aria-labelledby="new-title">
        <h3 id="new-title">No están en tu biblioteca: {newGames.length}</h3>
        <div class="my-2 flex flex-wrap gap-2">
          <button type="button" class="btn btn-quiet" onclick={() => newGames.forEach((game) => choose(game, true))}>
            Marcar todos
          </button>
          <button type="button" class="btn btn-quiet" onclick={() => newGames.forEach((game) => choose(game, false))}>
            Desmarcar todos
          </button>
        </div>
        <ul class="rows">
          {#each newGames as game (scanKey(game))}{@render row(game)}{/each}
        </ul>
      </section>
    {/if}
    {#if diff.toMarkInstalled.length > 0}
      <section aria-labelledby="installed-title">
        <h3 id="installed-title">Ya los tienes y pasarán a instalados: {diff.toMarkInstalled.length}</h3>
        <ul class="rows mt-2">
          {#each diff.toMarkInstalled as { detected, item } (item.id)}{@render row(detected)}{/each}
        </ul>
      </section>
    {/if}
    {#if newGames.length + diff.toMarkInstalled.length > 0}
      <button type="button" class="btn justify-self-start" disabled={action.busy || changes === 0} onclick={save}>
        {changes === 1 ? 'Guardar 1 juego' : `Guardar ${changes} juegos`}
      </button>
    {/if}
  {/if}

  {#if progress}<p>{progress}</p>{:else if notice}<p class="font-semibold">{notice}</p>{/if}
  {#if diff && diff.unchanged.length > 0}
    <p class="hint">
      {diff.unchanged.length === 1 ? '1 juego ya estaba al día.' : `${diff.unchanged.length} juegos ya estaban al día.`}
    </p>
  {/if}
  {#if diff && diff.possiblyUninstalled.length > 0}
    <Fold label="Constan como instalados y no los vemos: {diff.possiblyUninstalled.length}" summaryClass="cursor-pointer font-semibold">
      <p class="hint mt-2">Siguen en tu biblioteca. Si los has desinstalado, cambia su estado allí.</p>
      <ul class="mt-2 list-disc pl-5">
        {#each diff.possiblyUninstalled as { id, title } (id)}<li>{title}</li>{/each}
      </ul>
    </Fold>
  {/if}
  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  <SyncStatus />
</div>

<style>
  .rows {
    max-height: 28rem;
    overflow-y: auto;
    border-block: 1px solid var(--line);
  }

  /* Rows out of sight cost nothing, even with thousands of games. */
  .row {
    content-visibility: auto;
    contain-intrinsic-size: auto 4rem;
  }

  .row + .row {
    border-top: 1px solid var(--line);
  }
</style>
