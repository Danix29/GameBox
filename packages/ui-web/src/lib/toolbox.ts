import type { BuiltinSlug } from '@gamebox/core/constants';
import type { Component } from 'svelte';
import { ICONS } from './icons.ts';
import { toolboxHash, type Area, type HangoutTool, type TableTool, type ToolboxView } from './toolbox-view.ts';

export interface Tool {
  label: string;
  hint: string;
  /** Solid 24x24 glyph. */
  icon: string;
}

export const TABLE: Readonly<Record<TableTool, Tool>> = {
  dados: { label: 'Dados', hint: 'De 4 a 100 caras', icon: ICONS.die },
  marcador: { label: 'Marcador', hint: 'Puntos y rondas', icon: 'M9 3h6v18H9zM2 10h6v11H2zM16 13h6v8h-6z' },
  contadores: {
    label: 'Vidas',
    hint: 'Y recursos',
    icon: 'M12 21.500S2 15.200 2 8.300A5.300 5.300 0 0 1 12 5.900a5.300 5.300 0 0 1 10 2.400c0 6.900-10 13.200-10 13.200z',
  },
  inicial: {
    label: '¿Quién empieza?',
    hint: 'Un dedo cada uno',
    icon: 'M10 2a2 2 0 0 1 2 2v6l6.500 1.600a2.500 2.500 0 0 1 1.900 2.800L19.500 22H9L4 14.500a1.800 1.800 0 0 1 2.700-2.300L8 13.300V4a2 2 0 0 1 2-2z',
  },
  reloj: { label: 'Reloj', hint: 'Turnos como en ajedrez', icon: ICONS.hourglass },
  equipos: { label: 'Equipos', hint: 'Al azar o igualados', icon: ICONS.people },
  notas: {
    label: 'Notas',
    hint: 'Cuadrícula de pistas',
    icon: 'M4 2h16v20H4zM7 6v3h4V6zM13 6v3h4V6zM7 11v3h4v-3zM13 11v3h4v-3zM7 16v3h4v-3zM13 16v3h4v-3z',
  },
};

export const PARTY: Readonly<Record<BuiltinSlug, Tool>> = {
  impostor: {
    label: 'Impostor',
    hint: 'Uno no sabe la palabra',
    icon: 'M2 7c3-2 7-2 10 0 3-2 7-2 10 0 0 6-2 10-6 10-2 0-3-2-4-2s-2 2-4 2c-4 0-6-4-6-10zM6 10c0 2 1.500 3 4 2.500C9.500 10.500 8 9.500 6 10zM18 10c-2-.5-3.500.5-4 2.500 2.500.5 4-.5 4-2.500z',
  },
  tabu: {
    label: 'Tabú',
    hint: 'Sin decir las prohibidas',
    icon: 'M3 3h18v13H11l-5 5v-5H3zM9.500 5.500L8 7l2.500 2.500L8 12l1.500 1.500L12 11l2.500 2.500L16 12l-2.500-2.500L16 7l-1.500-1.500L12 8z',
  },
  pictionary: {
    label: 'Pictionary',
    hint: 'Dibuja y que lo adivinen',
    icon: 'M16.500 2.500l5 5L8 21l-6 1 1-6zM14 7.200l2.800 2.800 1.500-1.500-2.800-2.800z',
  },
  mimica: {
    label: 'Mímica',
    hint: 'Con gestos y sin hablar',
    icon: 'M12 1.500a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM3 4.500L5.500 3 9 9h6l3.500-6L21 4.500l-5 8V22h-3v-6h-2v6H8v-9.500z',
  },
  quien_soy: {
    label: 'Quién soy',
    hint: 'Todos lo saben menos tú',
    icon: 'M5 2h14v20H5zM8.500 9H11c0-2 2.500-1.700 2 .200-.4 1.300-2.300 1.800-2.300 4h2.500c0-1.500 2.600-2.200 2.600-4.800 0-4.400-7.300-4.200-7.300.600zM10.700 15h2.600v2.600h-2.600z',
  },
  espia: {
    label: 'Espía',
    hint: 'Uno no sabe dónde está',
    icon: 'M10 2a8 8 0 0 1 6.400 12.800l5.600 5.600-2.600 2.600-5.600-5.600A8 8 0 1 1 10 2zM10 5.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9z',
  },
  hombres_lobo: { label: 'Hombres Lobo', hint: 'El pueblo contra los lobos', icon: 'M15 2a10 10 0 1 0 7 14A9.500 9.500 0 0 1 15 2z' },
  codenames: {
    label: 'Codenames',
    hint: 'Una pista, varias palabras',
    icon: 'M2 3h6v5H2zM9 3h6v5H9zM16 3h6v5h-6zM2 10h6v5H2zM9 10h6v5H9zM11 11.500v2h2v-2zM16 10h6v5h-6zM2 17h6v5H2zM9 17h6v5H9zM16 17h6v5h-6z',
  },
};

