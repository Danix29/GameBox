import {
  achievementInputSchema,
  type AchievementInput,
  type AchievementMetric,
  type AchievementOperator,
  type AchievementRule,
  type AchievementTier,
} from '@gamebox/core';
import { UserError } from '../../lib/errors.ts';

export const TIER_LABELS: Record<AchievementTier, string> = {
  bronze: 'Bronce',
  silver: 'Plata',
  gold: 'Oro',
  platinum: 'Platino',
};

export const OPERATOR_LABELS: Record<AchievementOperator, string> = {
  '>=': 'al menos',
  '==': 'exactamente',
  '<=': 'como mucho',
};

/** What can be asked of one game. */
export const GAME_METRICS: Partial<Record<AchievementMetric, string>> = {
  game_plays: 'Partidas a este juego',
  game_wins: 'Victorias en este juego',
};
/** What can be asked of a group: only the matches of that group count. */
export const GROUP_METRICS: Partial<Record<AchievementMetric, string>> = {
  total_plays: 'Partidas en el grupo',
  unique_games_played: 'Juegos distintos',
  win_streak: 'Victorias seguidas',
  coop_wins: 'Victorias cooperativas',
  coop_win_streak: 'Victorias cooperativas seguidas',
  long_session_played: 'Partidas de dos horas o más',
  heavy_game_played: 'Partidas a juegos difíciles',
  distinct_motivations: 'Ánimos distintos',
};

export interface Condition {
  key: string;
  metric: AchievementMetric;
  op: AchievementOperator;
  value: number | null;
}
export interface AchievementDraft {
  title: string;
  icon: string;
  tier: AchievementTier;
  gameId: string;
  groupId: string;
  match: 'all' | 'any';
  conditions: Condition[];
}

/** What can be measured depends on what the achievement is about. */
export const metricsFor = ({ gameId, groupId }: Pick<AchievementDraft, 'gameId' | 'groupId'>) => ({
  ...(gameId ? GAME_METRICS : {}),
  ...(groupId ? GROUP_METRICS : {}),
});

const words = ({ metric, op, value }: Condition, labels: Partial<Record<string, string>>): string =>
  `${labels[metric] ?? metric}: ${OPERATOR_LABELS[op]} ${value ?? 0}`;

/** The rule in plain words, which is also the description everyone reads. */
export function describeRule(draft: AchievementDraft): string {
  const labels = metricsFor(draft);
  const parts = draft.conditions.map((condition) => words(condition, labels));
  return `${parts.join(draft.match === 'all' ? '; y además ' : '; o bien ')}.`;
}

export function toAchievementInput(draft: AchievementDraft): AchievementInput {
  if (!draft.title.trim()) throw new UserError('Ponle un nombre al logro.');
  if (!draft.gameId && !draft.groupId) throw new UserError('Elige un juego, un grupo o los dos.');
  const labels = metricsFor(draft);
  const rules = draft.conditions.map(({ metric, op, value }): AchievementRule => {
    if (value === null || !(metric in labels)) throw new UserError('Completa todas las condiciones.');
    return { metric, op, value };
  });
  const [only] = rules;
  if (!only) throw new UserError('Añade al menos una condición.');
  const parsed = achievementInputSchema.safeParse({
    title: draft.title,
    description: describeRule(draft).slice(0, 200),
    icon: draft.icon,
    tier: draft.tier,
    game_id: draft.gameId || null,
    group_id: draft.groupId || null,
    rule_json: rules.length === 1 ? only : draft.match === 'all' ? { all: rules } : { any: rules },
  });
  if (!parsed.success) throw new UserError('Los números de las condiciones van de 0 a 999999.');
  return parsed.data;
}
