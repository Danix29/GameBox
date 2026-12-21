import { MOTIVATIONS, type Motivation } from './constants.ts';
import { normalizeTitle } from './title.ts';

/** BGG categories and mechanics, and IGDB genres, themes and modes, by what they feel like. */
const TAGS: Record<Motivation, readonly string[]> = {
  risas_caos: ['party game', 'party', 'humor', 'comedy', 'take that', 'quiz trivia', 'trivia'],
  estrategia_cerebro: [
    'strategy', 'abstract strategy', 'economic', 'civilization', 'wargame', 'puzzle', 'tactical',
    'real time strategy rts', 'turn based strategy tbs', '4x explore expand exploit and exterminate',
    'worker placement', 'deck bag and pool building', 'area majority influence', 'engine building',
    'hand management', 'network and route building', 'territory building', 'industry manufacturing',
    'business', 'action points', 'income',
  ],
  cooperativo_equipo: ['cooperative game', 'co operative', 'cooperative', 'team based game', 'semi cooperative game'],
  historia_inmersion: [
    'adventure', 'role playing rpg', 'role playing', 'storytelling', 'visual novel', 'exploration',
    'narrative choice paragraph', 'scenario mission campaign game', 'legacy game', 'drama', 'fantasy',
    'point and click', 'novel based', 'open world', 'mythology',
  ],
  cozy_relax: [
    'simulator', 'sandbox', 'farming', 'animals', 'environmental', 'pattern building',
    'tile placement', 'set collection', 'kids', 'city building',
  ],
  tension_competitiva: [
    'fighting', 'racing', 'sport', 'sports', 'moba', 'battle royale', 'survival', 'horror',
    'thriller', 'player elimination', 'auction bidding', 'push your luck',
  ],
  reflejos_accion: [
    'shooter', 'platform', 'arcade', 'action', 'hack and slash beat em up', 'action dexterity',
    'real time', 'speed matching', 'music', 'pinball', 'flicking', 'stacking and balancing',
  ],
  deduccion_faroleo: [
    'deduction', 'bluffing', 'betting and bluffing', 'hidden roles', 'traitor game', 'mystery',
    'murder mystery', 'spies secret agents', 'social deduction', 'secret identity',
  ],
  creatividad_dibujo: [
    'drawing', 'line drawing', 'paper and pencil', 'word game', 'acting', 'singing',
    'communication limits', 'targeted clues',
  ],
  rapido_filler: ['filler', 'dice', 'number'],
};

const MOTIVATION_BY_TAG = new Map(
  MOTIVATIONS.flatMap((motivation) => TAGS[motivation].map((tag) => [tag, motivation] as const)),
);

/** Deterministic and order independent: the same tags always give the same list. */
export function inferMotivationsFromTags(externalTags: readonly string[]): Motivation[] {
  const found = new Set(externalTags.map((tag) => MOTIVATION_BY_TAG.get(normalizeTitle(tag))));
  return MOTIVATIONS.filter((motivation) => found.has(motivation));
}
