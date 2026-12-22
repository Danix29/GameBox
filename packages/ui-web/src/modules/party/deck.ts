import type { BuiltinSlug } from '@gamebox/core/constants';
import type { PackCard } from '@gamebox/core/party/types';
import { UserError } from '../../lib/errors.ts';
import type { PackRow } from '../../lib/db.ts';
import { loadBuiltinPack } from './builtin.ts';
import { listPacksFor, withinReach, type Choices, type Company } from './choices.ts';

/** The cards of what was chosen. A pack that is gone, or not allowed now, gives way to the words of the app. */
export async function loadCards(
  game: BuiltinSlug,
  wanted: Choices,
  rows: readonly PackRow[],
  company: Company,
): Promise<readonly PackCard[]> {
  const { tier, packId } = withinReach(wanted, company);
  const own = listPacksFor(rows, game, tier, company).find(({ id }) => id === packId);
  if (own) return own.words;
  try {
    return await loadBuiltinPack(game, tier);
  } catch (error) {
    console.error(error);
    throw new UserError('No se han podido cargar las palabras. Conéctate una vez y después funcionarán sin conexión.');
  }
}
