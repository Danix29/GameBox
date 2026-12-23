import {
  addTracks,
  moveTrack,
  parseMusicLink,
  PLAYLIST_TITLE_MAX,
  removeTrack,
  TRACKS_MAX,
  trackSchema,
  type GamePlaylist,
  type MusicSearchResult,
  type Track,
} from '@gamebox/core/music';
import type { Visibility } from '@gamebox/core/constants';
import { UserError } from '../errors.ts';
import { describeVideo, ProxyFailure, searchMusic } from '../proxy.ts';
import type { PlaylistInput } from './playlists.ts';

export interface MusicSearch {
  search: typeof searchMusic;
  describe: typeof describeVideo;
}

type Links = Pick<PlaylistInput, 'spotify_url' | 'youtube_music_url' | 'melodice_slug'>;

/** A list while it is being changed. */
export class PlaylistDraft {
  title = $state('');
  groupId = $state('');
  visibility = $state<Visibility>('friends');
  tracks = $state.raw<readonly Track[]>([]);
  links = $state.raw<Links>({ spotify_url: null, youtube_music_url: null, melodice_slug: null });
  results = $state.raw<MusicSearchResult | null>(null);
  notice = $state('');
  /** Spotify does not tell us the name of a song, so the person writes it. */
  unnamed = $state.raw<string | null>(null);

  constructor(
    private readonly lists: readonly GamePlaylist[],
    from: GamePlaylist | null,
    visibility: Visibility,
    private readonly services: MusicSearch = { search: searchMusic, describe: describeVideo },
  ) {
    this.visibility = visibility;
    if (from) this.#copy(from);
    this.groupId = from?.source === 'group' ? (from.owner_group_id ?? '') : '';
  }

  /** The one that saving will replace. */
  get existing(): GamePlaylist | null {
    return (
      this.lists.find(({ source, owner_group_id }) =>
        this.groupId ? owner_group_id === this.groupId : source === 'mine',
      ) ?? null
    );
  }

  /** Another owner has its own list: change that one instead of writing over it. */
  setOwner(groupId: string): void {
    this.groupId = groupId;
    if (this.existing) this.#copy(this.existing);
  }

  #copy(list: GamePlaylist): void {
    // The name of a list that belongs to someone else says who that is.
    this.title = list.source === 'mine' || list.source === 'group' ? (list.title ?? '') : '';
    if (list.source === 'mine') this.visibility = list.visibility;
    this.tracks = list.tracks;
    const { spotify_url, youtube_music_url, melodice_slug } = list;
    this.links = { spotify_url, youtube_music_url, melodice_slug };
  }

  /** One field for everything: the name of a song or a link of any of the four services. */
  async submit(text: string): Promise<void> {
    this.notice = '';
    this.results = null;
    this.unnamed = null;
    const link = parseMusicLink(text);
    if (!link) {
      if (/^\s*[a-z][a-z0-9+.-]*:/i.test(text) && !/\s/.test(text.trim())) {
        throw new UserError('Solo sirven enlaces de YouTube, YouTube Music, Spotify y Melodice.');
      }
      this.results = await this.services.search({ q: text, kind: 'any' });
      if (this.results.tracks.length === 0 && this.results.playlists.length === 0) {
        throw new UserError('No hay resultados. Prueba con otras palabras.');
      }
      return;
    }
    switch (link.type) {
      case 'melodice':
        return this.setLinks({ melodice_slug: link.slug });
      case 'list':
        return this.setLinks(link.service === 'spotify' ? { spotify_url: link.url } : { youtube_music_url: link.url });
      case 'track':
        if (link.provider === 'spotify') this.unnamed = link.externalId;
        else this.add({ ...(await this.#describe(link.externalId)), provider: link.provider });
    }
  }

  async #describe(id: string): Promise<Track> {
    try {
      const [track] = (await this.services.describe(id)).tracks;
      if (track) return track;
    } catch (error) {
      // Without the search service the list can still be made with links.
      if (!(error instanceof ProxyFailure && error.code === 'PROVIDER_NOT_CONFIGURED')) throw error;
      return { provider: 'youtube', external_id: id, title: 'Vídeo de YouTube', channel_or_artist: null, duration_sec: null };
    }
    throw new UserError('Ese vídeo no existe o no se deja reproducir fuera de YouTube.');
  }

  setLinks(links: Partial<Links>): void {
    this.links = { ...this.links, ...links };
    this.notice = 'Enlace guardado en la lista.';
  }

  nameSpotifyTrack(title: string): void {
    const track = trackSchema.safeParse({
      provider: 'spotify', external_id: this.unnamed, title, channel_or_artist: null, duration_sec: null,
    }).data;
    if (!track) throw new UserError('Escribe el nombre de la canción.');
    this.unnamed = null;
    this.add(track);
  }

  has(track: Track): boolean {
    return addTracks(this.tracks, [track]).length === this.tracks.length;
  }
  add(track: Track): void {
    const isFull = this.tracks.length >= TRACKS_MAX;
    const isRepeated = !isFull && this.has(track);
    this.tracks = addTracks(this.tracks, [track]);
    this.notice = isFull ? `Caben ${TRACKS_MAX} canciones.` : isRepeated ? 'Ya estaba en la lista.' : 'Añadida al final.';
  }
  move(index: number, step: 1 | -1): void {
    this.tracks = moveTrack(this.tracks, index, index + step);
  }
  remove(index: number): void {
    this.tracks = removeTrack(this.tracks, index);
  }

  toInput(gameId: string): PlaylistInput {
    return {
      game_id: gameId,
      owner_group_id: this.groupId || null,
      visibility: this.groupId ? 'group' : this.visibility,
      title: this.title.trim().slice(0, PLAYLIST_TITLE_MAX) || null,
      ...this.links,
      tracks: [...this.tracks],
    };
  }
}
