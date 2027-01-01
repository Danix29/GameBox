<script lang="ts">
  import {
    arePlatformsCompatible,
    isHeld,
    resolveOwnedSpecs,
    type CrossplayEntry,
    type GameTranslation,
    type LibraryItem,
  } from '@gamebox/core';
  import { Action } from '../../lib/action.svelte.ts';
  import BggCredit from '../../lib/components/BggCredit.svelte';
  import Fold from '../../lib/components/Fold.svelte';
  import { UserError } from '../../lib/errors.ts';
  import { setCrossplay, upsertGames } from '../../lib/library-api.ts';
  import { librarySync } from '../../lib/library-sync.svelte.ts';
  import { preferences } from '../../lib/preferences.svelte.ts';
  import { hasProxy, searchIgdb } from '../../lib/proxy.ts';
  import type { Catalog } from '../../lib/catalog-index.ts';
  import Cover from '../../lib/components/Cover.svelte';
  import CrossplayEditor from './CrossplayEditor.svelte';
  import BorrowPanel from './BorrowPanel.svelte';
  import ItemForm from './ItemForm.svelte';
  import { formatDate, formatNumber, joinWords } from '../../lib/formats.ts';
  import {
    countLabel,
    formatMinutes,
    KINDS,
    MODES,
    MOTIVATION_LABELS,
    NOISE_LABELS,
    playersLabel,
    STATUSES,
    SUBSCRIPTIONS,
    TABLE_SPACE_LABELS,
    TEXT_DEPENDENCY_LABELS,
  } from '../../lib/labels.ts';
  import { library, watchTranslations } from '../../lib/library.svelte.ts';
  import Modal from '../../lib/components/Modal.svelte';
  import LoadFailed from '../../lib/components/LoadFailed.svelte';
  import { openPlayForm, toPlayedGame } from '../../lib/play-draft.ts';
  import { plays } from '../../lib/plays.svelte.ts';
  import { share } from '../../lib/share.ts';
  import { session } from '../../lib/session.svelte.ts';
  import { pickDescription, translateDescription } from './translation.ts';
  import { matchFacts } from '../../lib/match-facts.ts';

  const {
    item,
    items,
    catalog,
    canEdit,
    previous,
    next,
    onopen,
    onclose,
  }: {
    item: LibraryItem;
    items: readonly LibraryItem[];
    catalog: Catalog;
    canEdit: boolean;
    /** The ones beside it in the list it was opened from. */
    previous?: { title: string; open: () => void } | undefined;
    next?: { title: string; open: () => void } | undefined;
    onopen: (itemId: string) => void;
    onclose: () => void;
  } = $props();

  let isEditing = $state(false);
  let isDirty = $state(false);
  let translated = $state('');
  let translationNote = $state('');
  let newMatrix = $state.raw<Omit<CrossplayEntry, 'game_id'>[]>([]);
  /** Text already tried, so that a failure is not repeated on every local change. */
  let attempted = '';
  const completing = new Action();
  const savingMatrix = new Action();

  const game = $derived(catalog.games.get(item.game_id));
  const parent = $derived(catalog.games.get(game?.parent_game_id ?? ''));
  const matrix = $derived(catalog.crossplay.get(item.game_id) ?? []);
  /** Null until they have been read from this device. A friend's shelf brings its own. */
  let stored = $state.raw<GameTranslation[] | null>(null);
  $effect(() => (catalog.translations ? undefined : watchTranslations(item.game_id, (rows) => (stored = rows))));
  const translations = $derived((catalog.translations ? catalog.translations.get(item.game_id) : stored) ?? []);
  const spanish = $derived(translations.find(({ lang }) => lang === 'es')?.description ?? '');
  const description = $derived(pickDescription(translations));
  const expansions = $derived(
    items.flatMap((other) => {
      const expansion = catalog.games.get(other.game_id);
      return expansion?.parent_game_id === item.game_id && other.deleted_at === null
        ? [{ item: other, game: expansion }]
        : [];
    }),
  );
  const specs = $derived(game && resolveOwnedSpecs(game, expansions));
  const isAdvanced = $derived(preferences.uiMode === 'advanced');
  /** On the bookcase games are boxes, and one takes them in the hand. */
  const isStanding = $derived(preferences.skin === 'shelf');
  const isBorrowable = $derived(item.owner_user_id !== session.profile?.id);

  const parentItem = $derived(
    items.find((other) => other.game_id === game?.parent_game_id && other.deleted_at === null),
  );

  /** An expansion that cannot be played alone is a match of its base game. */
  const played = $derived(game && !game.standalone_playable && parent ? parent : game);
  $effect(() => plays.connect());
  const matches = $derived((plays.sessions ?? []).filter(({ game_id }) => game_id === played?.id));

  const ours = $derived(matchFacts(matches));
  /** The same game in another place, mine or of my groups. */
  const elsewhere = $derived.by(() => {
    const copies = (library.items ?? []).filter(
      ({ id, game_id, deleted_at, ...copy }) => game_id === item.game_id && id !== item.id && deleted_at === null && isHeld(copy),
    );
    const places = copies.map(({ owner_group_id, platform_id }) =>
      owner_group_id ? 'en una estantería de grupo' : `en ${library.platformName(platform_id)}`,
    );
    return [...new Set(places)];
  });

  /** The arrows go through the list, unless they mean something where the focus is. */
  function onkeydown({ key, target, altKey, ctrlKey, metaKey }: KeyboardEvent) {
    if (isDirty || altKey || ctrlKey || metaKey || document.querySelectorAll('dialog[open]').length > 1) return;
    if (target instanceof Element && target.closest('input, select, textarea, [role="radiogroup"]')) return;
    if (key === 'ArrowLeft') previous?.open();
    if (key === 'ArrowRight') next?.open();
  }

  function shareGame() {
    if (!game || !specs) return;
    const about = [
      playersLabel(specs.min_players, specs.max_players),
      specs.duration_min && formatMinutes(specs.duration_min),
      specs.weight && `dificultad ${formatNumber(specs.weight)} de 5`,
    ].filter(Boolean);
    const url = links.find(([, href]) => /boardgamegeek|steampowered/.test(href))?.[1];
    void share({
      title: game.title,
      text: `¿Jugamos a ${game.title}?${about.length > 0 ? ` ${about.join(', ')}.` : ''}`,
      ...(url && { url }),
    });
  }

  function writeMatch() {
    if (played) void openPlayForm({ game: toPlayedGame(played), groupId: item.owner_group_id });
  }

  const facts = $derived.by((): [string, string][] => {
    if (!game || !specs) return [];
    const all: [string, string | null | undefined, boolean][] = [
      ['Jugadores', playersLabel(specs.min_players, specs.max_players), true],
      ['Mejor con', game.best_players?.join(', '), true],
      ['Duración', specs.duration_min && formatMinutes(specs.duration_min), true],
      ['Preparación', game.setup_min && formatMinutes(game.setup_min), isAdvanced],
      ['Dificultad', specs.weight && `${formatNumber(specs.weight)} de 5`, true],
      ['Edad', game.min_age === null ? null : `Desde ${game.min_age} años`, true],
      ['PEGI', game.pegi_rating && String(game.pegi_rating), true],
      ['Cómo se juega', MODES[game.multiplayer_mode], true],
      ['Mesa', game.table_space && TABLE_SPACE_LABELS[game.table_space], isAdvanced],
      ['Ruido', game.noise_level && NOISE_LABELS[game.noise_level], isAdvanced],
    ].map(([label, value, isShown]) => [String(label), value ? String(value) : null, Boolean(isShown)]);
    return all.flatMap(([label, value, isShown]) => (value && isShown ? [[label, value]] : []));
  });

  const links = $derived.by((): [string, string][] => {
    if (!game) return [];
    const { bgg_id, steam_appid } = game.external_ids;
    const tutorial = `https://www.youtube.com/results?${new URLSearchParams({ search_query: `cómo jugar ${game.title}` }).toString()}`;
    return [
      ...(game.rules_pdf_url ? [['Reglas en PDF', game.rules_pdf_url] as [string, string]] : []),
      game.tutorial_video_url
        ? ['Vídeo tutorial', game.tutorial_video_url]
        : ['Buscar un tutorial en YouTube', tutorial],
      ...(bgg_id ? [['Ver en BoardGameGeek', `https://boardgamegeek.com/boardgame/${bgg_id}`] as [string, string]] : []),
      ...(steam_appid ? [['Ver en Steam', `https://store.steampowered.com/app/${steam_appid}`] as [string, string]] : []),
    ];
  });

  /** Platforms by who can play together, with the one of this copy first. */
  const crossplayGroups = $derived.by(() => {
    const ids = [...new Set(matrix.map((row) => row.platform_group_id))];
    return ids
      .map((id) => matrix.filter((row) => row.platform_group_id === id).map((row) => row.platform_id))
      .sort((a, b) => Number(b.includes(item.platform_id)) - Number(a.includes(item.platform_id)));
  });
  const playsWith = $derived(
    matrix
      .map((row) => row.platform_id)
      .filter((id) => id !== item.platform_id && arePlatformsCompatible(matrix, item.platform_id, id)),
  );

  const isIncomplete = $derived(
    game?.kind === 'video' && !game.is_custom && !game.external_ids.igdb_id && hasProxy() && canEdit,
  );

  $effect(() => {
    if (!game || !description?.isOriginal || attempted === description.text) return;
    attempted = description.text;
    translationNote = 'Traduciendo…';
    translateDescription(game, translations).then(
      (text) => {
        translated = text ?? '';
        translationNote = text ? '' : 'Este texto solo está en inglés por ahora.';
      },
      () => {
        translationNote = 'No se ha podido traducir ahora. Este es el texto en inglés.';
      },
    );
  });

  const completeFromIgdb = () =>
    completing.run(async () => {
      if (!game) return;
      const found = await searchIgdb(game.title);
      const match = found.find(
        ({ external_ids }) => external_ids.steam_appid === game.external_ids.steam_appid,
      );
      if (!match) throw new UserError('IGDB no tiene datos de este juego.');
      await upsertGames([{ ...match, parent_game_id: null }]);
      await librarySync.request('library');
    });

  const saveMatrix = () =>
    savingMatrix.run(async () => {
      await setCrossplay(item.game_id, newMatrix);
      await librarySync.request('library');
    });

  function closeEditor() {
    isEditing = false;
    isDirty = false;
  }
