import { z } from 'zod';
import { gameKindSchema } from './catalog.ts';

export const ACHIEVEMENT_METRICS = [
  'total_plays',
  'board_plays',
  'video_plays',
  'game_plays',
  'game_wins',
  'coop_wins',
  'coop_win_streak',
  'win_streak',
  'unique_games_played',
  'unique_video_games_played',
  'backlog_rescued',
  'heavy_game_played',
  'long_session_played',
  'lends_completed',
  'tinder_matches',
  'distinct_motivations',
  'knows_rules_count',
  'board_games_owned',
  'video_platforms',
] as const;
export const ACHIEVEMENT_OPERATORS = ['>=', '==', '<='] as const;
export const ACHIEVEMENT_SCOPES = ['global', 'board', 'video', 'game_specific'] as const;
export const ACHIEVEMENT_TIERS = ['bronze', 'silver', 'gold', 'platinum'] as const;
export const RULE_DEPTH_MAX = 3;
export const RULE_CHILDREN_MAX = 5;

export const achievementMetricSchema = z.enum(ACHIEVEMENT_METRICS);
export const achievementOperatorSchema = z.enum(ACHIEVEMENT_OPERATORS);

export interface AchievementCondition {
  metric: AchievementMetric;
  op: AchievementOperator;
  value: number;
}
/** Data, never code: a tree of comparisons with nothing to execute. */
export type AchievementRule =
  | AchievementCondition
  | { all: AchievementRule[] }
  | { any: AchievementRule[] };

const conditionSchema = z.strictObject({
  metric: achievementMetricSchema,
  op: achievementOperatorSchema,
  value: z.number().int().min(0).max(999_999),
});

const ruleSchemaOfDepth = (depth: number): z.ZodType<AchievementRule> => {
  if (depth === RULE_DEPTH_MAX) return conditionSchema;
  const children = z.array(ruleSchemaOfDepth(depth + 1)).min(1).max(RULE_CHILDREN_MAX);
  return z.union([
    conditionSchema,
    z.strictObject({ all: children }),
    z.strictObject({ any: children }),
  ]);
};

/** Mirrors private.is_achievement_rule(). */
export const achievementRuleSchema = ruleSchemaOfDepth(1);

export const achievementMetricsSchema = z.record(achievementMetricSchema, z.number().int().min(0));

export const achievementSchema = z.object({
  id: z.uuid(),
  slug: z.string().nullable(),
  scope: z.enum(ACHIEVEMENT_SCOPES),
  game_id: z.uuid().nullable(),
  group_id: z.uuid().nullable(),
  title: z.string(),
  description: z.string(),
  icon: z.string(),
  tier: z.enum(ACHIEVEMENT_TIERS),
  rule_json: achievementRuleSchema,
  is_builtin: z.boolean(),
  is_mine: z.boolean(),
  game_title: z.string().nullable(),
  game_kind: gameKindSchema.nullable(),
  group_name: z.string().nullable(),
  /** The figures of its own game or group. Null when it uses the general ones. */
  metrics: achievementMetricsSchema.nullable(),
});

/** What create_achievement() accepts: always tied to a game or to a group. */
export const achievementInputSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(60),
    description: z.string().trim().min(1).max(200),
    icon: z.string().trim().min(1).max(16),
    tier: z.enum(ACHIEVEMENT_TIERS),
    game_id: z.uuid().nullable(),
    group_id: z.uuid().nullable(),
    rule_json: achievementRuleSchema,
  })
  .refine(({ game_id, group_id }) => game_id !== null || group_id !== null, { path: ['game_id'] });

export type AchievementMetric = (typeof ACHIEVEMENT_METRICS)[number];
export type AchievementOperator = (typeof ACHIEVEMENT_OPERATORS)[number];
export type AchievementScope = (typeof ACHIEVEMENT_SCOPES)[number];
export type AchievementTier = (typeof ACHIEVEMENT_TIERS)[number];
export type AchievementMetrics = z.infer<typeof achievementMetricsSchema>;
export type Achievement = z.infer<typeof achievementSchema>;
export type AchievementInput = z.infer<typeof achievementInputSchema>;

export interface AchievementToEvaluate {
  id: string;
  rule: AchievementRule;
  /** Replaces the general figures. */
  metrics?: Partial<AchievementMetrics> | null;
}

export interface AchievementContext {
  metrics: Partial<AchievementMetrics>;
  /** Already won: they are never lost or won again. */
  unlockedIds: ReadonlySet<string>;
}

export interface AchievementProgress {
  current: number;
  target: number;
  /** From 0 to 100. Only something fulfilled reaches 100. */
  percent: number;
}

export interface AchievementEvaluation {
  /** Fulfilled and not won yet. */
  unlocked: string[];
  /** Of those still to be won. */
  progress: Map<string, AchievementProgress>;
}

interface Measured extends AchievementProgress {
  holds: boolean;
}

const COMPARE: Record<AchievementOperator, (current: number, target: number) => boolean> = {
  '>=': (current, target) => current >= target,
  '==': (current, target) => current === target,
  '<=': (current, target) => current <= target,
};

const measured = (holds: boolean, current: number, target: number, share: number): Measured => ({
  holds,
  current,
  target,
  percent: holds ? 100 : Math.min(99, Math.floor(share * 100)),
});

function measure(rule: AchievementRule, metrics: Partial<AchievementMetrics>): Measured {
  if ('metric' in rule) {
    const current = metrics[rule.metric] ?? 0;
    // Going past the target of `==` or `<=` cannot be undone, so nothing is left to gain.
    const share = current < rule.value ? current / rule.value : 0;
    return measured(COMPARE[rule.op](current, rule.value), current, rule.value, share);
  }
  if ('any' in rule) {
    return rule.any
      .map((child) => measure(child, metrics))
      .reduce((best, child) => (child.percent > best.percent ? child : best));
  }
  const children = rule.all.map((child) => measure(child, metrics));
  const done = children.filter(({ holds }) => holds).length;
  const share = children.reduce((sum, { percent }) => sum + percent, 0) / (100 * children.length);
  return measured(done === children.length, done, children.length, share);
}

/** Pure and repeatable: the server decides what is won, this says how far the rest are. O(rules). */
export function evaluateAchievements(
  rules: Iterable<AchievementToEvaluate>,
  context: AchievementContext,
): AchievementEvaluation {
  const unlocked: string[] = [];
  const progress = new Map<string, AchievementProgress>();
  for (const { id, rule, metrics } of rules) {
    if (context.unlockedIds.has(id)) continue;
    const { holds, ...reached } = measure(rule, metrics ?? context.metrics);
    if (holds) unlocked.push(id);
    else progress.set(id, reached);
  }
  return { unlocked, progress };
}
