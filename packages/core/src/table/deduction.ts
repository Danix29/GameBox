import { z } from 'zod';

export const DEDUCTION_MARKS = ['', 'no', 'yes', 'maybe'] as const;
export type DeductionMark = (typeof DEDUCTION_MARKS)[number];
const labelSchema = z.string().max(40);

export const deductionSheetSchema = z.object({
  text: z.string().max(5000),
  rows: z.array(labelSchema).max(60),
  columns: z.array(labelSchema).max(12),
  /** "row:column" for what has been marked. */
  marks: z.record(z.string().regex(/^\d{1,2}:\d{1,2}$/), z.enum(DEDUCTION_MARKS)),
});
export type DeductionSheet = z.infer<typeof deductionSheetSchema>;

export const markOf = (sheet: DeductionSheet, row: number, column: number): DeductionMark =>
  sheet.marks[`${row}:${column}`] ?? '';

/** Each tap moves to the next mark: nothing, no, yes, maybe. */
export function cycleMark(sheet: DeductionSheet, row: number, column: number): DeductionSheet {
  const index = DEDUCTION_MARKS.indexOf(markOf(sheet, row, column));
  const next = DEDUCTION_MARKS[(index + 1) % DEDUCTION_MARKS.length] as DeductionMark;
  return { ...sheet, marks: { ...sheet.marks, [`${row}:${column}`]: next } };
}

/** A new line starts blank, whatever was marked in the one that used to be there. */
export function addDeductionLine(sheet: DeductionSheet, side: 'rows' | 'columns', label: string): DeductionSheet {
  const place = String(sheet[side].length);
  const marks = Object.entries(sheet.marks).filter(([key]) => key.split(':')[side === 'rows' ? 0 : 1] !== place);
  return { ...sheet, [side]: [...sheet[side], label], marks: Object.fromEntries(marks) };
}
