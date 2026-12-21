import type { Game, GameTranslation } from '@gamebox/core';
import { db } from '../../lib/db.ts';
import { saveTranslation } from '../../lib/library-api.ts';
import { hasProxy, translate } from '../../lib/proxy.ts';

export interface Description {
  text: string;
  isOriginal: boolean;
}

/** The Spanish text if there is one, otherwise the original. */
export function pickDescription(translations: readonly GameTranslation[]): Description | null {
  const spanish = translations.find(({ lang }) => lang === 'es')?.description;
  if (spanish) return { text: spanish, isOriginal: false };
  const original = translations.find(({ lang }) => lang === 'en')?.description;
  return original ? { text: original, isOriginal: true } : null;
}

const running = new Map<string, Promise<string | null>>();

async function translateAndShare(gameId: string, original: GameTranslation): Promise<string | null> {
  const { description, source_hash: sourceHash } = original;
  if (!description || !sourceHash) return null;
  const text = await translate(description);
  // Shared with everyone, so each description spends the monthly quota only once.
  await saveTranslation(gameId, text, sourceHash);
  if (await db.games.get(gameId)) {
    await db.game_translations.put({
      game_id: gameId,
      lang: 'es',
      description: text,
      quick_rules_md: null,
      source_hash: sourceHash,
      translated_at: new Date().toISOString(),
    });
  }
  return text;
}

/** Translates once per game, or returns null when there is nothing to do or no way to do it. */
export function translateDescription(
  game: Pick<Game, 'id'>,
  translations: readonly GameTranslation[],
): Promise<string | null> {
  const original = translations.find(({ lang }) => lang === 'en');
  if (!original || pickDescription(translations)?.isOriginal !== true || !hasProxy() || !navigator.onLine) {
    return Promise.resolve(null);
  }
  const current = running.get(game.id) ?? translateAndShare(game.id, original);
  running.set(game.id, current);
  current.catch(() => running.delete(game.id));
  return current;
}
