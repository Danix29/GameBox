import type {
  AgeTier,
  GameKind,
  LibraryStatus,
  MultiplayerMode,
  SubscriptionSource,
  Visibility,
} from '@gamebox/core/constants';
import { formatDate, formatNumber } from './formats.ts';

export { MOTIVATION_LABELS } from '@gamebox/core/constants';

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

export const AGE_TIER_LABELS: Record<AgeTier, string> = {
  adult_18_plus: '18 o más',
  teen_16_17: '16 o 17',
  teen_12_15: 'De 12 a 15',
  kid_7_11: 'De 7 a 11',
  child_under_7: 'Menos de 7',
  unknown: 'No lo sé',
};

export const EXPERIENCE_LABELS = ['Empieza ahora', 'Juega a veces', 'Normal', 'Juega mucho', 'Lo ha jugado todo'];

/** Entries of a label table with their keys still typed. */
export const options = <K extends string>(labels: Record<K, string>): [K, string][] =>
  Object.entries(labels) as [K, string][];

export function playersLabel(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  if (min === null) return `Hasta ${max} jugadores`;
  if (max === null) return `${min} jugadores o más`;
  if (min === max) return min === 1 ? '1 jugador' : `${min} jugadores`;
  return `${min} a ${max} jugadores`;
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}\u00a0min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)}\u00a0h${rest ? ` ${rest}\u00a0min` : ''}`;
}

/** "1 juego", "3 juegos". */
export const countLabel = (count: number, one: string, many: string): string =>
  `${formatNumber(count)} ${count === 1 ? one : many}`;

let relative: Intl.RelativeTimeFormat | undefined;
const MINUTE = 60_000;

/** «Hace 5 minutos», «ayer»; from a week on, the date. */
export function whenLabel(date: Date, now: Date): string {
  relative ??= new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const minutes = Math.max(0, Math.round((now.getTime() - date.getTime()) / MINUTE));
  if (minutes < 1) return 'ahora mismo';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const midnight = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
  const days = Math.round((midnight(now) - midnight(date)) / (24 * 60 * MINUTE));
  if (days === 0) return relative.format(-Math.round(minutes / 60), 'hour');
  return days < 7 ? relative.format(-days, 'day') : formatDate(date, 'day');
}
