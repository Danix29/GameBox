<script lang="ts">
  import {
    bggUsernameSchema,
    ImportError,
    parseLibraryFile,
    steamIdSchema,
    type ExternalGame,
    type ExternalSyncResult,
    type Group,
  } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import BggCredit from '../../lib/components/BggCredit.svelte';
  import { UserError } from '../../lib/errors.ts';
  import { hideKeyboard } from '../../lib/keyboard.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { getBggCollection, getSteamLibrary, searchIgdb } from '../../lib/proxy.ts';
  import { session } from '../../lib/session.svelte.ts';
  import Cover from '../../lib/components/Cover.svelte';
  import GameEditor from './GameEditor.svelte';
  import {
    importEntries,
    importRows,
    withBggDetails,
    type Destination,
    type ImportSummary,
    type Owner,
  } from '../../lib/importer.ts';
  import { library } from '../../lib/library.svelte.ts';
  import Modal from '../../lib/components/Modal.svelte';
  import { downloadText } from '../../lib/download.ts';
  import { recall, remember } from '../../lib/remember.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import * as z from 'zod/mini';
  import { runtime } from '../../lib/native/runtime.ts';

  const { owner, groups, onclose }: { owner: Owner; groups: readonly Group[]; onclose: () => void } =
    $props();

  const SOURCES = [
    { id: 'manual', label: 'Escribirlo yo' },
    { id: 'photo', label: 'Escanear con foto' },
    { id: 'board', label: 'Buscar juego de mesa' },
    { id: 'search', label: 'Buscar videojuego' },
    { id: 'steam', label: 'Steam' },
    { id: 'bgg', label: 'Mi colección de BoardGameGeek' },
    { id: 'file', label: 'Archivo CSV o Playnite' },
  ] as const;
  const FILE_ERRORS: Record<ImportError['reason'], string> = {
    too_large: 'El archivo es demasiado grande. El máximo son 5 millones de caracteres.',
    too_many_rows: 'El archivo tiene más de 5.000 juegos. Divídelo en varios.',
    no_title_column: 'No encontramos la columna con el nombre del juego. Llámala «Nombre» o «Name».',
    invalid_json: 'El archivo JSON está mal formado.',
    empty: 'El archivo está vacío.',
  };

  type Source = (typeof SOURCES)[number]['id'];
  const sourceSchema = z.enum(['manual', 'photo', 'board', 'search', 'steam', 'bgg', 'file'] satisfies Source[]);
  const TEMPLATE = '\ufeffNombre;Tipo;Plataforma;Estado;Jugadores mín;Jugadores máx;Duración;Idioma;Notas\r\n' +
    'Catan;Juego de mesa;Mesa (físico);Lo tengo en físico;3;4;75;Español;Falta un dado\r\n';

  let source = $state<Source>(recall('add-source', sourceSchema, 'manual'));
  // svelte-ignore state_referenced_locally
  let shelf = $state(owner.owner_group_id ?? '');
  let steamId = $state('');
  let bggUser = $state('');
  let searchText = $state('');
  let searchPlatform = $state(recall('add-platform', z.string(), 'steam'));
  let results = $state.raw<ExternalGame[] | null>(null);
  let progress = $state('');
  let notice = $state('');
  let editorKey = $state(0);
  let isDirty = $state(false);
  /** Results already added, by their place in IGDB. */
  let added = $state.raw<ReadonlySet<string>>(new Set());
  let isDragging = $state(false);
  let isOpen = true;
  $effect(() => () => {
    isOpen = false;
  });
  const action = new Action();

  const destination = $derived<Destination>({
    owner: shelf
      ? { owner_user_id: null, owner_group_id: shelf }
      : { owner_user_id: session.profile?.id ?? '', owner_group_id: null },
    visibility: session.profile?.privacy_default ?? 'friends',
  });

  const onprogress = (message: string) => (progress = message);

  function describe({ added, repeated }: ImportSummary, skipped = 0, isIncomplete = false): string {
    const parts = [added === 1 ? 'Hemos añadido 1 juego.' : `Hemos añadido ${added} juegos.`];
    if (repeated > 0) parts.push(repeated === 1 ? '1 ya estaba.' : `${repeated} ya estaban.`);
    if (skipped > 0) parts.push(skipped === 1 ? 'Una fila no tenía nombre.' : `${skipped} filas no tenían nombre.`);
    if (isIncomplete) {
      parts.push('No hemos podido leer todos los datos de BoardGameGeek. Impórtalo otra vez más tarde para completarlos.');
    }
    return parts.join(' ');
  }

  async function run(task: () => Promise<string>) {
    notice = '';
    await action.run(async () => {
      try {
        const message = await task();
        void librarySync.request('library');
        notice = message;
        // A long import goes on after closing, and its result still matters.
        if (!isOpen && message) toasts.show(message);
      } finally {
        progress = '';
      }
    });
  }

  const importAccount = async ({ entries, isIncomplete }: ExternalSyncResult & { isIncomplete?: boolean }) =>
    describe(
      await importEntries(
        entries.map(({ game, ...item }) => ({ game, item })),
        destination,
        onprogress,
      ),
      0,
      isIncomplete,
    );

  function importSteam(event: SubmitEvent) {
    event.preventDefault();
    void run(async () => {
      // People paste the whole address of their profile.
      const id = steamIdSchema.safeParse(/\d{17}/.exec(steamId)?.[0]);
      if (!id.success) {
        throw new UserError('El identificador de Steam tiene 17 cifras y empieza por 7656119.');
      }
      progress = 'Leyendo tu biblioteca de Steam…';
      return importAccount(await getSteamLibrary(id.data));
    });
  }

  function importBgg(event: SubmitEvent) {
    event.preventDefault();
    void run(async () => {
      const user = bggUsernameSchema.safeParse(bggUser);
      if (!user.success) throw new UserError('Ese nombre de usuario no es válido.');
      progress = 'Leyendo tu colección. BoardGameGeek puede tardar un poco…';
      return importAccount(await withBggDetails(await getBggCollection(user.data), onprogress));
    });
  }

  function search(event: SubmitEvent) {
    event.preventDefault();
    hideKeyboard();
    results = null;
    added = new Set();
    remember('add-platform', searchPlatform);
    void run(async () => {
      results = await searchIgdb(searchText);
      return '';
    });
  }

  const addResult = (game: ExternalGame) =>
    run(async () => {
      const item = { platform_id: searchPlatform, status: 'owned_digital' as const };
      const summary = await importEntries([{ game, item }], destination);
      added = new Set([...added, game.external_ids.igdb_id ?? '']);
      return summary.added > 0 ? `${game.title} ya está en la biblioteca.` : `${game.title} ya estaba.`;
    });

  const importFile = (file: File | undefined) =>
    run(async () => {
      if (!file) return '';
      progress = 'Leyendo el archivo…';
      try {
        const { rows, skipped } = parseLibraryFile(await file.text());
        const summary = await importRows(rows, destination, onprogress);
        return describe(summary, skipped.length, summary.isIncomplete);
      } catch (error) {
        if (error instanceof ImportError) throw new UserError(FILE_ERRORS[error.reason]);
        throw error;
      }
    });
