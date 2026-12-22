/** Code that only the native apps run. The web never asks for it nor keeps it offline. */
export const NATIVE_FOLDER = 'assets/native';

const NATIVE_MODULES = [
  /@(capacitor|tauri-apps)[/\\]/,
  /src[/\\]lib[/\\]native[/\\](?!runtime)/,
  /src[/\\]modules[/\\]devices[/\\](?!DevicesPage|WebDevices)/,
];

/**
 * The bundler only joins modules that are always used together, so one native module makes
 * the whole chunk native. scripts/check-bundle.mjs checks that the web needs none of them.
 */
export const chunkFolder = (moduleIds: readonly string[]): string =>
  moduleIds.some((id) => NATIVE_MODULES.some((pattern) => pattern.test(id))) ? NATIVE_FOLDER : 'assets';
