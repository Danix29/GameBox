import type { Game } from './catalog.ts';
import {
  MATURE_AGE,
  MOTIVATION_LABELS,
  NOISE_LEVELS,
  TABLE_SPACES,
  TEXT_DEPENDENCIES,
  type AgeTier,
} from './constants.ts';
import { findWidestCrossplayGroup } from './crossplay.ts';
import { isMature, isPlayableNow } from './library-view.ts';
import type {
  PlayableCopy,
  RecommendationReason,
  RecommendationResult,
  RecommendationWarning,
  RecommenderCandidate,
  RecommenderFilters,
  RecommenderParticipant,
  ScoreBreakdown,
} from './recommender-types.ts';
import { resolveEffectiveGameSpecs, type GameSpecs } from './specs.ts';
import { compareKeys } from './title.ts';

/** Every weight of the score in one place. The positive ones add up to 100. */
export const RECOMMENDER_POINTS = {
  fit: 15,
  unplayed: 35,
  pileOfShame: 5,
  secondChance: 25,
  flopped: -50,
  replayedMin: 10,
  replayedMax: 22,
  motivations: 20,
  bestPlayers: 10,
  duration: 7,
  setup: 3,
  knowsRules: 5,
  playedIn48h: -25,
  playedIn7d: -10,
  stretch: -5,
  stretchAboveAverage: -10,
  outOfRange: -30,
} as const;

export const AGE_TOLERANCE = 2;
export const COMPLEXITY_TOLERANCE = 0.5;
/** Averages of the group count from this many matches. */
export const MIN_GROUP_SAMPLES = 2;
const FLOP_RATING = 3;
const TOP_RATING = 5;
const QUICK_SETUP_MIN = 10;
/** Above this age "adult" is all we know, and all that matters. */
const ADULT_AGE = 18;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Youngest age of each tier, so a doubt never makes a game look suitable. */
const TIER_AGES: Record<AgeTier, number | null> = {
  child_under_7: 3,
  kid_7_11: 7,
  teen_12_15: 12,
  teen_16_17: 16,
  adult_18_plus: ADULT_AGE,
  unknown: null,
};

/** Youngest age possible that year. Mirrors private.age_tier() in migration 0006. */
export function ageTierFromBirthYear(birthYear: number | null, now: Date): AgeTier {
  if (birthYear === null) return 'unknown';
  const age = now.getUTCFullYear() - birthYear - 1;
  if (age < 7) return 'child_under_7';
  if (age < 12) return 'kid_7_11';
  if (age < 16) return 'teen_12_15';
  return age < ADULT_AGE ? 'teen_16_17' : 'adult_18_plus';
}

const ageOf = (participant: RecommenderParticipant) =>
  participant.age ?? TIER_AGES[participant.ageTier];

export const isMinor = (participant: RecommenderParticipant): boolean =>
  (ageOf(participant) ?? MATURE_AGE) < MATURE_AGE;

export const hasMinor = (participants: readonly RecommenderParticipant[]): boolean =>
  participants.some(isMinor);

/** Built with the first name, not with the app. */
let nameList: Intl.ListFormat | undefined;

/** Intl is slow and the same few people repeat in hundreds of games, so each list is written once. */
function createNameLister(participants: readonly RecommenderParticipant[]) {
  // One character per person: short keys are much cheaper to look up than joined ids.
  const marks = new Map(participants.map((person, index) => [person, String.fromCharCode(index)]));
  const written = new Map<string, string>();
  return (people: readonly RecommenderParticipant[]): string => {
    let key = '';
    for (const person of people) key += `${marks.get(person)}`;
    let text = written.get(key);
    if (text === undefined) {
      nameList ??= new Intl.ListFormat('es', { type: 'conjunction' });
      text = nameList.format(people.map(({ name }) => name));
      written.set(key, text);
    }
    return text;
  };
}
const oneDecimal = (value: number) => Math.round(value * 10) / 10;
const spanish = (value: number) => String(oneDecimal(value)).replace('.', ',');

/** What the group can take, from its lowest level to its average. */
interface Reach {
  min: number;
  average: number;
}

