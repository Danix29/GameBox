<script lang="ts">
  import {
    formatDuration,
    melodiceUrl,
    pickPlaylist,
    trackUrl,
    type GamePlaylist,
  } from '@gamebox/core/music';
  import { Action } from '../action.svelte.ts';
  import Icon from '../components/Icon.svelte';
  import { toUserMessage } from '../errors.ts';
  import { session } from '../session.svelte.ts';
  import { player, type MusicGame } from './player.svelte.ts';
  import { discoverMusic, listPlaylists, playList } from './playlists.ts';

  const { game }: { game: MusicGame } = $props();

  const SHORT = 4;

  let lists = $state.raw<readonly GamePlaylist[] | null>(null);
  let chosenId = $state('');
  let loadError = $state('');
  let isWhole = $state(false);
  let isEditing = $state(false);
  let note = $state('');
  const action = new Action();

  const list = $derived(
    lists?.find(({ id }) => id === chosenId) ?? pickPlaylist(lists ?? []) ?? lists?.[0] ?? null,
  );
  const seconds = $derived(list?.tracks.reduce((sum, { duration_sec }) => sum + (duration_sec ?? 0), 0) ?? 0);
  const hasYoutube = $derived(list?.tracks.some(({ provider }) => provider !== 'spotify') ?? false);
  const isPlaying = $derived(player.isOpen && player.game?.id === game.id);

  const melodice = $derived(
    game.kind !== 'board'
      ? null
      : list?.melodice_slug
        ? { label: 'Abrir en Melodice', href: melodiceUrl(list.melodice_slug) }
        : {
            label: 'Buscar en Melodice',
            href: `https://www.google.com/search?${new URLSearchParams({ q: `site:melodice.org ${game.title}` }).toString()}`,
          },
  );
  const links = $derived([
    ...(list?.spotify_url ? [{ label: 'Abrir en Spotify', href: list.spotify_url }] : []),
    ...(list?.youtube_music_url ? [{ label: 'Abrir en YouTube Music', href: list.youtube_music_url }] : []),
    ...(melodice ? [melodice] : []),
  ]);

  function nameOf({ source, owner_name, title }: GamePlaylist): string {
    if (title) return title;
    if (source === 'mine') return 'Tu lista';
    if (source === 'shared') return 'Lista de la comunidad';
    return `Lista de ${owner_name ?? (source === 'group' ? 'tu grupo' : 'una amistad')}`;
  }

  async function load() {
    loadError = '';
    try {
      lists = await listPlaylists(game.id);
    } catch (error) {
      loadError = toUserMessage(error);
    }
  }
  $effect(() => {
    if (session.myId) void load();
  });

  const discover = () =>
    action.run(async () => {
      const { tracks, isExact } = await discoverMusic(game);
      note = isExact ? '' : 'No hay música con el nombre del juego. Esta va con su ambiente.';
      player.play(game, tracks);
      await load();
    });
</script>

