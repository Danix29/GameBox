import { recommendGames } from './recommender.ts';
import {
  DEFAULT_RECOMMENDER_FILTERS,
  FILTER_MINUTES_MAX,
  recommenderFiltersSchema,
  type RecommenderCandidate,
  type RecommenderFilters,
  type RecommenderParticipant,
} from './recommender-types.ts';
import type {
  TinderDeckItem,
  TinderFilterPatch,
  TinderPool,
  TinderRoomView,
} from './tinder-types.ts';

/** Every game that passes the filters, best first and without a limit. */
export function buildTinderDeck(
  candidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  filters: RecommenderFilters,
  now: Date,
): TinderDeckItem[] {
  return recommendGames(candidates, participants, filters, now).map((result) => ({
    ...result,
    cooldownNotice:
      result.warnings.find(({ code }) => code === 'played_recently')?.message ?? null,
    alerts: result.warnings.filter(({ code }) => code !== 'played_recently'),
  }));
}

/** Throws when the patch is not valid. */
export const applyFilterPatch = (
  filters: RecommenderFilters,
  patch: TinderFilterPatch,
): RecommenderFilters => recommenderFiltersSchema.parse({ ...filters, ...patch });

/** The server knows whether a minor plays even when I may not know their age. */
export function resolveRoomFilters({ room, has_minor }: TinderRoomView): RecommenderFilters {
  const filters = applyFilterPatch(DEFAULT_RECOMMENDER_FILTERS, room.active_filters);
  return { ...filters, parentalFilter: filters.parentalFilter ?? has_minor };
}

/** Without a copy that I can place, saying that someone lacks theirs would be a guess. */
export function listRoomPlayers(
  { participants }: Pick<TinderRoomView, 'participants'>,
  { copies }: Pick<TinderPool, 'copies'>,
): RecommenderParticipant[] {
  const owners = new Set(copies.map(({ owner_user_id }) => owner_user_id));
  return participants.map(({ id, profile_id, name, age_tier, experience_level }) => ({
    id: profile_id ?? id,
    name,
    ageTier: age_tier,
    age: null,
    experienceLevel: experience_level,
    hasLibrary: profile_id !== null && owners.has(profile_id),
  }));
}

export const DURATION_STEP_MIN = 30;
/** Four more hours than asked. Beyond that it would be another evening. */
const MAX_DURATION_STEPS = 8;

interface RelaxStep {
  message: (filters: RecommenderFilters) => string;
  /** Null when there is nothing to relax. */
  relax: (filters: RecommenderFilters) => TinderFilterPatch | null;
}

const LONGER: RelaxStep = {
  message: ({ maxDurationMin }) => `Hasta ${maxDurationMin} min de partida`,
  relax: ({ maxDurationMin }) =>
    maxDurationMin === null || maxDurationMin >= FILTER_MINUTES_MAX
      ? null
      : { maxDurationMin: Math.min(FILTER_MINUTES_MAX, maxDurationMin + DURATION_STEP_MIN) },
};

/** From the one that is missed least to the one that is missed most. Never the parental filter. */
const RELAX_STEPS: readonly RelaxStep[] = [
  {
    message: () => 'Vale aunque nadie se sepa las reglas',
    relax: ({ requireKnowsRules }) => (requireKnowsRules ? { requireKnowsRules: false } : null),
  },
  {
    message: () => 'Sin límite de tiempo de preparación',
    relax: ({ maxSetupMin }) => (maxSetupMin === null ? null : { maxSetupMin: null }),
  },
  {
    message: () => 'Para cualquier ánimo',
    relax: ({ motivations }) => (motivations.length === 0 ? null : { motivations: [] }),
  },
  LONGER,
  {
    message: () => 'También juegos a los que les falta alguna copia',
    relax: ({ onlyCompleteCopies }) => (onlyCompleteCopies ? { onlyCompleteCopies: false } : null),
  },
];

const mergePatches = (patches: Iterable<TinderFilterPatch>): TinderFilterPatch =>
  [...patches].reduce<TinderFilterPatch>((all, patch) => ({ ...all, ...patch }), {});

export interface RelaxedFilters {
  filters: RecommenderFilters;
  /** Only what changes. */
  patch: TinderFilterPatch;
  /** The same, in words. */
  steps: string[];
  /** The games that come in. */
  added: TinderDeckItem[];
}

/**
 * Loosens the filters one by one until new games appear, then puts back those that were not
 * needed, so the group gives up as little as possible. Motivations only give points today, so
 * they always go back. Null when nothing helps.
 */
export function computeRelaxedFilters(
  currentFilters: RecommenderFilters,
  allCandidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  now: Date,
  /** Games that cannot come back: the vetoed ones. */
  excludedIds: ReadonlySet<string> = new Set(),
): RelaxedFilters | null {
  const deckFor = (filters: RecommenderFilters) =>
    buildTinderDeck(allCandidates, participants, filters, now);
  const seen = new Set(deckFor(currentFilters).map(({ game }) => game.id));
  const addedBy = (filters: RecommenderFilters) =>
    deckFor(filters).filter(({ game }) => !seen.has(game.id) && !excludedIds.has(game.id));
  const merge = (steps: Iterable<{ patch: TinderFilterPatch }>) =>
    applyFilterPatch(currentFilters, mergePatches([...steps].map(({ patch }) => patch)));

  const applied = new Map<RelaxStep, { patch: TinderFilterPatch; message: string }>();
  let added: TinderDeckItem[] = [];
  const tryStep = (step: RelaxStep, filters: RecommenderFilters) => {
    const patch = step.relax(filters);
    if (!patch) return;
    applied.set(step, { patch, message: step.message(applyFilterPatch(filters, patch)) });
    added = addedBy(merge(applied.values()));
  };

  for (const step of RELAX_STEPS) {
    if (added.length === 0) tryStep(step, currentFilters);
  }
  for (let extra = 1; extra < MAX_DURATION_STEPS && added.length === 0; extra += 1) {
    tryStep(LONGER, merge(applied.values()));
  }
  if (added.length === 0) return null;

  for (const step of [...applied.keys()]) {
    const others = [...applied].filter(([other]) => other !== step).map(([, taken]) => taken);
    const without = addedBy(merge(others));
    if (without.length === 0) continue;
    applied.delete(step);
    added = without;
  }
  const kept = [...applied.values()];
  return {
    filters: merge(kept),
    patch: mergePatches(kept.map(({ patch }) => patch)),
    steps: kept.map(({ message }) => message),
    added,
  };
}
