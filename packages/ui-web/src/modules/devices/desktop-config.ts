import { z } from 'zod';
import type { DesktopScanConfig } from '../../lib/native/desktop.ts';

/** Only on this computer: the paths say how its disks are organized. */
const STORAGE_KEY = 'gamebox:desktop-scan';

export const ROM_PLATFORMS = [
  { id: 'emulator_retro', label: 'Consolas clásicas' },
  { id: 'emulator_switch', label: 'Nintendo Switch' },
  { id: 'emulator_ps3', label: 'PlayStation 3' },
] as const;

const path = z.string().min(1).nullable().catch(null);
const enabled = z.boolean().catch(true);
const configSchema = z.object({
  steam: enabled,
  epic: enabled,
  hydra: enabled,
  hydraFolder: path,
  playnite: enabled,
  playniteExport: path,
  romFolders: z
    .array(z.object({ path: z.string().min(1), platformId: z.enum(ROM_PLATFORMS.map(({ id }) => id)) }))
    .catch([]),
});

export function parseDesktopConfig(raw: string | null): DesktopScanConfig {
  let saved: unknown = {};
  try {
    saved = JSON.parse(raw ?? '{}');
  } catch {
    // Corrupt value: the defaults apply.
  }
  return configSchema.catch(() => configSchema.parse({})).parse(saved);
}

export const loadDesktopConfig = () => parseDesktopConfig(localStorage.getItem(STORAGE_KEY));
export const saveDesktopConfig = (config: DesktopScanConfig) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
