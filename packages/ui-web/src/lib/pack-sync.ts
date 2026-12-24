import { packInputSchema, partyPackSchema, type PackInput } from '@gamebox/core/party/packs';
import * as z from 'zod/mini';
import type { GameBoxDatabase, PackRow } from './db.ts';
import { isNetworkError } from './errors.ts';
import { check, rpc } from './supabase.ts';
import { replaceRows, unsentPacks } from './table-writes.ts';

export interface PackRemote {
  list: () => Promise<z.infer<typeof partyPackSchema>[]>;
  save: (pack: PackInput) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}
const REMOTE: PackRemote = {
  list: async () => z.array(partyPackSchema).parse(await rpc('list_party_packs')),
  save: (pack) =>
    rpc('save_party_pack', {
      payload: check(packInputSchema, pack, 'Revisa las palabras: alguna está vacía, es muy larga o le falta su lista.'),
    }),
  remove: (id) => rpc('delete_party_pack', { pack_id: id }),
};

const toInput = ({ id, game_type, title, age_tier, words, owner_group_id, visibility }: PackRow): PackInput => ({
  id, game_type, title, age_tier, words, owner_group_id, visibility,
});

export const storePack = (database: GameBoxDatabase, pack: PackInput) =>
  database.party_packs.put({
    ...pack, is_mine: true, owner_name: null, updated_at: new Date().toISOString(), state: 'to_save',
  });

/** Someone else's pack is never here to delete. Without an account there is nobody to tell. */
export const dropPack = (database: GameBoxDatabase, id: string, hasAccount: boolean) =>
  hasAccount
    ? database.party_packs.update(id, { state: 'to_delete' })
    : database.party_packs.delete(id);

/** Sends what was made here and brings the rest. Returns the reason of the last refusal, if any. */
export async function syncPacks(database: GameBoxDatabase, remote: PackRemote = REMOTE): Promise<unknown> {
  let refusal: unknown = null;
  for (const row of await unsentPacks(database)) {
    try {
      if (row.state === 'to_delete') await remote.remove(row.id);
      else await remote.save(toInput(row));
    } catch (error) {
      if (isNetworkError(error)) throw error;
      // A pack that is already gone needs no deleting. One that is refused stays here, to fix it.
      if (row.state === 'to_save') {
        refusal = error;
        continue;
      }
    }
    await database.transaction('rw', database.party_packs, async () => {
      const now = await database.party_packs.get(row.id);
      if (row.state === 'to_delete') await database.party_packs.delete(row.id);
      // Edited again while it was on its way.
      else if (now?.updated_at === row.updated_at) await database.party_packs.update(row.id, { state: 'synced' });
    });
  }
  const packs = await remote.list();
  await database.transaction('rw', database.party_packs, async () => {
    const known = await database.party_packs.toArray();
    const waiting = new Set(known.filter(({ state }) => state !== 'synced').map(({ id }) => id));
    await replaceRows(
      database.party_packs,
      known.filter(({ state }) => state === 'synced'),
      packs.filter(({ id }) => !waiting.has(id)).map((pack) => ({ ...pack, state: 'synced' as const })),
    );
  });
  return refusal;
}
