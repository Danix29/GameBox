<script lang="ts">
  import { canReuseGame, customGameInputSchema, libraryStatusSchema, normalizeTitle, type Game } from '@gamebox/core';
  import { z } from 'zod';
  import { PEGI_RATINGS, type GameKind, type LibraryStatus } from '@gamebox/core/constants';
  import { Action } from '../../lib/action.svelte.ts';
  import { db } from '../../lib/db.ts';
  import { UserError } from '../../lib/errors.ts';
  import { saveCustomGame, saveItems } from '../../lib/library-db.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { compressCover } from './cover-file.ts';
  import CrossplayEditor from './CrossplayEditor.svelte';
  import { createCustomGame, createItem, type Destination } from '../../lib/importer.ts';
  import {
    KINDS,
    MODES,
    MOTIVATION_LABELS,
    NOISE_LABELS,
    options,
    STATUSES,
    TABLE_SPACE_LABELS,
  } from '../../lib/labels.ts';
  import { library } from '../../lib/library.svelte.ts';
  import { manualCoverUrl } from '../../lib/manual-covers.ts';
  import { recall, remember } from '../../lib/remember.ts';

  const {
    game,
    destination,
    focusesTitle = false,
    ondone,
    ondirty,
  }: {
    /** The game to edit. Without it, a new one is created and added to `destination`. */
    game?: Game;
    destination?: Destination;
    /** After adding one, the next name can be typed at once. */
    focusesTitle?: boolean;
    ondone: (title: string) => void;
    ondirty?: (isDirty: boolean) => void;
  } = $props();

  const FIELD_NAMES: Record<string, string> = {
    title: 'el nombre',
    min_players: 'los jugadores',
    max_players: 'los jugadores, que el mínimo no supere al máximo',
    best_players: 'el número ideal de jugadores',
    min_age: 'la edad',
    duration_min: 'la duración',
    setup_min: 'la preparación',
    weight: 'la dificultad, de 1 a 5',
    rules_pdf_url: 'el enlace a las reglas, que empiece por https://',
    tutorial_video_url: 'el enlace al vídeo, que empiece por https://',
    parent_game_id: 'el juego base',
  };

  // The editor is mounted once per game, so the first value is the one to edit.
  // svelte-ignore state_referenced_locally
  const original = game;
  const originalCrossplay = library.catalog.crossplay.get(original?.id ?? '') ?? [];
  const originalText = library.catalog.translations
    .get(original?.id ?? '')
    ?.find(({ lang }) => lang === 'es')?.description;

  /** Games are usually added in a row, and they tend to be alike. */
  const LAST_KEY = 'added-game';
  const last = recall(
    LAST_KEY,
    z.object({ kind: z.enum(['board', 'video', 'party', 'utility']), platformId: z.string(), status: libraryStatusSchema }),
    { kind: 'board', platformId: 'physical_board', status: 'owned_physical' },
  );

  function initialDraft() {
    const blank = createCustomGame(last.kind, '');
    if (!original) return blank;
    const known = Object.fromEntries(
      Object.entries(original).filter(([key]) => key in blank),
    ) as Partial<typeof blank>;
    return {
      ...blank,
      ...known,
      description: originalText ?? '',
      crossplay: originalCrossplay.map(({ platform_id, platform_group_id }) => ({ platform_id, platform_group_id })),
    };
  }

  let draft = $state(initialDraft());
  let bestPlayers = $state(original?.best_players?.join(', ') ?? '');
  let platformId = $state(last.platformId);
  let status = $state<LibraryStatus>(last.status);
  let cover = $state.raw<{ blob: Blob; url: string } | null>(null);
  const coverAction = new Action();
  const action = new Action();

  // svelte-ignore state_referenced_locally
  const untouched = JSON.stringify([draft, bestPlayers]);
  $effect(() => ondirty?.(cover !== null || JSON.stringify([draft, bestPlayers]) !== untouched));

  /** The same shelf may hold two copies on purpose, so it only warns. */
  const repeated = $derived.by(() => {
    const title = normalizeTitle(draft.title);
    if (!destination || !title) return undefined;
    const { owner_user_id: userId, owner_group_id: groupId } = destination.owner;
    const copy = library.items?.find((item) =>
      item.deleted_at === null && item.owner_user_id === userId && item.owner_group_id === groupId &&
      library.catalog.games.get(item.game_id)?.normalized_title === title);
    return copy && library.catalog.games.get(copy.game_id);
  });
  const focusTitle = (input: HTMLInputElement) => {
    if (focusesTitle) input.focus();
  };

  /** Only one level: an expansion cannot hang from another expansion. */
  const possibleParents = $derived(
    [...library.catalog.games.values()]
      .filter((other) =>
        other.id !== draft.id && other.parent_game_id === null && other.kind === draft.kind && canReuseGame(other))
      .sort((a, b) => a.normalized_title.localeCompare(b.normalized_title, 'es')),
  );

  function changeKind(kind: GameKind) {
    const isBoard = kind === 'board';
    draft.kind = kind;
    draft.parent_game_id = null;
    draft.multiplayer_mode = isBoard ? 'physical_one_copy' : 'single';
    platformId = isBoard ? 'physical_board' : kind === 'party' ? 'physical_board' : 'other';
    status = platformId === 'physical_board' ? 'owned_physical' : 'owned_digital';
  }

  const chooseCover = (file: File | undefined) =>
    coverAction.run(async () => {
      if (!file) return;
      const blob = await compressCover(file);
      if (cover) URL.revokeObjectURL(cover.url);
      cover = { blob, url: URL.createObjectURL(blob) };
    });

  function removeCover() {
    if (cover) URL.revokeObjectURL(cover.url);
    cover = null;
    draft.cover_url = null;
  }

  function toggleMotivation(key: (typeof draft.motivations)[number]) {
    draft.motivations = draft.motivations.includes(key)
      ? draft.motivations.filter((other) => other !== key)
      : [...draft.motivations, key];
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    void action.run(async () => {
      const values = $state.snapshot(draft);
      const link = (value: string | null) => value?.trim() || null;
      const numbers = bestPlayers.match(/\d+/g)?.map(Number) ?? [];
      const myId = session.profile?.id ?? '';
      const input = customGameInputSchema.safeParse({
        ...values,
        // An emptied number field is undefined, which the schema does not accept.
        ...Object.fromEntries(
          (['min_players', 'max_players', 'min_age', 'duration_min', 'setup_min', 'weight'] as const)
            .map((key) => [key, values[key] ?? null]),
        ),
        best_players: numbers.length > 0 ? numbers : null,
        rules_pdf_url: link(values.rules_pdf_url),
        tutorial_video_url: link(values.tutorial_video_url),
        quick_rules_md: link(values.quick_rules_md),
        standalone_playable: values.parent_game_id === null || values.standalone_playable,
        cover_url: cover ? `manual-covers/${myId}/${crypto.randomUUID()}.webp` : values.cover_url,
      });
      if (!input.success) {
        const field = String(input.error.issues[0]?.path[0] ?? '');
        throw new UserError(`Revisa ${FIELD_NAMES[field] ?? 'los datos'}.`);
      }
      await saveCustomGame(db, input.data, cover?.blob);
      if (destination) {
        await saveItems(db, [createItem(input.data.id, { platform_id: platformId, status }, destination)]);
        remember(LAST_KEY, { kind: input.data.kind, platformId, status });
      }
      void librarySync.request();
      ondone(input.data.title);
    });
  }
