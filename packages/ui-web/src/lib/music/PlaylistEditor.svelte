<script lang="ts">
  import type { Group } from '@gamebox/core';
  import { VISIBILITIES } from '@gamebox/core/constants';
  import { PLAYLIST_TITLE_MAX, TRACK_TITLE_MAX, type GamePlaylist } from '@gamebox/core/music';
  import { untrack } from 'svelte';
  import { Action } from '../action.svelte.ts';
  import { loadGroups } from '../people.ts';
  import ConfirmDialog from '../components/ConfirmDialog.svelte';
  import Icon from '../components/Icon.svelte';
  import { VISIBILITY_LABELS } from '../labels.ts';
  import { session } from '../session.svelte.ts';
  import { PlaylistDraft } from './playlist-draft.svelte.ts';
  import type { MusicGame } from './player.svelte.ts';
  import { deletePlaylist, savePlaylist } from './playlists.ts';

  const {
    game,
    lists,
    from,
    onclose,
  }: {
    game: MusicGame;
    lists: readonly GamePlaylist[];
    /** The one on the screen. Someone else's is only a starting point. */
    from: GamePlaylist | null;
    onclose: (hasChanged: boolean) => void;
  } = $props();

  const draft = untrack(() => new PlaylistDraft(lists, from, session.profile?.privacy_default ?? 'friends'));
  let groups = $state.raw<readonly Group[]>([]);
  let text = $state('');
  let songName = $state('');
  let isDeleting = $state(false);
  const adding = new Action();
  const saving = new Action();

  // Without them the list is just mine.
  loadGroups().then((found) => (groups = found), () => undefined);

  const links = $derived([
    ...(draft.links.spotify_url ? [{ label: 'Lista de Spotify', clear: { spotify_url: null } }] : []),
    ...(draft.links.youtube_music_url ? [{ label: 'Lista de YouTube Music', clear: { youtube_music_url: null } }] : []),
    ...(draft.links.melodice_slug ? [{ label: 'Página de Melodice', clear: { melodice_slug: null } }] : []),
  ]);
  const isEmpty = $derived(draft.tracks.length === 0 && links.length === 0);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void adding.run(async () => {
      await draft.submit(text);
      if (!draft.results) text = '';
    });
  }
  function nameSong(event: SubmitEvent) {
    event.preventDefault();
    void adding.run(async () => {
      draft.nameSpotifyTrack(songName);
      songName = '';
    });
  }
  const save = () =>
    saving.run(async () => {
      await savePlaylist(draft.toInput(game.id));
      onclose(true);
    });
  async function remove() {
    if (draft.existing) await deletePlaylist(draft.existing.id);
    onclose(true);
  }
</script>

