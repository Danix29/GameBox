import * as z from 'zod/mini';
import { expenseSchema, personRefSchema } from './expenses.ts';
import { tournamentSchema } from './tournament.ts';

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });
export const POLL_OPTIONS_MAX = 12;
export const BRING_ITEMS_MAX = 60;
export const POLL_TOPICS = ['date', 'food', 'place', 'other'] as const;

export const pollOptionSchema = z.object({
  id: z.string().check(z.regex(/^o\d{1,2}$/)),
  text: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
});
export const pollSchema = z.object({
  id: idSchema,
  question: z.string().check(z.trim(), z.minLength(1), z.maxLength(120)),
  topic: z.enum(POLL_TOPICS),
  options: z.array(pollOptionSchema).check(z.minLength(2), z.maxLength(POLL_OPTIONS_MAX), z.refine((options) => new Set(options.map(({ id }) => id)).size === options.length)),
  is_multiple: z.boolean(),
  closed_at: z.nullable(timestampSchema),
  votes: z.array(z.object({ voter: personRefSchema, option_ids: z.array(z.string()).check(z.maxLength(POLL_OPTIONS_MAX)) })),
});
export type Poll = z.infer<typeof pollSchema>;
/** What its author writes. The rest comes from the server. */
export const pollDraftSchema = z.omit(pollSchema, { votes: true, closed_at: true });

export const bringItemSchema = z.object({
  id: idSchema,
  text: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
  assigned_to: z.nullable(personRefSchema),
  is_done: z.boolean(),
});
export const bringListSchema = z.object({
  id: idSchema,
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
  items: z.array(bringItemSchema).check(z.maxLength(BRING_ITEMS_MAX)),
});
export type BringItem = z.infer<typeof bringItemSchema>;
export type BringList = z.infer<typeof bringListSchema>;

/** What the server adds to each one. */
const metaShape = {
  created_by: z.nullable(idSchema),
  /** Whoever made it, or who runs the group. */
  can_manage: z.boolean(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
};
const withMeta = <T extends z.ZodMiniType>(schema: T) => z.intersection(z.object(metaShape), schema);

/** Result of get_hangouts(). */
export const hangoutsSchema = z.object({
  expenses: z.array(withMeta(expenseSchema)),
  tournaments: z.array(withMeta(tournamentSchema)),
  polls: z.array(withMeta(pollSchema)),
  lists: z.array(withMeta(bringListSchema)),
});
export type Hangouts = z.infer<typeof hangoutsSchema>;

/** Result of push_hangout_changes(), in the order of the changes. */
export const hangoutResultsSchema = z.array(
  z.object({ status: z.enum(['ok', 'rejected']), reason: z.nullable(z.string()) }),
);

export interface PollResult {
  option: Poll['options'][number];
  count: number;
  names: string[];
  isWinner: boolean;
}

/** In the order of the options. With a tie, all of them win. O(votes). */
export function countPoll({ options, votes }: Poll): PollResult[] {
  const results = options.map((option) => {
    const names = votes.filter((vote) => vote.option_ids.includes(option.id)).map((vote) => vote.voter.name);
    return { option, count: names.length, names, isWinner: false };
  });
  const most = Math.max(...results.map(({ count }) => count));
  return results.map((result) => ({ ...result, isWinner: most > 0 && result.count === most }));
}

/** One option replaces the previous one; with several allowed, each tap adds or removes. */
export const toggleVote = (chosen: readonly string[], optionId: string, isMultiple: boolean): string[] => {
  if (chosen.includes(optionId)) return chosen.filter((id) => id !== optionId);
  return isMultiple ? [...chosen, optionId] : [optionId];
};