function reachOf(values: readonly (number | null)[]): Reach | null {
  const known = values.filter((value) => value !== null);
  if (known.length === 0) return null;
  return {
    min: Math.min(...known),
    average: known.reduce((sum, value) => sum + value, 0) / known.length,
  };
}

function stretchPoints(required: number, reach: Reach | null, tolerance: number): number {
  if (!reach || required <= reach.min) return 0;
  if (required <= reach.average) return RECOMMENDER_POINTS.stretch;
  if (required <= reach.average + tolerance) return RECOMMENDER_POINTS.stretchAboveAverage;
  return RECOMMENDER_POINTS.outOfRange;
}

/** What is the same for every game, worked out once. */
interface Table {
  players: number;
  participants: readonly RecommenderParticipant[];
  owners: readonly RecommenderParticipant[];
  ownerIndex: ReadonlyMap<string, number>;
  ages: Reach | null;
  experience: Reach | null;
  hidesMature: boolean;
  filters: RecommenderFilters;
  now: number;
  listNames: (people: readonly RecommenderParticipant[]) => string;
}

function setTable(
  participants: readonly RecommenderParticipant[],
  filters: RecommenderFilters,
  now: Date,
): Table {
  const owners = participants.filter(({ hasLibrary }) => hasLibrary);
  return {
    players: filters.playerCount ?? Math.max(1, participants.length),
    participants,
    owners,
    ownerIndex: new Map(owners.map(({ id }, index) => [id, index])),
    ages: reachOf(participants.map(ageOf)),
    experience: reachOf(
      filters.experienceLevel === null
        ? participants.map(({ experienceLevel }) => experienceLevel)
        : [filters.experienceLevel],
    ),
    hidesMature: filters.parentalFilter ?? hasMinor(participants),
    filters,
    now: now.getTime(),
    listNames: createNameLister(participants),
  };
}

/** True when nothing is known or the need stays within the limit. */
const isWithin = <T extends string>(scale: readonly T[], need: T | null, limit: T | null) =>
  need === null || limit === null || scale.indexOf(need) <= scale.indexOf(limit);

/** A copy that can be on the table today and comes from an accepted source. */
function isUsable(item: PlayableCopy, filters: RecommenderFilters): boolean {
  if (!isPlayableNow(item)) return false;
  const isFamily = item.status === 'family_shared' || item.subscription_source === 'steam_family';
  if (isFamily) {
    if (!filters.includeFamilyShared) return false;
  } else if (!filters.includeSubscriptions) {
    if (item.status === 'subscription' || item.subscription_source !== null) return false;
  }
  if (item.status === 'unofficial_local' && !filters.includeUnofficialLocal) return false;
  return isWithin(TEXT_DEPENDENCIES, item.text_dependency, filters.maxTextDependency);
}

const isBuiltin = (game: Game) => game.external_ids.builtin_slug !== undefined;

const passesCatalogFilters = (game: Game, { filters, hidesMature }: Table) =>
  (filters.includeBuiltinParty || !isBuiltin(game)) &&
  !(hidesMature && isMature(game)) &&
  (filters.kinds.length === 0 || filters.kinds.includes(game.kind)) &&
  (filters.maxSetupMin === null || (game.setup_min ?? 0) <= filters.maxSetupMin) &&
  isWithin(TABLE_SPACES, game.table_space, filters.tableSpace) &&
  isWithin(NOISE_LEVELS, game.noise_level, filters.noiseLevel);

interface TodaySpecs {
  specs: GameSpecs;
  usesGroupData: boolean;
  /** Null when nobody knows. A single-player game without data is for one. */
  baseMaxPlayers: number | null;
  maxPlayers: number | null;
}