</script>

<form class="grid grid-cols-1 gap-5" onsubmit={save}>
  <label class="field">
    Nombre
    <input class="input" bind:value={draft.title} {@attach focusTitle} maxlength="200" autocomplete="off" required />
    {#if repeated}<span class="hint" role="status">Ya tienes «{repeated.title}» en este sitio. Puedes añadirlo otra vez.</span>{/if}
  </label>

  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <label class="field">
      Tipo
      <select
        class="input"
        value={draft.kind}
        onchange={(event) => {
          const chosen = options(KINDS).find(([key]) => key === event.currentTarget.value);
          if (chosen) changeKind(chosen[0]);
        }}
      >
        {#each options(KINDS) as [value, label] (value)}<option {value}>{label}</option>{/each}
      </select>
    </label>
    {#if destination}
      <label class="field">
        Dónde se juega
        <select class="input" bind:value={platformId}>
          {#each library.platforms as { id, name } (id)}<option value={id}>{name}</option>{/each}
        </select>
      </label>
      <label class="field">
        Estado
        <select class="input" bind:value={status}>
          {#each options(STATUSES) as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      </label>
    {/if}
    <label class="field">
      Duración en minutos
      <input class="input" type="number" bind:value={draft.duration_min} min="1" max="10000" />
    </label>
    <label class="field">
      Mínimo de jugadores
      <input class="input" type="number" bind:value={draft.min_players} min="1" max="999" />
    </label>
    <label class="field">
      Máximo de jugadores
      <input class="input" type="number" bind:value={draft.max_players} min="1" max="999" />
    </label>
  </div>

  <div class="flex flex-wrap items-center gap-4">
    {#if cover}
      <img src={cover.url} alt="Portada elegida" class="h-28" />
    {:else if draft.cover_url?.startsWith('manual-covers/')}
      {#await manualCoverUrl(draft.cover_url) then src}
        <img {src} alt="Portada actual" class="h-28" />
      {:catch}{/await}
    {/if}
    <label class="field">
      Portada
      <input
        type="file"
        accept="image/*"
        class="max-w-full font-normal"
        disabled={coverAction.busy}
        onchange={(event) => chooseCover(event.currentTarget.files?.[0])}
      />
      <span class="hint">La reducimos en tu dispositivo antes de subirla.</span>
    </label>
    {#if cover || draft.cover_url}
      <button type="button" class="btn btn-quiet" onclick={removeCover}>Quitar portada</button>
    {/if}
  </div>
  {#if coverAction.error}<p class="text-danger" role="alert">{coverAction.error}</p>{/if}

  <label class="field">
    De qué va
    <textarea class="input py-2" rows="3" bind:value={draft.description} maxlength="8000"></textarea>
  </label>
  <label class="field">
    Reglas en 30 segundos
    <textarea class="input py-2" rows="3" bind:value={draft.quick_rules_md} maxlength="4000"></textarea>
  </label>

  <details>
    <summary class="w-fit cursor-pointer py-1 font-semibold">Qué ofrece y cómo se juega</summary>
    <div class="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-2">
      <fieldset class="sm:col-span-2">
        <legend class="mb-2 font-semibold">Qué ofrece</legend>
        <div class="flex flex-wrap gap-x-5 gap-y-2">
          {#each options(MOTIVATION_LABELS) as [key, label] (key)}
            <label class="flex items-center gap-2">
              <input
                type="checkbox"
                class="size-5"
                checked={draft.motivations.includes(key)}
                onchange={() => toggleMotivation(key)}
              />
              {label}
            </label>
          {/each}
        </div>
      </fieldset>
      <label class="field">
        Modo
        <select class="input" bind:value={draft.multiplayer_mode}>
          {#each options(MODES) as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      </label>
      <label class="field">
        Dificultad, de 1 a 5
        <input class="input" type="number" bind:value={draft.weight} min="1" max="5" step="0.01" />
      </label>
      <label class="field">
        Mejor con cuántos
        <input class="input" bind:value={bestPlayers} placeholder="3, 4" inputmode="numeric" autocomplete="off" />
      </label>
      <label class="field">
        Preparación en minutos
        <input class="input" type="number" bind:value={draft.setup_min} min="0" max="1000" />
      </label>
      <label class="field">
        Edad mínima
        <input class="input" type="number" bind:value={draft.min_age} min="0" max="21" />
      </label>
      <label class="field">
        PEGI
        <select class="input" bind:value={draft.pegi_rating}>
          <option value={null}>Sin clasificar</option>
          {#each PEGI_RATINGS as value (value)}<option {value}>{value}</option>{/each}
        </select>
      </label>
      <label class="field">
        Mesa
        <select class="input" bind:value={draft.table_space}>
          <option value={null}>Sin indicar</option>
          {#each options(TABLE_SPACE_LABELS) as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      </label>
      <label class="field">
        Ruido
        <select class="input" bind:value={draft.noise_level}>
          <option value={null}>Sin indicar</option>
          {#each options(NOISE_LABELS) as [value, label] (value)}<option {value}>{label}</option>{/each}
        </select>
      </label>
    </div>
  </details>

  <details>
    <summary class="w-fit cursor-pointer py-1 font-semibold">Enlaces, expansión y juego cruzado</summary>
    <div class="grid grid-cols-1 gap-4 pt-3">
      <label class="field">
        Reglas en PDF
        <input class="input" type="url" bind:value={draft.rules_pdf_url} maxlength="500" placeholder="https://" />
      </label>
      <label class="field">
        Vídeo tutorial
        <input class="input" type="url" bind:value={draft.tutorial_video_url} maxlength="500" placeholder="https://" />
      </label>
      <label class="field">
        Es una expansión de
        <select class="input" bind:value={draft.parent_game_id}>
          <option value={null}>Ninguno, es un juego propio</option>
          {#each possibleParents as { id, title } (id)}<option value={id}>{title}</option>{/each}
        </select>
      </label>
      {#if draft.parent_game_id}
        <label class="flex items-center gap-3 font-semibold">
          <input type="checkbox" class="size-5" bind:checked={draft.standalone_playable} />
          Se puede jugar sin el juego base
        </label>
      {/if}
      {#if draft.kind !== 'board'}
        <fieldset>
          <legend class="mb-1 font-semibold">Juego cruzado</legend>
          <CrossplayEditor bind:rows={draft.crossplay} />
        </fieldset>
      {/if}
    </div>
  </details>

  {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}
  <button class="btn justify-self-start" disabled={action.busy || coverAction.busy}>
    {action.busy ? 'Guardando…' : original ? 'Guardar ficha' : 'Añadir juego'}
  </button>
</form>
