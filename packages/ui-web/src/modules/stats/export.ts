import { formatCsv, type PlaySession } from '@gamebox/core';
import { toLocalInput } from '../../lib/dates.ts';
import { downloadText } from '../../lib/download.ts';

const HEADERS = ['Fecha', 'Juego', 'Minutos', 'Tipo', 'Resultado', 'Quién ha ganado', 'Quién ha jugado', 'Puntos', 'Notas'];

export const matchesToCsv = (sessions: readonly PlaySession[]): string =>
  formatCsv([
    HEADERS,
    ...sessions.map(({ played_at, game, duration_actual_min, is_coop, coop_won, participants, notes }) => [
      toLocalInput(new Date(played_at)).replace('T', ' '),
      game?.title ?? null,
      duration_actual_min,
      is_coop ? 'Cooperativa' : 'Competitiva',
      coop_won === null ? null : coop_won ? 'Ganada' : 'Perdida',
      participants.flatMap(({ is_winner, name }) => (is_winner ? [name] : [])).join(', '),
      participants.map(({ name }) => name).join(', '),
      participants.flatMap(({ name, score }) => (score === null ? [] : [`${name}: ${score}`])).join(', '),
      notes,
    ]),
  ]);

export const downloadMatches = (sessions: readonly PlaySession[]): void =>
  downloadText('gamebox-partidas.csv', matchesToCsv(sessions), 'text/csv');
