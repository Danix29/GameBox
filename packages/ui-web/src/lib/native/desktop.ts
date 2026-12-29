import type { SignedManifest } from './updates.svelte.ts';

/** Mirrors ScanConfig in apps/desktop-agent/src-tauri/src/commands.rs. */
export interface DesktopScanConfig {
  steam: boolean;
  epic: boolean;
  hydra: boolean;
  hydraFolder: string | null;
  playnite: boolean;
  playniteExport: string | null;
  romFolders: { path: string; platformId: string }[];
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

export const scanComputer = (config: DesktopScanConfig) => call<unknown>('scan_pc_sources', { config });
export const readManifest = () => call<SignedManifest>('fetch_update_manifest');

/** Each one opens a dialog of the system. Null when the person closes it. */
export const pickRomFolder = () => call<string | null>('pick_rom_folder');
export const pickHydraFolder = () => call<string | null>('pick_hydra_folder');
export const pickPlayniteExport = () => call<string | null>('pick_playnite_export');