</script>

<svelte:window {onkeydown} />

{#if game && isEditing}
  {#await import('./GameEditor.svelte') then { default: GameEditor }}
    <Modal title="Editar {game.title}" {isDirty} onclose={closeEditor}>
      <GameEditor {game} description={spanish} ondirty={(value) => (isDirty = value)} ondone={closeEditor} />
    </Modal>
  {:catch}
    <LoadFailed onclose={closeEditor} />
  {/await}
{:else if game}
  <Modal title={game.title} {isDirty} {onclose}>
    <div class="grid grid-cols-1 gap-6">
      <div class={['sheet-top grid grid-cols-1 items-start gap-5', { 'sm:grid-cols-[11rem_1fr]': !isStanding }]}>
        {#if isStanding && specs}
          {#await import('./looks/BoxStand.svelte') then { default: BoxStand }}
            <BoxStand entry={{ item, game, expansions, specs }} />
          {:catch}<div class="w-36"><Cover {game} /></div>{/await}
        {:else}
          <div class="sheet-cover w-36 sm:w-full"><Cover {game} /></div>
        {/if}
        <div class="grid grid-cols-1 gap-3">
          {#if parent}
            <p class="text-muted">
              Expansión de
              {#if parentItem}
                <button type="button" class="cursor-pointer font-semibold text-ink underline underline-offset-4" onclick={() => onopen(parentItem.id)}>
                  {parent.title}
                </button>
              {:else}{parent.title}{/if}
            </p>
          {:else}
            <p class="text-muted">{KINDS[game.kind]}</p>
          {/if}
          <dl class="facts sheet-facts">
            {#each facts as [label, value] (label)}
              <div><dt>{label}</dt><dd>{value}</dd></div>
            {/each}
          </dl>
          {#if game.motivations.length > 0}
            <ul class="flex flex-wrap gap-2" aria-label="Qué ofrece">
              {#each game.motivations as motivation (motivation)}
                <li class="tag">{MOTIVATION_LABELS[motivation]}</li>
              {/each}
            </ul>
          {/if}
          <div class="flex flex-wrap gap-3">
            <button type="button" class="btn" onclick={writeMatch}>Apuntar partida</button>
            <button type="button" class="btn btn-quiet" onclick={shareGame}>Compartir</button>
          </div>
          <p class="hint">
            {#if matches[0]}
              {countLabel(matches.length, 'partida apuntada', 'partidas apuntadas')}, la última el {formatDate(matches[0].played_at, 'long')}.
              <a class="font-semibold text-ink underline underline-offset-4" href="#/partidas?ver=historial&juego={played?.id}">Verlas</a>
            {:else if plays.sessions}
              Todavía no has apuntado ninguna partida{played === game ? '' : ` de ${played?.title}`}.
            {/if}
            {#if ours.avgMinutes !== null}Os dura {formatMinutes(ours.avgMinutes)} de media.{/if}
            {#if ours.champion && ours.champion.wins > 1}Quien más gana es {ours.champion.name}, {ours.champion.wins} veces.{/if}
          </p>
          {#if elsewhere.length > 0}
            <p class="hint">{canEdit ? 'También lo tienes' : 'Tú también lo tienes'} {joinWords(elsewhere)}.</p>
          {/if}
          {#if game.is_mine && game.is_custom && canEdit && stored}
            <button class="btn btn-quiet justify-self-start" onclick={() => (isEditing = true)}>
              Editar ficha
            </button>
          {/if}
          {#if isIncomplete && game.is_mine}
            <button class="btn btn-quiet justify-self-start" disabled={completing.busy} onclick={completeFromIgdb}>
              Completar datos con IGDB
            </button>
            {#if completing.error}<p class="text-danger" role="alert">{completing.error}</p>{/if}
          {/if}
        </div>
      </div>

      {#if game.quick_rules_md}
        <section>
          <h3>Reglas en 30 segundos</h3>
          <p class="mt-1 whitespace-pre-line">{game.quick_rules_md}</p>
        </section>
      {/if}

      {#if description}
        <section>
          <h3>De qué va</h3>
          <p class="mt-1 whitespace-pre-line" lang={description.isOriginal && !translated ? 'en' : 'es'}>
            {translated || description.text}
          </p>
          <p class="hint" role="status">{description.isOriginal && !translated ? translationNote : ''}</p>
        </section>
      {/if}

      <ul class="flex flex-wrap gap-x-5 gap-y-1">
        {#each links as [label, href] (href)}
          <li>
            <a class="font-semibold underline underline-offset-4" {href} target="_blank" rel="noopener noreferrer">
              {label}
            </a>
          </li>
        {/each}
      </ul>

      {#await import('../../lib/music/Soundtrack.svelte') then { default: Soundtrack }}
        <Soundtrack {game} />
      {:catch}<!-- The rest of the sheet does not need it. -->{/await}

      {#if expansions.length > 0}
        <section>
          <h3>Expansiones</h3>
          <ul class="mt-2 flex flex-wrap gap-2">
            {#each expansions as expansion (expansion.item.id)}
              <li>
                <button class="btn btn-quiet" onclick={() => onopen(expansion.item.id)}>
                  {expansion.game.title}{isHeld(expansion.item) ? '' : ` (${STATUSES[expansion.item.status]})`}
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if game.kind !== 'board' && (matrix.length > 0 || (canEdit && game.is_mine && !game.is_custom))}
        <section>
          <h3>Quién puede jugar con quién</h3>
          {#if matrix.length > 0}
            <p class="mt-1">
              {playsWith.length > 0
                ? `Desde ${library.platformName(item.platform_id)} juegas con ${playsWith.map((id) => library.platformName(id)).join(', ')}.`
                : `Desde ${library.platformName(item.platform_id)} solo juegas con gente en la misma plataforma.`}
            </p>
            {#if isAdvanced}
              <ul class="mt-2 grid grid-cols-1 gap-1">
                {#each crossplayGroups as group, index (index)}
                  <li class="hint">{group.map((id) => library.platformName(id)).join(' + ')}</li>
                {/each}
              </ul>
            {/if}
          {:else}
            <Fold label="Indicar el juego cruzado" class="mt-1">
              <CrossplayEditor bind:rows={newMatrix} />
              <button class="btn mt-3" disabled={savingMatrix.busy || newMatrix.length === 0} onclick={saveMatrix}>
                Guardar juego cruzado
              </button>
              <p class="hint mt-2">Lo verá todo el mundo y solo se puede rellenar una vez.</p>
              {#if savingMatrix.error}<p class="text-danger" role="alert">{savingMatrix.error}</p>{/if}
            </Fold>
          {/if}
        </section>
      {/if}

      <section class="mine">
        <h3 class="mb-3">{canEdit ? 'Tu copia' : 'Su copia'}</h3>
        {#if isBorrowable}<div class="mb-4"><BorrowPanel {item} /></div>{/if}
        {#if canEdit}
          <ItemForm {item} title={game.title} ondirty={(value) => (isDirty = value)} ondone={onclose} />
        {:else}
          <dl class="facts">
            <div><dt>Estado</dt><dd>{STATUSES[item.status]}</dd></div>
            <div><dt>Plataforma</dt><dd>{library.platformName(item.platform_id)}</dd></div>
            {#if item.subscription_source}
              <div><dt>Suscripción</dt><dd>{SUBSCRIPTIONS[item.subscription_source]}</dd></div>
            {/if}
            <div><dt>Reglas</dt><dd>{item.knows_rules ? 'Se las sabe' : 'No se las sabe'}</dd></div>
            {#if item.edition_language}<div><dt>Idioma</dt><dd>{item.edition_language}</dd></div>{/if}
            {#if item.text_dependency}
              <div><dt>Lectura</dt><dd>{TEXT_DEPENDENCY_LABELS[item.text_dependency]}</dd></div>
            {/if}
          </dl>
        {/if}
      </section>

      {#if (previous || next) && !isDirty}
        <nav class="flex flex-wrap justify-between gap-3" aria-label="Otros juegos de la lista">
          {#if previous}<button type="button" class="btn btn-quiet" onclick={previous.open}>Anterior: {previous.title}</button>{/if}
          {#if next}<button type="button" class="btn btn-quiet ml-auto" onclick={next.open}>Siguiente: {next.title}</button>{/if}
        </nav>
      {/if}

      {#if game.external_ids.bgg_id}
        <BggCredit />
      {/if}
    </div>
  </Modal>
{/if}

<style>
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
    gap: 0.625rem 1rem;
  }

  .facts > div {
    padding-top: 0.375rem;
    border-top: 1px solid var(--ink);
  }

  dt {
    color: var(--muted);
    font-size: 0.875rem;
  }

  dd {
    font-size: 1.125rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .mine {
    padding-top: 1.25rem;
    border-top: 1px solid var(--line);
  }
</style>