/** Players, time and difficulty with the expansions at hand and what the group measured. */
function resolveTodaySpecs(candidate: RecommenderCandidate, table: Table): TodaySpecs {
  const { game, expansions, override } = candidate;
  const available = expansions
    .filter(
      ({ game: expansion, copies }) =>
        !(table.hidesMature && isMature(expansion)) &&
        copies.some((copy) => isUsable(copy, table.filters)),
    )
    .map((expansion) => expansion.game);
  const specs = resolveEffectiveGameSpecs(game, available);
  const usesGroupData = override !== null && override.sample_count >= MIN_GROUP_SAMPLES;
  if (usesGroupData) {
    specs.duration_min = override.avg_duration_min ?? specs.duration_min;
    specs.weight = override.avg_weight ?? specs.weight;
  }
  const assumed = game.multiplayer_mode === 'single' ? 1 : null;
  return {
    specs,
    usesGroupData,
    baseMaxPlayers: game.max_players ?? assumed,
    maxPlayers: specs.max_players ?? assumed,
  };
}

interface CopyCheck {
  missing: RecommenderParticipant[];
  platforms: string[];
}
const COMPLETE: CopyCheck = { missing: [], platforms: [] };

/** One copy is enough unless the game asks for one each. Null when there is none at all. */
function checkCopies(candidate: RecommenderCandidate, table: Table): CopyCheck | null {
  if (isBuiltin(candidate.game)) return COMPLETE;
  const usable = candidate.copies.filter((copy) => isUsable(copy, table.filters));
  if (usable.length === 0) return null;
  const { owners, ownerIndex } = table;
  if (candidate.game.multiplayer_mode !== 'online_each_copy' || table.players === 1)
    return COMPLETE;

  const platforms = owners.map((): string[] => []);
  for (const { owner_user_id, platform_id } of usable) {
    // A shelf copy belongs to nobody in particular, so it fills no gap.
    const index = owner_user_id === null ? undefined : ownerIndex.get(owner_user_id);
    if (index !== undefined) platforms[index]?.push(platform_id);
  }
  // Same answer as findSharedCrossplayGroup when nobody is missing, and who is when not.
  const widest = findWidestCrossplayGroup(candidate.crossplay, platforms);
  const covered = widest?.players ?? [];
  if (covered.length === owners.length) return COMPLETE;
  return {
    missing: owners.filter((_, index) => !covered.includes(index)),
    platforms: widest?.platforms ?? [],
  };
}

const sinceLabel = (elapsed: number) => {
  const days = Math.floor(elapsed / DAY);
  if (days === 0) return 'hace unas horas';
  return days === 1 ? 'hace 1 día' : `hace ${days} días`;
};

/** Collects the points of one game together with the sentences that explain them. */
class Scorecard {
  readonly reasons: RecommendationReason[] = [];
  readonly warnings: RecommendationWarning[] = [];
  readonly breakdown: ScoreBreakdown = {
    fit: RECOMMENDER_POINTS.fit,
    novelty: 0,
    motivations: 0,
    bestPlayers: 0,
    duration: 0,
    setup: 0,
    knowsRules: 0,
    cooldown: 0,
    age: 0,
    complexity: 0,
    copies: 0,
  };

  reason(code: RecommendationReason['code'], message: string): void {
    this.reasons.push({ code, message });
  }

  warn(
    code: RecommendationWarning['code'],
    message: string,
    people: readonly RecommenderParticipant[] = [],
    platformIds: string[] = [],
  ): void {
    this.warnings.push({ code, message, participantIds: people.map(({ id }) => id), platformIds });
  }

  get score(): number {
    const points = this.breakdown;
    const total =
      points.fit +
      points.novelty +
      points.motivations +
      points.bestPlayers +
      points.duration +
      points.setup +
      points.knowsRules +
      points.cooldown +
      points.age +
      points.complexity +
      points.copies;
    return Math.min(100, Math.max(0, Math.round(total)));
  }
}

