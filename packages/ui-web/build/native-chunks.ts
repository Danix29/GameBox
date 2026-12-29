/** Code that only the native apps run. The web never asks for it nor keeps it offline. */
export const NATIVE_FOLDER = 'assets/native';

const NATIVE_MODULES = [
  /@(capacitor|tauri-apps)[/\\]/,
  /src[/\\]lib[/\\]native[/\\](?!runtime)/,
  // The signature of the updates, with its cryptography.
  /core[/\\]src[/\\]ota-/,
  /@noble[/\\]/,
  /src[/\\]modules[/\\]devices[/\\](?!DevicesPage|WebDevices)/,
];

const isNative = (id: string): boolean => NATIVE_MODULES.some((pattern) => pattern.test(id));

interface Graph {
  getModuleInfo: (id: string) => { isEntry: boolean; importers: readonly string[]; importedIds: readonly string[] } | null;
}

/** Follows plain imports, up or down, until one module passes the test. */
function reaches(
  id: string,
  graph: Graph,
  direction: 'importers' | 'importedIds',
  test: (id: string) => boolean,
): boolean {
  const pending = [id];
  const seen = new Set(pending);
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (test(next)) return true;
    for (const other of graph.getModuleInfo(next)?.[direction] ?? []) {
      if (seen.has(other)) continue;
      seen.add(other);
      pending.push(other);
    }
  }
  return false;
}

const LIBRARY = /[/\\]node_modules[/\\]/;
/** The buttons, covers and windows of every screen: one file with all their styles. */
const COMPONENT_STYLES = /src[/\\]lib[/\\]components[/\\]/;
/** Heaviest first. */
const FAMILIES = [
  ['account', /[/\\]node_modules[/\\]@supabase[/\\]/],
  ['data', /[/\\]node_modules[/\\]dexie[/\\]/],
  ['rules', /[/\\]node_modules[/\\]zod[/\\]/],
] as const;

/**
 * What several screens share travels in a few files instead of a hundred crumbs, sorted by the
 * libraries it needs: a die never brings the database. The first paint and the native code stay
 * out, because the web must not wait for more than it shows.
 */
export function sharedChunk(id: string, graph: Graph): string | null {
  if (isNative(id) || LIBRARY.test(id)) return null;
  if (id.endsWith('.css')) return COMPONENT_STYLES.test(id) ? 'look' : null;
  if (reaches(id, graph, 'importers', (other) => graph.getModuleInfo(other)?.isEntry ?? false)) return null;
  if (reaches(id, graph, 'importedIds', isNative)) return null;
  const family = FAMILIES.find(([, pattern]) => reaches(id, graph, 'importedIds', (other) => pattern.test(other)));
  return family?.[0] ?? 'common';
}

export const SHARED_CODE = {
  name: sharedChunk,
  /** With fewer, it belongs to those screens. */
  minShareCount: 6,
  // Otherwise the libraries that they import would come in too.
  includeDependenciesRecursively: false,
};

/**
 * The bundler only joins modules that are always used together, so one native module makes
 * the whole chunk native. scripts/check-bundle.mjs checks that the web needs none of them.
 */
export const chunkFolder = (moduleIds: readonly string[]): string =>
  moduleIds.some(isNative) ? NATIVE_FOLDER : 'assets';
