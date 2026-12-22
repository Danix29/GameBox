import { z } from 'zod';
import { readTool, writeTool } from './tool-store.ts';

const KEY = 'names';
const namesSchema = z.array(z.string().max(40)).min(1).max(20);

/** The people at this table, typed once for every tool and game. */
export const readNames = async (): Promise<string[]> =>
  (await readTool(KEY, namesSchema)) ?? ['Jugador 1', 'Jugador 2', 'Jugador 3', 'Jugador 4'];
export const saveNames = (names: readonly string[]) => writeTool(KEY, [...names]);

/** The first "Jugador N" that is free. */
export function nextName(names: readonly string[]): string {
  let number = names.length + 1;
  while (names.includes(`Jugador ${number}`)) number += 1;
  return `Jugador ${number}`;
}
