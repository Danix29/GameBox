import {
  gamePlaylistSchema,
  pickPlaylist,
  type GamePlaylist,
  type MusicSearchResult,
  type Track,
} from '@gamebox/core/music';
import type { Visibility } from '@gamebox/core/constants';
import * as z from 'zod/mini';
import { networkFirst } from '../cache.ts';
import { UserError } from '../errors.ts';
import { searchMusic } from '../proxy.ts';
import { rpc } from '../supabase.ts';
import { player, type MusicGame } from './player.svelte.ts';

export interface PlaylistInput {
  game_id: string;
  owner_group_id: string | null;
  visibility: Visibility;
  title: string | null;
  spotify_url: string | null;
  youtube_music_url: string | null;
  melodice_slug: string | null;
  tracks: Track[];
}

export const listPlaylists = (gameId: string): Promise<GamePlaylist[]> =>
  networkFirst(`playlists:${gameId}`, z.array(gamePlaylistSchema), () =>
    rpc('get_game_playlists', { target_game_id: gameId }),
  );

export const savePlaylist = (input: PlaylistInput) => rpc('save_game_playlist', { payload: input });
export const deletePlaylist = (id: string) => rpc('delete_game_playlist', { playlist_id: id });

/** Looks for music and leaves it for everybody, so that the next person spends no search. */
export async function discoverMusic(game: MusicGame): Promise<MusicSearchResult> {
  const [mood] = game.motivations;
  const found = await searchMusic({ q: game.title, kind: game.kind, ...(mood && { mood }) });
  if (found.tracks.length === 0) {
    throw new UserError('No hemos encontrado música para este juego. Puedes hacer una lista desde su ficha.');
  }
  await rpc('cache_default_playlist', { target_game_id: game.id, tracks: found.tracks }).catch((error: unknown) => {
    // It sounds all the same: only the others miss it.
    console.warn('The music was not shared', error);
  });
  return found;
}

export function playList(game: MusicGame, list: Pick<GamePlaylist, 'tracks' | 'spotify_url'>, index = 0): void {
  if (list.tracks.length > 0) player.play(game, list.tracks, index);
  else if (list.spotify_url) player.playSpotify(game, list.spotify_url);
}

/** Someone's list if there is one, and otherwise what YouTube has. */
export async function startMusic(game: MusicGame): Promise<void> {
  const chosen = pickPlaylist(await listPlaylists(game.id));
  if (chosen) playList(game, chosen);
  else player.play(game, (await discoverMusic(game)).tracks);
}
