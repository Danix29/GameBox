import type { BuiltinSlug } from '@gamebox/core/constants';
import { readBuiltinPack, type BuiltinPack } from '@gamebox/core/party/packs';
import type { PackCard, PackTier } from '@gamebox/core/party/types';

/** Each dictionary is its own download, and only when someone plays that game. */
const DICTIONARIES: Readonly<Record<BuiltinSlug, () => Promise<{ PACK: BuiltinPack }>>> = {
  impostor: () => import('@gamebox/core/party/packs/impostor'),
  tabu: () => import('@gamebox/core/party/packs/tabu'),
  pictionary: () => import('@gamebox/core/party/packs/pictionary'),
  mimica: () => import('@gamebox/core/party/packs/mimica'),
  quien_soy: () => import('@gamebox/core/party/packs/quien_soy'),
  espia: () => import('@gamebox/core/party/packs/espia'),
  hombres_lobo: () => import('@gamebox/core/party/packs/hombres_lobo'),
  codenames: () => import('@gamebox/core/party/packs/codenames'),
};

export const loadBuiltinPack = async (game: BuiltinSlug, tier: PackTier): Promise<PackCard[]> =>
  readBuiltinPack(game, (await DICTIONARIES[game]()).PACK, tier);
