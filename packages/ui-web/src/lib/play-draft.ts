import { playedGameSchema, type Game, type PlayedGame } from '@gamebox/core';
import { z } from 'zod';
import { readSnapshot, writeSnapshot } from './cache.ts';
import { db } from './db.ts';

const DRAFT_KEY = 'play-draft';

/** What a match already knows about itself when it is written down from another section. */
const playDraftSchema = z.object({
  game: playedGameSchema.nullable(),
  groupId: z.string().nullable(),
  /** Everyone, me included. Null means just me. */
  players: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        isGuest: z.boolean(),
        /** From the score sheet, when the match was counted there. */
        result: z.object({ rank: z.number().int().min(1), score: z.number() }).optional(),
      }),
    )
    .nullable(),
});
export type PlayDraft = z.infer<typeof playDraftSchema>;

export const toPlayedGame = ({
  id,
  title,
  kind,
  cover_url,
  weight,
  motivations,
}: Pick<Game, keyof PlayedGame>): PlayedGame => ({
  id,
  title,
  kind,
  cover_url,
  weight,
  motivations: [...motivations],
});

/** Opens the form with everything filled in. Sections do not know each other: they meet here. */
export async function openPlayForm(draft: Partial<PlayDraft>): Promise<void> {
  await writeSnapshot(DRAFT_KEY, { game: null, groupId: null, players: null, ...draft });
  location.hash = '#/partidas?ver=nueva';
}

/** Only once: opening the form again later starts from scratch. */
export async function takePlayDraft(): Promise<PlayDraft | null> {
  const draft = await readSnapshot(DRAFT_KEY, playDraftSchema);
  if (draft) await db.snapshots.delete(DRAFT_KEY);
  return draft ?? null;
}