<section class="grid grid-cols-1 gap-3" aria-labelledby="music-{game.id}">
  <h3 id="music-{game.id}">Banda sonora</h3>
  {#if !session.myId}
    <p>Entra con tu cuenta para poner música a este juego y guardar tus listas.</p>
  {:else if isEditing && lists}
    {#await import('./PlaylistEditor.svelte')}
      <p class="text-muted" role="status">Abriendo la lista…</p>
    {:then { default: PlaylistEditor }}
      <PlaylistEditor
        {game}
        {lists}
        from={list}
        onclose={(hasChanged) => {
          isEditing = false;
          chosenId = '';
          if (hasChanged) void load();
        }}
      />
    {:catch}
      <p role="alert">No se ha podido abrir. Comprueba la conexión.</p>
    {/await}
  {:else if loadError}
    <p role="alert">{loadError}</p>
    <button type="button" class="btn btn-quiet justify-self-start" onclick={load}>Volver a intentarlo</button>
  {:else if lists === null}
    <p class="text-muted" role="status">Buscando sus listas…</p>
  {:else}
    {#if lists.length > 1}
      <label class="field max-w-sm">
        <span class="sr-only">Lista</span>
        <select class="input" value={list?.id} onchange={(event) => (chosenId = event.currentTarget.value)}>
          {#each lists as option (option.id)}<option value={option.id}>{nameOf(option)}</option>{/each}
        </select>
      </label>
    {:else if list}
      <p class="font-semibold break-words">{nameOf(list)}</p>
    {/if}
    {#if note}<p class="hint">{note}</p>{/if}

    {#if list && list.tracks.length > 0}
      <p class="hint">
        {list.tracks.length === 1 ? '1 canción' : `${list.tracks.length} canciones`}{seconds > 0
          ? `, ${formatDuration(seconds)}`
          : ''}
      </p>
      <ol class="songs">
        {#each isWhole ? list.tracks : list.tracks.slice(0, SHORT) as track, index (index)}
          <li>
            <button type="button" aria-label="Poner {track.title}" onclick={() => playList(game, list, index)}>
              <Icon name="play" size={14} />
              <span class="min-w-0 flex-1 break-words">{track.title}</span>
              {#if track.duration_sec}<span class="hint data">{formatDuration(track.duration_sec)}</span>{/if}
            </button>
            <a class="hint" href={trackUrl(track)} target="_blank" rel="noopener noreferrer" aria-label="Abrir {track.title} en su página">
              Abrir
            </a>
          </li>
        {/each}
      </ol>
      {#if list.tracks.length > SHORT}
        <button type="button" class="w-fit py-1 font-semibold underline underline-offset-4" onclick={() => (isWhole = !isWhole)}>
          {isWhole ? 'Ver menos' : `Ver las ${list.tracks.length}`}
        </button>
      {/if}
    {:else if !list}
      <p>Todavía no tiene música. Podemos buscarla en YouTube o puedes hacer tu lista.</p>
    {/if}

    <div class="flex flex-wrap gap-2">
      {#if isPlaying}
        <button type="button" class="btn" onclick={() => player.close()}><Icon name="pause" size={18} />Quitar música</button>
      {:else if list && (list.tracks.length > 0 || list.spotify_url)}
        <button type="button" class="btn" onclick={() => playList(game, list)}><Icon name="music" size={18} />Poner música</button>
      {:else}
        <button type="button" class="btn" disabled={action.busy} onclick={discover}>
          <Icon name="music" size={18} />{action.busy ? 'Buscando…' : 'Buscar música'}
        </button>
      {/if}
      <button type="button" class="btn btn-quiet" onclick={() => (isEditing = true)}>
        {list?.source === 'mine' ? 'Cambiar mi lista' : 'Hacer mi lista'}
      </button>
    </div>
    {#if action.error}<p class="text-danger" role="alert">{action.error}</p>{/if}

    {#if links.length > 0}
      <ul class="flex flex-wrap gap-x-5 gap-y-1">
        {#each links as { label, href } (label)}
          <li>
            <a class="font-semibold underline underline-offset-4" {href} target="_blank" rel="noopener noreferrer">{label}</a>
          </li>
        {/each}
      </ul>
    {/if}
    {#if hasYoutube}
      <p class="hint">
        Vídeos de YouTube. Al ponerlos aceptas sus
        <a class="underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">condiciones</a>
        y la
        <a class="underline" href="https://www.google.com/policies/privacy" target="_blank" rel="noopener noreferrer">privacidad de Google</a>.
      </p>
    {/if}
  {/if}
</section>

<style>
  .songs li {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border-top: 1px solid var(--line);
  }

  .songs button {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    min-height: 2.75rem;
    padding-block: 0.375rem;
    text-align: left;
    cursor: pointer;
  }

  .songs a {
    display: grid;
    align-items: center;
    min-height: 2.75rem;
    text-decoration: underline;
  }
</style>
