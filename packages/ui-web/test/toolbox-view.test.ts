import { BUILTIN_SLUGS } from '@gamebox/core/constants';
import { expect, it } from 'vitest';
import {
  AREAS, HANGOUT_TOOLS, parseToolbox, roomHash, TABLE_TOOLS, tableInvite, toolboxHash, type ToolboxView,
} from '../src/lib/toolbox-view.ts';

const ROOM = '00000000-0000-4000-8000-000000000001';

it('goes from the screen to the address and back', () => {
  const views: ToolboxView[] = [
    ...AREAS.map((area): ToolboxView => ({ name: 'menu', area, code: '' })),
    { name: 'menu', area: 'mesa', code: 'ABCDEFGH23' },
    ...[null, ROOM].flatMap((roomId): ToolboxView[] => [
      ...TABLE_TOOLS.map((tool): ToolboxView => ({ name: 'table', tool, roomId })),
      ...BUILTIN_SLUGS.map((game): ToolboxView => ({ name: 'party', game, roomId })),
    ]),
    ...BUILTIN_SLUGS.map((game): ToolboxView => ({ name: 'packs', game })),
    ...HANGOUT_TOOLS.map((tool): ToolboxView => ({ name: 'hangout', tool })),
  ];
  for (const view of views) expect(parseToolbox(toolboxHash(view))).toEqual(view);
});

it('opens the menu when the address makes no sense', () => {
  const menu = { name: 'menu', area: 'mesa', code: '' };
  for (const hash of ['', '#/utilitarios?util=nada', '#/utilitarios?juego=<b>', '#/utilitarios?sala=corto', '#/utilitarios?ver=x']) {
    expect(parseToolbox(hash)).toEqual(menu);
  }
  expect(parseToolbox('#/utilitarios?util=dados&mesa=../otra')).toEqual({ name: 'table', tool: 'dados', roomId: null });
});

it('takes a room to its tool or its game', () => {
  expect(roomHash('score', ROOM)).toBe(`#/utilitarios?util=marcador&mesa=${ROOM}`);
  expect(roomHash('tabu', ROOM)).toBe(`#/utilitarios?juego=tabu&mesa=${ROOM}`);
});

it('invites with the code already typed', () => {
  Object.assign(globalThis, { location: { origin: 'https://gamebox.example', pathname: '/' } });
  expect(tableInvite('ABCDEFGH23')).toBe('https://gamebox.example/#/utilitarios?sala=ABCDEFGH23');
});
