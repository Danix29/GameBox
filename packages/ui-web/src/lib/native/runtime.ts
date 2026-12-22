export type Runtime = 'web' | 'android' | 'desktop';

/** Each native shell leaves its own object in the page before any script runs. */
export function detectRuntime(scope: object): Runtime {
  if ('__TAURI_INTERNALS__' in scope) return 'desktop';
  const { Capacitor } = scope as { Capacitor?: { isNativePlatform?: () => boolean } };
  return Capacitor?.isNativePlatform?.() ? 'android' : 'web';
}

export const runtime = detectRuntime(globalThis);