function scoreContext(
  card: Scorecard,
  candidate: RecommenderCandidate,
  today: TodaySpecs,
  table: Table,
) {
  const { game } = candidate;
  const { filters, players } = table;
  const { breakdown } = card;

  const matched = filters.motivations.filter((motivation) => game.motivations.includes(motivation));
  if (matched.length > 0) {
    breakdown.motivations = oneDecimal(
      (RECOMMENDER_POINTS.motivations * matched.length) / filters.motivations.length,
    );
    const labels = matched.map((motivation) => MOTIVATION_LABELS[motivation]).join(', ');
    card.reason('motivations', `Encaja con: ${labels}`);
  }
  if (game.best_players?.includes(players)) {
    breakdown.bestPlayers = RECOMMENDER_POINTS.bestPlayers;
    card.reason(
      'best_players',
      players === 1 ? 'Ideal para jugar a solas' : `Ideal para ${players} jugadores`,
    );
  }
  const duration = today.specs.duration_min;
  if (filters.maxDurationMin !== null && duration !== null) {
    // Full marks from half the time available: a filler does not fill a whole evening.
    const use = Math.min(1, duration / (filters.maxDurationMin / 2));
    breakdown.duration = oneDecimal(RECOMMENDER_POINTS.duration * use);
    if (use === 1) card.reason('duration_fit', `Unos ${duration} min: aprovecha bien el tiempo`);
  }
  if (game.setup_min !== null && game.setup_min <= QUICK_SETUP_MIN) {
    breakdown.setup = RECOMMENDER_POINTS.setup;
    card.reason('quick_setup', `Se prepara en ${game.setup_min} min`);
  }
  if (candidate.copies.some((copy) => copy.knows_rules)) {
    breakdown.knowsRules = RECOMMENDER_POINTS.knowsRules;
    card.reason('knows_rules', 'Alguien ya se sabe las reglas');
  }
  if (today.baseMaxPlayers !== null && players > today.baseMaxPlayers) {
    card.reason('expansion', `Con las expansiones caben ${players}`);
  }
  if (today.usesGroupData) card.reason('group_data', 'Tiempo y dificultad según vuestras partidas');
}

function scoreHistory(card: Scorecard, candidate: RecommenderCandidate, table: Table) {
  const plays = candidate.plays;
  const count = plays?.playCount ?? 0;
  const rating = plays?.avgFunRating ?? null;
  const { breakdown } = card;
  if (count === 0) {
    const isRescue = table.filters.pileOfShameMode;
    breakdown.novelty =
      RECOMMENDER_POINTS.unplayed + (isRescue ? RECOMMENDER_POINTS.pileOfShame : 0);
    card.reason(
      'unplayed',
      isRescue ? 'Al rescate: sin partidas apuntadas' : 'Sin partidas apuntadas',
    );
  } else if (count === 1) {
    breakdown.novelty = RECOMMENDER_POINTS.secondChance;
    card.reason('second_chance', 'Merece una segunda oportunidad');
  } else if (rating !== null && rating < FLOP_RATING) {
    breakdown.novelty = RECOMMENDER_POINTS.flopped;
    card.warn('flopped', 'No cuajó en el grupo');
  } else {
    const { replayedMin, replayedMax } = RECOMMENDER_POINTS;
    const liking = ((rating ?? FLOP_RATING) - FLOP_RATING) / (TOP_RATING - FLOP_RATING);
    breakdown.novelty = oneDecimal(replayedMin + (replayedMax - replayedMin) * liking);
    if (rating !== null) card.reason('group_favorite', `Le disteis un ${spanish(rating)} de 5`);
  }

  const lastPlayedMs = plays?.lastPlayedMs ?? null;
  if (lastPlayedMs === null) return;
  // A phone with a slow clock can see a match from the future: it has just been played.
  const elapsed = Math.max(0, table.now - lastPlayedMs);
  if (elapsed > 7 * DAY) return;
  breakdown.cooldown =
    elapsed <= 48 * HOUR ? RECOMMENDER_POINTS.playedIn48h : RECOMMENDER_POINTS.playedIn7d;
  card.warn('played_recently', `Ya lo jugasteis ${sinceLabel(elapsed)}, ¿por qué no probáis otro?`);
}

