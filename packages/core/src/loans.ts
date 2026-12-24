import * as z from 'zod/mini';
import { playedGameSchema } from './play-sessions.ts';

export const BORROW_STATUSES = [
  'requested',
  'approved',
  'rejected',
  'handed_over',
  'returned',
  'cancelled',
] as const;
export const borrowStatusSchema = z.enum(BORROW_STATUSES);
export const BORROW_NOTES_MAX = 500;

export const borrowRequestSchema = z.object({
  id: z.uuid(),
  library_item_id: z.uuid(),
  lender_profile_id: z.nullable(z.uuid()),
  lender_group_id: z.nullable(z.uuid()),
  requester_profile_id: z.uuid(),
  status: borrowStatusSchema,
  due_date: z.nullable(z.iso.date()),
  notes: z.nullable(z.string()),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
  is_lender: z.boolean(),
  requester_name: z.string(),
  lender_name: z.string(),
  game: z.nullable(z.pick(playedGameSchema, { id: true, title: true, kind: true, cover_url: true })),
});

export type BorrowStatus = z.infer<typeof borrowStatusSchema>;
export type BorrowRequest = z.infer<typeof borrowRequestSchema>;

const LENDER_STEPS: Partial<Record<BorrowStatus, readonly BorrowStatus[]>> = {
  requested: ['approved', 'rejected'],
  approved: ['handed_over', 'cancelled'],
  handed_over: ['returned'],
};
const BORROWER_STEPS: Partial<Record<BorrowStatus, readonly BorrowStatus[]>> = {
  requested: ['cancelled'],
  approved: ['cancelled'],
};

/** What I can do next, main step first. Mirrors transition_borrow_request(). */
export const nextBorrowSteps = ({
  status,
  is_lender,
}: Pick<BorrowRequest, 'status' | 'is_lender'>): readonly BorrowStatus[] =>
  (is_lender ? LENDER_STEPS : BORROWER_STEPS)[status] ?? [];

export const isOpenBorrow = ({ status }: Pick<BorrowRequest, 'status'>): boolean =>
  status === 'requested' || status === 'approved' || status === 'handed_over';

/** Whether an item can be asked for. Mirrors request_borrow(). */
export const LENDABLE_STATUSES = [
  'installed',
  'owned_digital',
  'owned_physical',
  'backlog',
  'playing',
  'completed',
] as const;
export const isLendable = (item: {
  status: string;
  deleted_at: string | null;
}): boolean =>
  item.deleted_at === null && LENDABLE_STATUSES.some((status) => status === item.status);

/** Days until it is due; negative when it is late. Both are calendar days (YYYY-MM-DD). */
export const daysUntilDue = (dueDate: string, today: string): number =>
  Math.round((Date.parse(dueDate) - Date.parse(today)) / 86_400_000);
