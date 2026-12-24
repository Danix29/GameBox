import * as z from 'zod/mini';
import {
  DEFAULT_RECOMMENDER_FILTERS,
  tinderFilterPatchSchema,
  type RecommenderFilters,
  type TinderFilterPatch,
} from '@gamebox/core';
import {
  EXPERIENCE_LABELS,
  KINDS,
  MOTIVATION_LABELS,
  NOISE_LABELS,
  TABLE_SPACE_LABELS,
  TEXT_DEPENDENCY_LABELS,
} from '../../lib/labels.ts';

const PATCH_KEYS = z.keyof(tinderFilterPatchSchema).options;

/** What changes from one to the other. `playerCount` never does: a room counts its players. */
export function diffFilters(
  before: RecommenderFilters,
  after: RecommenderFilters,
): TinderFilterPatch {
  const changed = PATCH_KEYS.filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  return tinderFilterPatchSchema.parse(
    Object.fromEntries(changed.map((key) => [key, after[key]])),
  );
}

/** Only what differs from the usual, which is how the server stores it. */
export const toPatch = (filters: RecommenderFilters): TinderFilterPatch =>
  diffFilters(DEFAULT_RECOMMENDER_FILTERS, filters);

type Describers = {
  [Key in keyof TinderFilterPatch]-?: (value: Exclude<TinderFilterPatch[Key], undefined>) => string;
};

const list = new Intl.ListFormat('es', { type: 'conjunction' });
const onOff = (on: string, off: string) => (value: boolean) => (value ? on : off);

const DESCRIBERS: Describers = {
  maxDurationMin: (value) => (value === null ? 'Sin límite de tiempo' : `Hasta ${value} min de partida`),
  maxSetupMin: (value) =>
    value === null ? 'Sin límite de preparación' : `Hasta ${value} min de preparación`,
  motivations: (value) =>
    value.length === 0
      ? 'Para cualquier ánimo'
      : `Para ${list.format(value.map((motivation) => MOTIVATION_LABELS[motivation].toLowerCase()))}`,
  kinds: (value) =>
    value.length === 0
      ? 'Cualquier tipo de juego'
      : `Solo de tipo ${list.format(value.map((kind) => KINDS[kind].toLowerCase()))}`,
  parentalFilter: (value) =>
    value === null
      ? 'Filtro parental solo si juega un menor'
      : onOff('Con filtro parental', 'Sin filtro parental')(value),
  tableSpace: (value) =>
    value === null ? 'Cualquier mesa' : `Mesa: ${TABLE_SPACE_LABELS[value].toLowerCase()}`,
  noiseLevel: (value) =>
    value === null ? 'Da igual el ruido' : `Ruido: ${NOISE_LABELS[value].toLowerCase()}, como mucho`,
  maxTextDependency: (value) =>
    value === null
      ? 'Da igual el texto'
      : `Texto: ${TEXT_DEPENDENCY_LABELS[value].toLowerCase()}, como mucho`,
  experienceLevel: (value) =>
    value === null
      ? 'Con la experiencia de cada persona'
      : `Experiencia: ${EXPERIENCE_LABELS[value - 1]?.toLowerCase()}`,
  includeSubscriptions: onOff('Con los de suscripción', 'Sin los de suscripción'),
  includeFamilyShared: onOff('Con los compartidos en familia', 'Sin los compartidos en familia'),
  includeUnofficialLocal: onOff('Con las copias locales', 'Sin las copias locales'),
  requireKnowsRules: onOff('Solo si alguien se sabe las reglas', 'Vale aunque nadie se sepa las reglas'),
  includeBuiltinParty: onOff('Con los juegos de fiesta de la app', 'Sin los juegos de fiesta de la app'),
  onlyCompleteCopies: onOff('Solo con copias para todos', 'También si falta alguna copia'),
  missingCopyPenalty: (value) => `${value} puntos menos si falta una copia`,
  showOutOfRange: onOff('También los que se salen de vuestro nivel', 'Sin los que se salen de vuestro nivel'),
  pileOfShameMode: onOff('Rescate de olvidados', 'Sin rescate de olvidados'),
};

/** A patch in words. Written here and not by its author, so it always says what it does. */
export const describePatch = (patch: TinderFilterPatch): string[] =>
  PATCH_KEYS.flatMap((key) => {
    const value = patch[key];
    // Each value goes to the describer of its own key.
    const describe = DESCRIBERS[key] as (value: unknown) => string;
    return value === undefined ? [] : [describe(value)];
  });