<div class="grid grid-cols-1 gap-5">
  <form class="grid gap-2" onsubmit={submit}>
    <label class="field">
      Busca una canción o pega un enlace
      <input class="input" bind:value={text} maxlength="300" autocomplete="off" autocapitalize="none" required />
      <span class="hint">Sirven los de YouTube, YouTube Music, Spotify y Melodice, también de listas enteras.</span>
    </label>
    <button class="btn justify-self-start" disabled={adding.busy}>{adding.busy ? 'Buscando…' : 'Buscar o añadir'}</button>
  </form>
  {#if draft.unnamed}
    <form class="grid gap-2" onsubmit={nameSong}>
      <label class="field">
        Cómo se llama la canción
        <input class="input" bind:value={songName} maxlength={TRACK_TITLE_MAX} autocomplete="off" required />
      </label>
      <button class="btn justify-self-start">Añadir canción</button>
    </form>
  {/if}
  <div class="empty:hidden" role="status">{#if draft.notice}<p class="font-semibold">{draft.notice}</p>{/if}</div>
  {#if adding.error}<p class="text-danger" role="alert">{adding.error}</p>{/if}

  {#if draft.results}
    <section class="grid gap-2" aria-label="Resultados">
      <ul class="rows">
        {#each draft.results.tracks as track (track.external_id)}
          <li>
            <span class="min-w-0 flex-1 break-words">
              {track.title}
              <span class="hint block">{track.channel_or_artist}</span>
            </span>
            <button type="button" class="btn btn-quiet" disabled={draft.has(track)} aria-label="Añadir {track.title}" onclick={() => draft.add(track)}>
              {draft.has(track) ? 'Añadida' : 'Añadir'}
            </button>
          </li>
        {/each}
      </ul>
      {#if draft.results.playlists.length > 0}
        <h4 class="font-semibold">Listas de Spotify</h4>
        <ul class="rows">
          {#each draft.results.playlists as { title, owner, url } (url)}
            <li>
              <span class="min-w-0 flex-1 break-words">{title}<span class="hint block">{owner}</span></span>
              <button type="button" class="btn btn-quiet" aria-label="Usar {title}" onclick={() => draft.setLinks({ spotify_url: url })}>
                Usar
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  <section class="grid gap-2">
    <h4 class="font-semibold">Tu lista</h4>
    {#if isEmpty}<p class="text-muted">Está vacía.</p>{/if}
    <ol class="rows">
      {#each draft.tracks as track, index (`${track.provider} ${track.external_id}`)}
        <li>
          <span class="min-w-0 flex-1 break-words">{track.title}</span>
          <span class="flex flex-none">
            <button type="button" class="tool" disabled={index === 0} aria-label="Subir {track.title}" onclick={() => draft.move(index, -1)}>
              <Icon name="up" size={18} />
            </button>
            <button
              type="button"
              class="tool"
              disabled={index === draft.tracks.length - 1}
              aria-label="Bajar {track.title}"
              onclick={() => draft.move(index, 1)}
            >
              <Icon name="down" size={18} />
            </button>
            <button type="button" class="tool" aria-label="Quitar {track.title}" onclick={() => draft.remove(index)}>
              <Icon name="close" size={16} />
            </button>
          </span>
        </li>
      {/each}
      {#each links as { label, clear } (label)}
        <li>
          <span class="flex-1">{label}</span>
          <button type="button" class="tool" aria-label="Quitar {label}" onclick={() => (draft.links = { ...draft.links, ...clear })}>
            <Icon name="close" size={16} />
          </button>
        </li>
      {/each}
    </ol>
  </section>

  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <label class="field">
      Nombre de la lista
      <input class="input" bind:value={draft.title} maxlength={PLAYLIST_TITLE_MAX} autocomplete="off" />
    </label>
    {#if groups.length > 0}
      <label class="field">
        De quién es
        <select class="input" value={draft.groupId} onchange={(event) => draft.setOwner(event.currentTarget.value)}>
          <option value="">Mía</option>
          {#each groups as group (group.id)}<option value={group.id}>De {group.name}</option>{/each}
        </select>
      </label>
    {/if}
    {#if !draft.groupId}
      <label class="field">
        Quién puede verla
        <select class="input" bind:value={draft.visibility}>
          {#each VISIBILITIES as value (value)}<option {value}>{VISIBILITY_LABELS[value]}</option>{/each}
        </select>
      </label>
    {/if}
  </div>

  {#if saving.error}<p class="text-danger" role="alert">{saving.error}</p>{/if}
  <div class="flex flex-wrap gap-2">
    <button type="button" class="btn" disabled={saving.busy || isEmpty} onclick={save}>Guardar lista</button>
    <button type="button" class="btn btn-quiet" onclick={() => onclose(false)}>Cancelar</button>
    {#if draft.existing}
      <button type="button" class="btn btn-quiet" disabled={saving.busy} onclick={() => (isDeleting = true)}>Borrar lista</button>
    {/if}
  </div>
</div>

{#if isDeleting}
  <ConfirmDialog
    title="¿Borrar esta lista?"
    body={draft.groupId ? 'Dejará de verla todo el grupo.' : 'No se puede recuperar.'}
    confirmLabel="Borrar lista"
    onconfirm={remove}
    onclose={() => (isDeleting = false)}
  />
{/if}

<style>
  .rows li {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 3.25rem;
    padding-block: 0.375rem;
    border-top: 1px solid var(--line);
  }

  .tool {
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    cursor: pointer;
  }

  .tool:disabled {
    opacity: 0.3;
    cursor: default;
  }
</style>
