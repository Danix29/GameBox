import type { Game } from '../catalog.ts';
import type { BuiltinSlug, Motivation } from '../constants.ts';
import { indexPlays } from '../recommender-candidates.ts';
import type { GamePlaySummary, RecommenderCandidate } from '../recommender-types.ts';
import { normalizeTitle } from '../title.ts';

/** When migration 0010 was written. */
const CREATED_AT = '2026-12-22T00:00:00+00:00';

interface Sheet {
  title: string;
  players: [min: number, max: number];
  best: number[];
  minutes: number;
  minAge: number;
  weight: number;
  motivations: Motivation[];
  noise: 'talkative' | 'loud';
  rules: string;
}

/** Mirrors the rows that migration 0010 adds to public.games. */
const SHEETS: Readonly<Record<BuiltinSlug, Sheet>> = {
  impostor: {
    title: 'Impostor',
    players: [3, 20],
    best: [5, 6, 7, 8],
    minutes: 15,
    minAge: 8,
    weight: 1.2,
    motivations: ['deduccion_faroleo', 'risas_caos', 'rapido_filler'],
    noise: 'talkative',
    rules: 'Todos ven la misma palabra menos el impostor. Decid una pista por turnos y votad quién disimula.',
  },
  tabu: {
    title: 'Tabú',
    players: [4, 20],
    best: [6, 8],
    minutes: 30,
    minAge: 8,
    weight: 1.2,
    motivations: ['risas_caos', 'cooperativo_equipo'],
    noise: 'loud',
    rules: 'Haz que tu equipo adivine la palabra sin decir ninguna de las prohibidas.',
  },
  pictionary: {
    title: 'Pictionary',
    players: [4, 20],
    best: [4, 6, 8],
    minutes: 30,
    minAge: 6,
    weight: 1.1,
    motivations: ['creatividad_dibujo', 'risas_caos', 'cooperativo_equipo'],
    noise: 'loud',
    rules: 'Dibuja la palabra sin letras ni números para que tu equipo la adivine a tiempo.',
  },
  mimica: {
    title: 'Mímica',
    players: [4, 20],
    best: [6, 8],
    minutes: 25,
    minAge: 6,
    weight: 1,
    motivations: ['risas_caos', 'cooperativo_equipo'],
    noise: 'loud',
    rules: 'Representa la palabra con gestos y sin hablar para que tu equipo la adivine.',
  },
  quien_soy: {
    title: 'Quién soy',
    players: [2, 20],
    best: [4, 5, 6],
    minutes: 20,
    minAge: 6,
    weight: 1,
    motivations: ['risas_caos', 'cozy_relax'],
    noise: 'talkative',
    rules: 'Los demás ven tu personaje y tú no. Pregunta cosas de sí o no hasta descubrirlo.',
  },
  espia: {
    title: 'Espía',
    players: [3, 12],
    best: [5, 6, 7],
    minutes: 15,
    minAge: 10,
    weight: 1.4,
    motivations: ['deduccion_faroleo', 'risas_caos'],
    noise: 'talkative',
    rules: 'Todos saben dónde están menos el espía. Haceos preguntas y descubridlo antes de que adivine el lugar.',
  },
  hombres_lobo: {
    title: 'Hombres Lobo',
    players: [5, 20],
    best: [8, 9, 10, 11, 12],
    minutes: 40,
    minAge: 10,
    weight: 1.6,
    motivations: ['deduccion_faroleo', 'historia_inmersion', 'tension_competitiva'],
    noise: 'talkative',
    rules: 'De noche los lobos eligen víctima y de día el pueblo vota a quién echar. Gana el bando que quede.',
  },
  codenames: {
    title: 'Codenames',
    players: [4, 20],
    best: [4, 6, 8],
    minutes: 25,
    minAge: 10,
    weight: 1.3,
    motivations: ['deduccion_faroleo', 'cooperativo_equipo', 'estrategia_cerebro'],
    noise: 'talkative',
    rules: 'Con una sola palabra, guía a tu equipo hacia sus casillas y lejos del asesino.',
  },
};
const SLUGS = Object.keys(SHEETS) as BuiltinSlug[];

/** The last digit is the position in the list, here and in the migration. */
const idOf = (index: number) => `6a3eb0c5-0000-4000-8000-00000000000${index + 1}`;

export const BUILTIN_PARTY_GAMES: readonly Game[] = SLUGS.map((slug, index) => {
  const sheet = SHEETS[slug];
  return {
    id: idOf(index),
    kind: 'party',
    parent_game_id: null,
    standalone_playable: true,
    title: sheet.title,
    normalized_title: normalizeTitle(sheet.title),
    cover_url: null,
    external_ids: { builtin_slug: slug },
    min_players: sheet.players[0],
    max_players: sheet.players[1],
    best_players: sheet.best,
    min_age: sheet.minAge,
    pegi_rating: 7,
    duration_min: sheet.minutes,
    setup_min: 1,
    weight: sheet.weight,
    motivations: sheet.motivations,
    table_space: 'none',
    noise_level: sheet.noise,
    multiplayer_mode: 'physical_one_copy',
    rules_pdf_url: null,
    tutorial_video_url: null,
    quick_rules_md: sheet.rules,
    is_custom: false,
    is_mine: false,
    created_at: CREATED_AT,
    updated_at: CREATED_AT,
  };
});

export const builtinSlugOf = ({ external_ids }: Pick<Game, 'external_ids'>): BuiltinSlug | null =>
  external_ids.builtin_slug ?? null;

/** Nobody owns them: they come with the app. recommendGames() leaves them out unless asked. */
export const builtinPartyCandidates = (
  plays: ReadonlyMap<string, GamePlaySummary> = new Map(),
): RecommenderCandidate[] =>
  BUILTIN_PARTY_GAMES.map((game) => {
    const played = plays.get(game.id);
    return {
      game,
      copies: [],
      expansions: [],
      crossplay: [],
      override: null,
      plays: played ? indexPlays(played) : null,
    };
  });
