import type {
  GameKind,
  LibraryStatus,
  Motivation,
  MultiplayerMode,
  SubscriptionSource,
  Visibility,
} from '@gamebox/core/constants';

export const KINDS: Record<GameKind, string> = {
  board: 'Juego de mesa',
  video: 'Videojuego',
  party: 'Juego de fiesta',
  utility: 'Utilitario',
};

export const STATUSES: Record<LibraryStatus, string> = {
  installed: 'Instalado',
  owned_digital: 'Lo tengo en digital',
  owned_physical: 'Lo tengo en físico',
  backlog: 'Pendiente de jugar',
  playing: 'Jugando ahora',
  completed: 'Terminado',
  lent_out: 'Prestado',
  wishlist: 'Lo quiero',
  sold_lost: 'Vendido o perdido',
  subscription: 'Con suscripción',
  family_shared: 'Compartido en familia',
  unofficial_local: 'Copia local',
};

export const SUBSCRIPTIONS: Record<SubscriptionSource, string> = {
  gamepass: 'Game Pass',
  psplus: 'PlayStation Plus',
  switch_online: 'Nintendo Switch Online',
  ea_play: 'EA Play',
  steam_family: 'Familia de Steam',
};

export const MODES: Record<MultiplayerMode, string> = {
  single: 'Un jugador',
  local_couch: 'En la misma pantalla',
  online_each_copy: 'En línea, una copia por persona',
  online_remote_play: 'En línea con una sola copia',
  physical_one_copy: 'Una caja para todos',
};

export const MOTIVATION_LABELS: Record<Motivation, string> = {
  risas_caos: 'Risas y caos',
  estrategia_cerebro: 'Estrategia',
  cooperativo_equipo: 'Cooperativo',
  historia_inmersion: 'Historia',
  cozy_relax: 'Tranquilo',
  tension_competitiva: 'Competitivo',
  reflejos_accion: 'Reflejos',
  deduccion_faroleo: 'Deducción y faroleo',
  creatividad_dibujo: 'Creatividad',
  rapido_filler: 'Rápido',
};

export const VISIBILITY_LABELS: Record<Visibility, string> = {
  friends: 'Mis amigos',
  group: 'La gente de mis grupos',
  private: 'Solo yo',
};

export const TEXT_DEPENDENCY_LABELS = {
  none: 'Sin texto',
  low: 'Poco texto',
  medium: 'Bastante texto',
  high: 'Hay que leer mucho',
} as const;

export const TABLE_SPACE_LABELS = {
  none: 'No necesita mesa',
  small: 'Mesa pequeña',
  medium: 'Mesa mediana',
  large: 'Mesa grande',
} as const;

export const NOISE_LABELS = {
  quiet: 'Silencioso',
  talkative: 'Se habla mucho',
  loud: 'Ruidoso',
} as const;

/** Entries of a label table with their keys still typed. */
export const options = <K extends string>(labels: Record<K, string>): [K, string][] =>
  Object.entries(labels) as [K, string][];

export function playersLabel(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  if (min === null) return `Hasta ${max}`;
  if (max === null) return `Desde ${min}`;
  if (min === max) return min === 1 ? '1 jugador' : `${min} jugadores`;
  return `${min} a ${max} jugadores`;
}