export const HANGOUTS: Readonly<Record<HangoutTool, Tool>> = {
  gastos: {
    label: 'Gastos',
    hint: 'Quién paga a quién',
    icon: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM16 7.200a6 6 0 0 0-8.800 3.300H6v2h1a6 6 0 0 0 9 4.300l-1.200-2a3.600 3.600 0 0 1-5.300-2.300H13v-2H9.500a3.600 3.600 0 0 1 5.300-1.300z',
  },
  torneos: { label: 'Torneos', hint: 'Eliminatoria o liga', icon: ICONS.trophy },
  votaciones: {
    label: 'Votaciones',
    hint: 'Fecha, comida o sitio',
    icon: 'M3 3h18v18H3zM10.500 17L18 8.500l-2.200-1.900L10.300 13l-2.500-2.300-1.900 2.100z',
  },
  listas: {
    label: 'Qué trae cada uno',
    hint: 'Lista para repartirse',
    icon: 'M3 4h4v4H3zM9 5h12v2.500H9zM3 10h4v4H3zM9 11h12v2.500H9zM3 16h4v4H3zM9 17h12v2.500H9z',
  },
  sorteos: {
    label: 'Sorteos',
    hint: 'Un nombre del sombrero',
    icon: 'M2.500 8H11v4H2.500zM13 8h8.500v4H13zM4 13.500h7V22H4zM13 13.500h7V22h-7zM12 7C7.500 7 5.500 5.500 6.200 3.500S11 2 12 6c1-4 5.100-4.500 5.800-2.500S16.500 7 12 7z',
  },
};

export const AREA_LABELS: Readonly<Record<Area, string>> = { mesa: 'Mesa', fiesta: 'Party Games', quedadas: 'Quedadas' };

export interface Compartment extends Tool {
  href: string;
}
const list = <K extends string>(tools: Readonly<Record<K, Tool>>, toView: (key: K) => ToolboxView): Compartment[] =>
  (Object.entries(tools) as [K, Tool][]).map(([key, tool]) => ({ ...tool, href: toolboxHash(toView(key)) }));

export const listCompartments = (area: Area): Compartment[] => {
  if (area === 'mesa') return list(TABLE, (tool) => ({ name: 'table', tool, roomId: null }));
  if (area === 'fiesta') return list(PARTY, (game) => ({ name: 'party', game, roomId: null }));
  return list(HANGOUTS, (tool) => ({ name: 'hangout', tool }));
};

type Loader<Props extends Record<string, unknown>> = () => Promise<{ default: Component<Props> }>;

/** Nothing here is downloaded until someone opens it. */
export const SHARED_SCREENS: Readonly<Partial<Record<TableTool, Loader<{ roomId: string | null }>>>> = {
  dados: () => import('../modules/utilities/Dice.svelte'),
  marcador: () => import('../modules/utilities/Score.svelte'),
  contadores: () => import('../modules/utilities/Counters.svelte'),
  reloj: () => import('../modules/utilities/Clock.svelte'),
};
/** These make no sense with several phones. */
export const SOLO_SCREENS: Readonly<Partial<Record<TableTool, Loader<Record<string, never>>>>> = {
  inicial: () => import('../modules/utilities/StartingPlayer.svelte'),
  equipos: () => import('../modules/utilities/Teams.svelte'),
  notas: () => import('../modules/utilities/Notes.svelte'),
};
export const loadParty: Loader<{ game: BuiltinSlug; roomId: string | null }> = () =>
  import('../modules/party/Party.svelte');
export const loadPacks: Loader<{ game: BuiltinSlug }> = () => import('../modules/party/PackManager.svelte');
export const loadHangout: Loader<{ tool: HangoutTool }> = () => import('../modules/hangouts/Hangout.svelte');
