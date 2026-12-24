const PARAM = 'juego';

/** The sheet of a game of mine, from any section. */
export const gameHash = (gameId: string): string => `#/biblioteca?${PARAM}=${gameId}`;

/** The game that the address asks for. Empty when it does not ask for any. */
export const wantedGame = (hash: string): string =>
  new URLSearchParams(hash.split('?')[1] ?? '').get(PARAM) ?? '';
