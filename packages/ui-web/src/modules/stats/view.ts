export const TABS = [
  { id: 'resumen', label: 'Estadísticas' },
  { id: 'historial', label: 'Historial' },
  { id: 'prestamos', label: 'Préstamos' },
  { id: 'logros', label: 'Logros' },
] as const;
export type TabId = (typeof TABS)[number]['id'];

export type StatsView =
  | { name: 'tab'; tab: TabId }
  | { name: 'new' }
  | { name: 'edit'; id: string };

const BASE = '#/partidas';

/** The address decides what is on the screen, so going back and reloading just work. */
export function parseView(hash: string): StatsView {
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  const id = query.get('editar');
  if (id !== null && /^[0-9a-f-]{36}$/.test(id)) return { name: 'edit', id };
  const wanted = query.get('ver');
  if (wanted === 'nueva') return { name: 'new' };
  return { name: 'tab', tab: TABS.find((tab) => tab.id === wanted)?.id ?? 'resumen' };
}

export function viewHash(view: StatsView): string {
  switch (view.name) {
    case 'new':
      return `${BASE}?ver=nueva`;
    case 'edit':
      return `${BASE}?editar=${view.id}`;
    case 'tab':
      return view.tab === 'resumen' ? BASE : `${BASE}?ver=${view.tab}`;
  }
}

export function openView(view: StatsView): void {
  location.hash = viewHash(view);
}