</script>

<Modal title="Añadir juegos" isDirty={isDirty && source === 'manual'} {onclose}>
  <div class="grid grid-cols-1 gap-5">
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label class="field">
        De dónde
        <select
          class="input"
          bind:value={source}
          disabled={action.busy}
          onchange={() => {
            remember('add-source', source);
            notice = '';
            action.error = '';
          }}
        >
          {#each SOURCES as { id, label } (id)}<option value={id}>{label}</option>{/each}
        </select>
      </label>
      <label class="field">
        Dónde se guarda
        <select class="input" bind:value={shelf} disabled={action.busy}>
          <option value="">Mi biblioteca</option>
          {#each groups as group (group.id)}<option value={group.id}>Estantería de {group.name}</option>{/each}
        </select>
      </label>
    </div>

    <div role="status" class="empty:hidden">
      {#if progress}<p>{progress}</p>{:else if notice}<p class="font-semibold">{notice}</p>{/if}
    </div>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}

    {#if source === 'manual'}
      {#key editorKey}
        <GameEditor
          {destination}
          focusesTitle={editorKey > 0}
          ondirty={(value) => (isDirty = value)}
          ondone={(title) => {
            notice = `${title} ya está en la biblioteca.`;
            editorKey += 1;
          }}
        />
      {/key}
    {:else if source === 'photo'}
      {#await import('./ShelfScanner.svelte')}
        <p class="text-muted" role="status">Preparando la cámara…</p>
      {:then { default: ShelfScanner }}
        <ShelfScanner {destination} />
      {:catch}
        <p role="alert">No se ha podido abrir. Comprueba la conexión y vuelve a intentarlo.</p>
      {/await}
    {:else if source === 'board'}
      {#await import('./BoardGameSearch.svelte')}
        <p class="text-muted" role="status">Preparando la búsqueda…</p>
      {:then { default: BoardGameSearch }}
        <BoardGameSearch busy={action.busy} {run} onadd={importAccount} />
      {:catch}
        <p role="alert">No se ha podido abrir. Comprueba la conexión y vuelve a intentarlo.</p>
      {/await}
    {:else if source === 'steam'}
      <form class="grid grid-cols-1 gap-3" onsubmit={importSteam}>
        <label class="field">
          Tu identificador de Steam
          <input class="input" bind:value={steamId} autocomplete="off" inputmode="url" required />
          <span class="hint">
            Son 17 cifras. En Steam, pulsa tu nombre arriba a la derecha y entra en «Detalles de la
            cuenta».
          </span>
        </label>
        <p class="hint">Tu perfil tiene que mostrar los juegos en público mientras los traemos.</p>
        <button class="btn justify-self-start" disabled={action.busy}>Traer mis juegos</button>
      </form>
    {:else if source === 'bgg'}
      <form class="grid grid-cols-1 gap-3" onsubmit={importBgg}>
        <label class="field">
          Tu usuario de BoardGameGeek
          <input class="input" bind:value={bggUser} autocomplete="off" autocapitalize="none" maxlength="40" required />
        </label>
        <button class="btn justify-self-start" disabled={action.busy}>Traer mi colección</button>
        <BggCredit />
      </form>
    {:else if source === 'search'}
      <form class="grid grid-cols-1 gap-3" onsubmit={search}>
        <label class="field">
          Nombre del videojuego
          <input class="input" type="search" bind:value={searchText} minlength="2" maxlength="80" required />
        </label>
        <label class="field">
          Dónde lo tienes
          <select class="input" bind:value={searchPlatform}>
            {#each library.platforms.filter(({ family }) => family !== 'physical') as { id, name } (id)}
              <option value={id}>{name}</option>
            {/each}
          </select>
        </label>
        <button class="btn justify-self-start" disabled={action.busy}>{action.busy ? 'Buscando…' : 'Buscar'}</button>
      </form>
      {#if results?.length === 0}
        <p>No hay resultados. Puedes escribirlo tú eligiendo «Escribirlo yo».</p>
      {:else if results}
        <ul class="grid grid-cols-1 gap-3">
          {#each results as game (game.external_ids.igdb_id)}
            {const isAdded = $derived(added.has(game.external_ids.igdb_id ?? ''))}
            <li class="grid grid-cols-[4rem_1fr_auto] items-center gap-3">
              <Cover {game} />
              <span class="min-w-0 font-semibold break-words">{game.title}</span>
              <button class="btn btn-quiet" disabled={action.busy || isAdded} aria-label="{isAdded ? 'Añadido' : 'Añadir'} {game.title}" onclick={() => addResult(game)}>
                {isAdded ? 'Añadido' : 'Añadir'}
              </button>
            </li>
          {/each}
        </ul>
        <p class="hint">Datos de IGDB.</p>
      {/if}
    {:else}
      <!-- The button inside does the same without dragging. -->
      <div
        class={['drop', { 'is-over': isDragging }]}
        role="group"
        aria-label="Importar un archivo"
        ondragover={(event) => {
          event.preventDefault();
          isDragging = true;
        }}
        ondragleave={() => (isDragging = false)}
        ondrop={(event) => {
          event.preventDefault();
          isDragging = false;
          void importFile(event.dataTransfer?.files[0]);
        }}
      >
        <label class="field">
          Elige el archivo o arrástralo aquí
          <input
            type="file"
            accept=".csv,.json,.txt,.tsv"
            class="max-w-full font-normal"
            disabled={action.busy}
            onchange={(event) => {
              const input = event.currentTarget;
              // Emptied afterwards so the same file can be chosen again once fixed.
              void importFile(input.files?.[0]).then(() => (input.value = ''));
            }}
          />
        </label>
        <p class="hint">
          Sirven la exportación de Playnite, la descarga de tu colección de BoardGameGeek y cualquier
          CSV con una columna «Nombre». También entiende Plataforma, Estado, Idioma, Notas, y mínimo y
          máximo de jugadores. Con una columna «BGG ID», completamos portada, edad y dificultad.
        </p>
        {#if runtime !== 'android'}
          <button
            type="button"
            class="btn btn-quiet justify-self-start"
            onclick={() => downloadText('gamebox-plantilla.csv', TEMPLATE, 'text/csv')}
          >
            Descargar una plantilla
          </button>
        {/if}
        <BggCredit />
      </div>
    {/if}
  </div>
</Modal>

<style>
  .drop {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    padding: 1rem;
    border: 1px dashed var(--edge);
    border-radius: var(--radius);
  }

  .is-over {
    background: var(--soft);
    color: var(--on-soft);
  }
</style>
