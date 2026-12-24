import {
  libraryDeltaSchema,
  profileLibrarySchema,
  pushResultSchema,
  UPSERT_BATCH_MAX,
  type CrossplayEntry,
  type ExternalGame,
  type ProfileLibrary,
} from '@gamebox/core';
import * as z from 'zod/mini';
import { networkFirst } from './cache.ts';
import type { LibraryRemote } from './library-db.ts';
import { rpc, supabase, unwrap } from './supabase.ts';

const BUCKET = 'manual-covers';
const LIST_PAGE = 100;
const covers = async () => (await supabase().storage()).from(BUCKET);
const fileName = (path: string) => path.slice(BUCKET.length + 1);

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === '409';

export const libraryRemote: LibraryRemote = {
  push: async (games, items) =>
    pushResultSchema.parse(await rpc('push_library_changes', { games, items })),
  pull: async (since) => libraryDeltaSchema.parse(await rpc('get_library_delta', { since })),
  async uploadCover(path, blob) {
    const { error } = await (await covers()).upload(fileName(path), blob, {
      contentType: 'image/webp',
      cacheControl: '31536000',
    });
    // Already there: a previous attempt finished but its answer never arrived.
    if (error && !isDuplicate(error)) throw error;
  },
  async deleteCover(path) {
    await unwrap((await covers()).remove([fileName(path)]));
  },
};

export async function downloadCover(path: string): Promise<Blob> {
  const { data, error } = await (await covers()).download(fileName(path));
  if (error) throw error;
  return data;
}

export async function deleteAllCovers(profileId: string): Promise<void> {
  const bucket = await covers();
  for (;;) {
    const { data, error } = await bucket.list(profileId, { limit: LIST_PAGE });
    if (error) throw error;
    if (data.length === 0) return;
    const removed = await bucket.remove(data.map((file) => `${profileId}/${file.name}`));
    if (removed.error) throw removed.error;
    // Nothing removed means nothing ever will be; do not spin.
    if (removed.data.length === 0) return;
  }
}

export type GameToSave = Omit<ExternalGame, 'parents'> & { parent_game_id: string | null };

/** Finds or creates shared games by their external ids. Same order as the input. */
export async function upsertGames(
  games: readonly GameToSave[],
  onprogress: (done: number) => void = () => undefined,
): Promise<string[]> {
  const ids: string[] = [];
  for (let start = 0; start < games.length; start += UPSERT_BATCH_MAX) {
    const batch = games.slice(start, start + UPSERT_BATCH_MAX);
    const saved = z.array(z.uuid()).check(z.length(batch.length))
    .parse(await rpc('upsert_canonical_games', { games: batch }));
    ids.push(...saved);
    onprogress(ids.length);
  }
  return ids;
}

export const listProfileLibrary = (profileId: string): Promise<ProfileLibrary> =>
  networkFirst(`library:${profileId}`, profileLibrarySchema, () =>
    rpc('list_profile_library', { target_profile_id: profileId }),
  );

export const saveTranslation = (gameId: string, text: string, sourceHash: string) =>
  rpc('save_game_translation', {
    target_game_id: gameId,
    translated_description: text,
    original_hash: sourceHash,
  });

export const setCrossplay = (gameId: string, entries: readonly Omit<CrossplayEntry, 'game_id'>[]) =>
  rpc('set_crossplay_matrix', { target_game_id: gameId, entries });
