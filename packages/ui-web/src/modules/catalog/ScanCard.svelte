<script lang="ts">
  import { normalizeTitle, type ExternalGame } from '@gamebox/core';
  import { PLATFORM_IDS } from '@gamebox/core/constants';
  import type { ScanConfidence, ShelfScanResolvedItem } from '@gamebox/core/shelf-scan';
  import { Action } from '../../lib/action.svelte.ts';
  import Cover from '../../lib/components/Cover.svelte';
  import { hideKeyboard } from '../../lib/keyboard.ts';
  import { library } from '../../lib/library.svelte.ts';
  import type { ShelfScan } from './shelf-scan.svelte.ts';

  const { item, scan, isWaiting }: { item: ShelfScanResolvedItem; scan: ShelfScan; isWaiting: boolean } = $props();

  const CONFIDENCE: Record<ScanConfidence, string> = { high: 'Alta', medium: 'Media', low: 'Baja' };
  const SHOWN = 3;

  let isChanging = $state(false);
  // svelte-ignore state_referenced_locally
  let text = $state(item.detection.title);
  let found = $state.raw<ExternalGame[] | null>(null);
  const searching = new Action();

  const isBoard = $derived(item.detection.kind === 'board');
  const cover = $derived({ title: item.title, cover_url: item.game?.cover_url ?? null });
  const choices = $derived((found ?? item.alternatives).slice(0, SHOWN));

  function choose(game: ExternalGame) {
    scan.choose(item.key, game);
    isChanging = false;
  }
  function useName() {
    const title = text.trim();
    if (!title) return;
    scan.rename(item.key, title);
    isChanging = false;
  }
  function search(event: SubmitEvent) {
    event.preventDefault();
    hideKeyboard();
    void searching.run(async () => {
      found = await scan.search(item.detection.kind, text.trim());
    });
  }
</script>

<div class={['card', { 'is-out': !item.isSelected }]}>
  <label class="head">
    <input type="checkbox" class="size-6" checked={item.isSelected} onchange={() => scan.toggle(item.key)} />
    <span class="w-16"><Cover game={cover} /></span>
    <span class="min-w-0">
      <span class="block leading-tight font-semibold break-words">{item.title}</span>
      {#if normalizeTitle(item.title) !== normalizeTitle(item.detection.title)}
        <span class="hint block break-words">En la foto: {item.detection.title}</span>
      {/if}
      {#if isWaiting}<span class="hint block">Buscando portada…</span>{/if}
      <span class="mt-1.5 flex flex-wrap gap-1.5">
        <span class={['tag', { 'is-sure': item.detection.confidence === 'high' }]}>
          <span class="sr-only">Confianza</span>
          {CONFIDENCE[item.detection.confidence]}
        </span>
        {#if item.alreadyOwned}
          <span class="tag">{item.isSelected ? 'Otra copia' : 'Ya lo tienes (omitido)'}</span>
        {/if}
      </span>
    </span>
  </label>

  <div class="flex flex-wrap items-end gap-2">
    {#if !isBoard}
      <label class="field min-w-40 flex-1">
        <span class="sr-only">Plataforma de {item.title}</span>
        <select
          class="input"
          value={item.platformId}
          onchange={(event) => {
            const chosen = PLATFORM_IDS.find((id) => id === event.currentTarget.value);
            if (chosen) scan.setPlatform(item.key, chosen);
          }}
        >
          {#each library.platforms.filter(({ family }) => family !== 'physical') as { id, name } (id)}
            <option value={id}>{name}</option>
          {/each}
        </select>
      </label>
    {/if}
    <button
      type="button"
      class="btn btn-quiet"
      aria-expanded={isChanging}
      aria-label="No es este, cambiar {item.title}"
      onclick={() => (isChanging = !isChanging)}
    >
      No es este / Cambiar
    </button>
  </div>

  {#if isChanging}
    <div class="grid gap-3 border-t border-line pt-3">
      {#if choices.length > 0}
        <ul class="grid gap-2">
          {#each choices as game (game.external_ids.bgg_id ?? game.external_ids.igdb_id)}
            <li>
              <button type="button" class="choice" onclick={() => choose(game)}>
                <span class="w-12"><Cover {game} /></span>
                <span class="min-w-0 font-semibold break-words">{game.title}</span>
              </button>
            </li>
          {/each}
        </ul>
      {:else if found}
        <p>No hay resultados con ese nombre.</p>
      {/if}
      <form class="grid gap-2" onsubmit={search}>
        <label class="field">
          Otro nombre
          <input class="input" type="search" bind:value={text} minlength="2" maxlength="80" autocomplete="off" required />
        </label>
        <div class="flex flex-wrap gap-2">
          <button class="btn" disabled={searching.busy}>
            {searching.busy ? 'Buscando…' : `Buscar en ${isBoard ? 'BoardGameGeek' : 'IGDB'}`}
          </button>
          <button type="button" class="btn btn-quiet" onclick={useName}>Guardar solo con este nombre</button>
        </div>
      </form>
      {#if searching.error}<p class="text-danger" role="alert">{searching.error}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .card {
    display: grid;
    gap: 0.75rem;
    padding: 0.875rem;
    border-radius: var(--radius);
    background: var(--surface);
  }

  .head {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1fr);
    align-items: center;
    gap: 0.875rem;
    cursor: pointer;
  }

  /* The words stay as they are, to be read as well as the rest. */
  .is-out .head > :nth-child(2) {
    opacity: 0.5;
  }

  .is-sure {
    border-color: transparent;
    background: var(--soft);
    color: var(--on-soft);
  }

  .choice {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    padding: 0.375rem;
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    background: var(--ground);
    text-align: left;
    cursor: pointer;
    transition: transform 160ms var(--ease-out);
  }

  .choice:active {
    transform: scale(0.985);
  }
</style>
