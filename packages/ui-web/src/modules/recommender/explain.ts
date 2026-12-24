import type { RecommendationResult, RecommendationWarning, ScoreBreakdown, WarningCode } from '@gamebox/core';
import { formatNumber } from '../../lib/formats.ts';

const PARTS: Record<keyof ScoreBreakdown, string> = {
  fit: 'Encaja con quienes jugáis',
  novelty: 'Partidas anteriores',
  motivations: 'Lo que os apetece',
  bestPlayers: 'Número ideal de jugadores',
  duration: 'Aprovecha el tiempo',
  setup: 'Se prepara rápido',
  knowsRules: 'Alguien sabe las reglas',
  cooldown: 'Jugado hace poco',
  age: 'Edad',
  complexity: 'Dificultad',
  copies: 'Copias que faltan',
};
const STRONG: ReadonlySet<WarningCode> = new Set(['out_of_range', 'flopped']);
const either = new Intl.ListFormat('es', { type: 'disjunction' });

export const isStrong = ({ code }: RecommendationWarning): boolean => STRONG.has(code);

export function explainWarning(
  { message, platformIds }: RecommendationWarning,
  platformName: (id: string) => string,
): string {
  return platformIds.length === 0 ? message : `${message} (${either.format(platformIds.map(platformName))})`;
}

/** What moved the score, in the order of the formula. */
export function scoreParts({ breakdown, playCount }: RecommendationResult): { label: string; value: string }[] {
  return (Object.keys(PARTS) as (keyof ScoreBreakdown)[])
    .filter((key) => breakdown[key] !== 0)
    .map((key) => ({
      label: key === 'novelty' && playCount === 0 ? 'Sin partidas apuntadas' : PARTS[key],
      value: formatNumber(breakdown[key], 'signed'),
    }));
}

/** For a column of figures, where the word "jugadores" is already the label. */
export function shortRange(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  if (min === null) return `≤${max}`;
  if (max === null) return `${min}+`;
  return min === max ? String(min) : `${min}-${max}`;
}
