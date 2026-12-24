import { BUILTIN_SLUGS, type BuiltinSlug } from '@gamebox/core/constants';
import { webLink } from './web-link.ts';

export const AREAS = ['mesa', 'fiesta', 'quedadas'] as const;
export const TABLE_TOOLS = ['dados', 'marcador', 'contadores', 'inicial', 'reloj', 'equipos', 'notas'] as const;
export const HANGOUT_TOOLS = ['gastos', 'torneos', 'votaciones', 'listas', 'sorteos'] as const;
export type Area = (typeof AREAS)[number];
export type TableTool = (typeof TABLE_TOOLS)[number];
export type HangoutTool = (typeof HANGOUT_TOOLS)[number];

export type ToolboxView =
  | { name: 'menu'; area: Area; code: string }
  | { name: 'table'; tool: TableTool; roomId: string | null }
  | { name: 'party'; game: BuiltinSlug; roomId: string | null }
  | { name: 'packs'; game: BuiltinSlug }
  | { name: 'hangout'; tool: HangoutTool };

const BASE = '#/utilitarios';
/** The tools that can be shared, by the name that the server gives to their rooms. */
const LIVE_TOOLS = { dice: 'dados', score: 'marcador', counters: 'contadores', clock: 'reloj' } as const;
type LiveTool = keyof typeof LIVE_TOOLS;

const pick = <T extends string>(options: readonly T[], value: string | null): T | undefined =>
  options.find((option) => option === value);

/** The address decides what is on the screen, so going back and reloading just work. */
export function parseToolbox(hash: string): ToolboxView {
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  const room = query.get('mesa');
  const roomId = room !== null && /^[0-9a-f-]{36}$/.test(room) ? room : null;
  const tool = pick(TABLE_TOOLS, query.get('util'));
  if (tool) return { name: 'table', tool, roomId };
  const game = pick(BUILTIN_SLUGS, query.get('juego'));
  if (game) return { name: 'party', game, roomId };
  const packs = pick(BUILTIN_SLUGS, query.get('packs'));
  if (packs) return { name: 'packs', game: packs };
  const hangout = pick(HANGOUT_TOOLS, query.get('quedada'));
  if (hangout) return { name: 'hangout', tool: hangout };
  const code = /^[A-Z0-9]{10}$/.exec(query.get('sala')?.toUpperCase() ?? '')?.[0] ?? '';
  return { name: 'menu', area: pick(AREAS, query.get('ver')) ?? 'mesa', code };
}

export function toolboxHash(view: ToolboxView): string {
  const withRoom = (query: string, roomId: string | null) =>
    `${BASE}?${query}${roomId === null ? '' : `&mesa=${roomId}`}`;
  switch (view.name) {
    case 'menu':
      if (view.code) return `${BASE}?sala=${view.code}`;
      return view.area === 'mesa' ? BASE : `${BASE}?ver=${view.area}`;
    case 'table':
      return withRoom(`util=${view.tool}`, view.roomId);
    case 'party':
      return withRoom(`juego=${view.game}`, view.roomId);
    case 'packs':
      return `${BASE}?packs=${view.game}`;
    case 'hangout':
      return `${BASE}?quedada=${view.tool}`;
  }
}

/** Where a room is played, by what the server says it is for. */
export const roomHash = (game: LiveTool | BuiltinSlug, roomId: string): string =>
  game in LIVE_TOOLS
    ? toolboxHash({ name: 'table', tool: LIVE_TOOLS[game as LiveTool], roomId })
    : toolboxHash({ name: 'party', game: game as BuiltinSlug, roomId });

/** Opens the app with the code already typed. Joining still takes a tap. */
export const tableInvite = (code: string): string =>
  webLink(toolboxHash({ name: 'menu', area: 'mesa', code }));
