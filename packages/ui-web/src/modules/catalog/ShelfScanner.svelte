<script lang="ts">
  import { VISIBILITIES, type LibraryStatus, type Visibility } from '@gamebox/core/constants';
  import { createShelfIndex } from '@gamebox/core/shelf-scan';
  import { onDestroy, untrack } from 'svelte';
  import { Action } from '../../lib/action.svelte.ts';
  import BggCredit from '../../lib/components/BggCredit.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import { importShelf, type Destination } from '../../lib/importer.ts';
  import { options, STATUSES, VISIBILITY_LABELS } from '../../lib/labels.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { library } from '../../lib/library.svelte.ts';
  import ScanCard from './ScanCard.svelte';
  import { ShelfScan, toShelfEntries } from './shelf-scan.svelte.ts';

  const { destination }: { destination: Destination } = $props();

  const scan = new ShelfScan();
  const action = new Action();
  let status = $state<LibraryStatus>('owned_physical');
  // svelte-ignore state_referenced_locally
  let visibility = $state<Visibility>(destination.visibility);
  let progress = $state('');
  let notice = $state('');

  const shelf = $derived.by(() => {
    const { owner_user_id, owner_group_id } = destination.owner;
    const items = library.items?.filter(
      (item) => item.owner_user_id === owner_user_id && item.owner_group_id === owner_group_id,
    );
    return createShelfIndex(
      (items ?? []).flatMap((item) => {
        const game = library.catalog.games.get(item.game_id);
        return game ? [{ item, game }] : [];
      }),
    );
  });
  const selected = $derived(scan.items.filter((item) => item.isSelected).length);
  const hasBoards = $derived(scan.items.some(({ detection }) => detection.kind === 'board'));
  const isBusy = $derived(scan.isReading || scan.waitingFor.length > 0);
  const doing = $derived.by(() => {
    if (progress) return progress;
    if (scan.isReading) {
      return scan.photosLeft > 1 ? `Leyendo las fotos, quedan ${scan.photosLeft}…` : 'Leyendo la foto…';
    }
    if (scan.waitingFor.length > 0) return `Buscando portadas y datos, quedan ${scan.waitingFor.length}…`;
    return notice;
  });

  $effect(() => {
    const index = shelf;
    untrack(() => scan.setShelf(index));
  });
  onDestroy(() => scan.stop());

  /** On a phone the news come up below the fold. */
  const reveal = (block: ScrollLogicalPosition) => (node: HTMLElement) => node.scrollIntoView({ block });

  function readFiles(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    notice = '';
    void scan.read([...(input.files ?? [])]);
    // Emptied so that the same photo can be chosen again.
    input.value = '';
  }

  const save = () =>
    action.run(async () => {
      try {
        const { added, repeated } = await importShelf(
          toShelfEntries(scan.items, status),
          { ...destination, visibility },
          (message) => (progress = message),
        );
        void librarySync.request('library');
        scan.clear();
        notice = added === 1 ? 'Hemos añadido 1 juego.' : `Hemos añadido ${added} juegos.`;
        if (repeated > 0) notice += repeated === 1 ? ' 1 ya estaba.' : ` ${repeated} ya estaban.`;
      } finally {
        progress = '';
      }
    });
</script>

<div class="grid grid-cols-1 gap-5">
  <div class="grid gap-3">
    <p>
      Haz una o varias fotos a tus cajas de mesa y de videojuegos, con los títulos a la vista. Después revisas lo que
      hemos leído y eliges qué guardar.
    </p>
    <div class="flex flex-wrap gap-2">
      <label class="btn pick">
        <Icon name="camera" size={18} />Hacer foto
        <input class="sr-only" type="file" accept="image/*" capture="environment" disabled={action.busy} onchange={readFiles} />
      </label>
      <label class="btn btn-quiet pick">
        De la galería
        <input class="sr-only" type="file" accept="image/*" multiple disabled={action.busy} onchange={readFiles} />
      </label>
    </div>
    <p class="hint">
      La foto se reduce aquí y la lee Google Gemini. GameBox no la guarda. Mejor sin personas ni papeles a la vista.
      {#if scan.usage && !scan.askToGoOn}<span class="block">Hoy llevas {scan.usage.used} fotos, de {scan.usage.limit} recomendadas.</span>{/if}
    </p>
  </div>

  {#if scan.askToGoOn && scan.usage}
    <div class="notice-box grid justify-items-start gap-3" role="alert" {@attach reveal('nearest')}>
      <p>
        Hoy has leído {scan.usage.used} fotos y lo recomendado son {scan.usage.limit}. El servicio es gratuito y lo
        compartís todos los que usáis GameBox.
      </p>
      <button type="button" class="btn" onclick={() => scan.read([], true)}>Continuar igualmente</button>
    </div>
  {/if}

  <div class="flex flex-wrap items-center gap-3 empty:hidden" role="status">
    {#if doing}<p {@attach reveal('nearest')} class={{ 'font-semibold': doing === notice }}>{doing}</p>{/if}
    {#if scan.waitingFor.length > 0}
      <button type="button" class="btn btn-quiet" onclick={() => scan.stopSearching()}>No buscar más</button>
    {/if}
  </div>
  {#if scan.error}
    <div class="grid justify-items-start gap-2" role="alert" {@attach reveal('nearest')}>
      <p class="text-danger">{scan.error}</p>
      {#if scan.photosLeft > 0}
        <button type="button" class="btn btn-quiet" onclick={() => scan.read([])}>Volver a intentarlo</button>
      {/if}
    </div>
  {/if}
  {#each scan.notes as note (note)}<p class="hint">{note}</p>{/each}

  {#if scan.items.length > 0}
    <section class="grid gap-4" aria-labelledby="scan-title">
      <h3 id="scan-title" {@attach reveal('start')}>{scan.items.length === 1 ? 'Hemos visto 1 juego' : `Hemos visto ${scan.items.length} juegos`}</h3>
      <ul class="grid gap-3">
        {#each scan.items as item (item.key)}
          <li><ScanCard {item} {scan} isWaiting={scan.waitingFor.includes(item.key)} /></li>
        {/each}
      </ul>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="field">
          Estado
          <select class="input" bind:value={status}>
            {#each options(STATUSES) as [value, label] (value)}<option {value}>{label}</option>{/each}
          </select>
        </label>
        {#if !destination.owner.owner_group_id}
          <label class="field">
            Quién puede verlos
            <select class="input" bind:value={visibility}>
              {#each VISIBILITIES as value (value)}<option {value}>{VISIBILITY_LABELS[value]}</option>{/each}
            </select>
          </label>
        {/if}
      </div>
      {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
      <button type="button" class="btn justify-self-start" disabled={action.busy || isBusy || selected === 0} onclick={save}>
        {selected === 1 ? 'Añadir 1 juego' : `Añadir ${selected} juegos`}
      </button>
    </section>
    {#if hasBoards}<BggCredit />{/if}
  {:else if scan.photosRead > 0 && !scan.isReading}
    <p>No hemos visto ningún juego. Acércate un poco más y evita los reflejos.</p>
  {/if}
</div>

<style>
  .pick:focus-within {
    outline: 3px solid var(--accent-text);
    outline-offset: 2px;
  }

  .pick:has(:disabled) {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
