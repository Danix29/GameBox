import * as z from 'zod/mini';
import { randomInt, type Random } from '../random.ts';

/** A coin is a die with two sides: 1 is heads. */
export const DICE_SIDES = [2, 3, 4, 6, 8, 10, 12, 20, 100] as const;
export const DICE_COUNT_MAX = 50;
export const DICE_MODIFIER_MAX = 999;
export const DICE_HISTORY_MAX = 30;
export const ROLL_MODES = ['normal', 'advantage', 'disadvantage'] as const;

export const diceSpecSchema = z.object({
  count: z.int().check(z.gte(1), z.lte(DICE_COUNT_MAX)),
  sides: z.literal(DICE_SIDES),
  modifier: z.int().check(z.gte(-DICE_MODIFIER_MAX), z.lte(DICE_MODIFIER_MAX)),
});
export const diceRollSchema = z.object({
  ...diceSpecSchema.shape,
  mode: z.enum(ROLL_MODES),
  /** Name of whoever rolled, in a shared room. */
  by: z.string().check(z.maxLength(40)),
  kept: z.array(z.int().check(z.gte(1), z.lte(100))).check(z.maxLength(DICE_COUNT_MAX)),
  /** The other set, with advantage or disadvantage. */
  dropped: z.array(z.int().check(z.gte(1), z.lte(100))).check(z.maxLength(DICE_COUNT_MAX)),
  total: z.int(),
});
export const diceStateSchema = z.object({ rolls: z.array(diceRollSchema).check(z.maxLength(DICE_HISTORY_MAX)) });

export type DiceSpec = z.infer<typeof diceSpecSchema>;
export type RollMode = (typeof ROLL_MODES)[number];
export type DiceRoll = z.infer<typeof diceRollSchema>;
export type DiceState = z.infer<typeof diceStateSchema>;

/** Reads "2d6+3", "d20" or "4D8 - 1". Null when it is not a roll that exists. */
export function parseDice(text: string): DiceSpec | null {
  const match = /^(\d{0,2})d(\d{1,3})(?:([+-])(\d{1,3}))?$/i.exec(text.replace(/\s+/g, ''));
  if (!match) return null;
  const [, count, sides, sign, modifier = '0'] = match;
  const spec = {
    count: Number(count || 1),
    sides: Number(sides),
    modifier: sign === '-' ? -Number(modifier) : Number(modifier),
  };
  return diceSpecSchema.safeParse(spec).data ?? null;
}

export function formatDice({ count, sides, modifier }: DiceSpec): string {
  const extra = modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : String(modifier);
  return `${count}d${sides}${extra}`;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Advantage rolls everything twice and keeps the better set; disadvantage, the worse one. */
export function rollDice(spec: DiceSpec, mode: RollMode, random: Random, by = ''): DiceRoll {
  const throwAll = () => Array.from({ length: spec.count }, () => 1 + randomInt(random, spec.sides));
  let kept = throwAll();
  let dropped: number[] = [];
  if (mode !== 'normal') {
    const other = throwAll();
    const isOtherBetter = sum(other) > sum(kept);
    const keepsOther = mode === 'advantage' ? isOtherBetter : !isOtherBetter;
    [kept, dropped] = keepsOther ? [other, kept] : [kept, other];
  }
  return { ...spec, mode, by, kept, dropped, total: sum(kept) + spec.modifier };
}

/** What those dice can give. O(1). */
export const diceRange = ({ count, sides, modifier }: DiceSpec) => ({
  min: count + modifier,
  max: count * sides + modifier,
  average: (count * (sides + 1)) / 2 + modifier,
});

/** How the rolls with exactly these dice went. Null when there are none. */
export function summarizeRolls(rolls: readonly DiceRoll[], spec: DiceSpec) {
  const totals = rolls
    .filter(({ count, sides, modifier }) => count === spec.count && sides === spec.sides && modifier === spec.modifier)
    .map(({ total }) => total);
  if (totals.length === 0) return null;
  return { rolls: totals.length, average: sum(totals) / totals.length, best: Math.max(...totals), worst: Math.min(...totals) };
}

/** Newest first and never longer than the limit. */
export const addRoll = ({ rolls }: DiceState, roll: DiceRoll): DiceState => ({
  rolls: [roll, ...rolls].slice(0, DICE_HISTORY_MAX),
});
