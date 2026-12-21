import type { Motivation } from '@gamebox/core/constants';

/** Solid 24x24 glyphs drawn for GameBox, apart from the shared ones so they load on demand. */
export const MOTIVATION_ICONS: Record<Motivation, string> = {
  risas_caos:
    'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zM8.500 6.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm7 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zM6 12.500h12a6 6 0 0 1-12 0z',
  estrategia_cerebro:
    'M5 2h3.500v2.500h1.800V2h3.400v2.500h1.800V2H19v7l-2.500 2v6H19v5H5v-5h2.500v-6L5 9z',
  cooperativo_equipo:
    'M3 7h5.300a2.800 2.800 0 1 1 5.400 0H18v4.300a2.800 2.800 0 1 1 0 5.400V22H3v-5.300a2.800 2.800 0 1 0 0-5.400z',
  historia_inmersion:
    'M2 4c3.500-.8 7-.4 9 1.500V20c-2-1.700-5.500-2-9-1.300zM22 4c-3.500-.8-7-.4-9 1.500V20c2-1.700 5.500-2 9-1.300z',
  cozy_relax:
    'M3 9h14v1.500h1.500a3.500 3.500 0 0 1 0 7h-2.200A6 6 0 0 1 11 21H9a6 6 0 0 1-6-6zm14 3.500v3h1.500a1.500 1.500 0 0 0 0-3zM6 2h2.500v5H6zm5 0h2.500v5H11z',
  tension_competitiva:
    'M6 2h12v2h4v3a5 5 0 0 1-4.700 5 6 6 0 0 1-3.800 3v3H17v4H7v-4h3.500v-3a6 6 0 0 1-3.800-3A5 5 0 0 1 2 7V4h4zM4 6v1a3 3 0 0 0 2 2.800V6zm14 0v3.800A3 3 0 0 0 20 7V6z',
  reflejos_accion: 'M14 1L4 14h6l-2 9L20 9h-7z',
  deduccion_faroleo:
    'M2 6c3-1 5.500-.2 10 1 4.500-1.200 7-2 10-1 .8 6-1.500 12-6 12-2 0-3-1.500-4-3-1 1.500-2 3-4 3C3.500 18 1.200 12 2 6zm3.500 4.500c1.500 2 3.500 2.200 5 .8-1.300-1.600-3.200-1.900-5-.8zm13 0c-1.800-1.100-3.700-.8-5 .8 1.500 1.400 3.500 1.200 5-.8z',
  creatividad_dibujo: 'M16.500 2L22 7.500 8 21.500 2 22l.5-6zM14.500 6.800l2.700 2.700 1.600-1.600-2.700-2.700z',
  rapido_filler:
    'M9 1h6v3h-1.500v1.200a8.500 8.500 0 1 1-3 0V4H9zm1.500 7.500V15H17v-2.500h-4v-4z',
};
