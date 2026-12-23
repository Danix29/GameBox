/** In codenames the first two are the colors of the board. */
export const TEAM_COLORS = [
  { name: 'Rojo', face: 'var(--red)', ink: '#ffffff' },
  { name: 'Azul', face: 'var(--blue)', ink: '#ffffff' },
  { name: 'Verde', face: 'var(--green)', ink: '#ffffff' },
  { name: 'Amarillo', face: 'var(--yellow)', ink: '#120a24' },
  { name: 'Morado', face: 'var(--purple)', ink: '#ffffff' },
  { name: 'Naranja', face: 'var(--orange)', ink: '#ffffff' },
] as const;
export const teamName = (index: number): string => `Equipo ${TEAM_COLORS[index % TEAM_COLORS.length]?.name.toLowerCase()}`;