/** Compares age and difficulty with the group. Returns whether the game is out of its reach. */
function scoreReach(card: Scorecard, game: Game, weight: number | null, table: Table): boolean {
  const { participants, filters } = table;
  const { outOfRange } = RECOMMENDER_POINTS;
  const requiredAge = Math.min(ADULT_AGE, Math.max(game.min_age ?? 0, game.pegi_rating ?? 0));
  const age = stretchPoints(requiredAge, table.ages, AGE_TOLERANCE);
  const complexity =
    weight === null ? 0 : stretchPoints(weight, table.experience, COMPLEXITY_TOLERANCE);
  card.breakdown.age = age;
  card.breakdown.complexity = complexity;

  if (age < 0) {
    const young = participants.filter((person) => (ageOf(person) ?? requiredAge) < requiredAge);
    card.warn(
      age === outOfRange ? 'out_of_range' : 'age_stretch',
      age === outOfRange
        ? `Fuera de rango: es para mayores de ${requiredAge} años`
        : `A partir de ${requiredAge} años: un reto para ${table.listNames(young)}`,
      young,
    );
  }
  if (weight !== null && complexity < 0) {
    const novices =
      filters.experienceLevel === null
        ? participants.filter((person) => (person.experienceLevel ?? weight) < weight)
        : [];
    const who = novices.length > 0 ? table.listNames(novices) : 'quien tenga menos experiencia';
    card.warn(
      complexity === outOfRange ? 'out_of_range' : 'complexity_stretch',
      complexity === outOfRange
        ? `Fuera de rango: dificultad ${spanish(weight)} de 5`
        : `Dificultad ${spanish(weight)} de 5: un reto para ${who}`,
      novices,
    );
  }
  return age === outOfRange || complexity === outOfRange;
}

/** Null when a hard filter leaves the game out. */
function evaluate(candidate: RecommenderCandidate, table: Table): RecommendationResult | null {
  const { game } = candidate;
  const { filters, players } = table;
  if (!passesCatalogFilters(game, table)) return null;
  if (filters.requireKnowsRules && !candidate.copies.some((copy) => copy.knows_rules)) return null;

  const today = resolveTodaySpecs(candidate, table);
  const { specs, maxPlayers } = today;
  if (specs.min_players !== null && players < specs.min_players) return null;
  if (maxPlayers !== null && players > maxPlayers) return null;
  const { maxDurationMin } = filters;
  if (maxDurationMin !== null && (specs.duration_min ?? 0) > maxDurationMin) return null;

  const copies = checkCopies(candidate, table);
  if (!copies || (filters.onlyCompleteCopies && copies.missing.length > 0)) return null;

  const card = new Scorecard();
  const isOutOfRange = scoreReach(card, game, specs.weight, table);
  if (isOutOfRange && !filters.showOutOfRange) return null;
  if (copies.missing.length > 0) {
    card.breakdown.copies = -filters.missingCopyPenalty;
    const verb = copies.missing.length === 1 ? 'necesita' : 'necesitan';
    card.warn(
      'missing_copy',
      `${table.listNames(copies.missing)} ${verb} una copia compatible`,
      copies.missing,
      copies.platforms,
    );
  }
  if (maxPlayers === null && players > 1) {
    card.warn('unknown_players', `No sabemos si caben ${players}`);
  }
  if (maxDurationMin !== null && specs.duration_min === null) {
    card.warn('unknown_duration', 'No sabemos cuánto dura');
  }
  scoreContext(card, candidate, today, table);
  scoreHistory(card, candidate, table);

  return {
    game,
    specs,
    score: card.score,
    playCount: candidate.plays?.playCount ?? 0,
    breakdown: card.breakdown,
    reasons: card.reasons,
    warnings: card.warnings,
    isOutOfRange,
  };
}

/** Code units instead of locale rules: the same order everywhere, and much faster. */
function compareResults(a: RecommendationResult, b: RecommendationResult): number {
  if (a.isOutOfRange !== b.isOutOfRange) return a.isOutOfRange ? 1 : -1;
  return (
    b.score - a.score ||
    a.playCount - b.playCount ||
    compareKeys(a.game.normalized_title, b.game.normalized_title) ||
    compareKeys(a.game.id, b.game.id)
  );
}

/**
 * Ranks what this group can play right now, with the reasons in plain Spanish. Pure and
 * deterministic: one pass over the games plus the sort of those that pass the filters.
 */
export function recommendGames(
  candidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  filters: RecommenderFilters,
  now: Date,
): RecommendationResult[] {
  const table = setTable(participants, filters, now);
  const results: RecommendationResult[] = [];
  for (const candidate of candidates) {
    const result = evaluate(candidate, table);
    if (result) results.push(result);
  }
  return results.sort(compareResults);
}
