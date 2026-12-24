import * as z from 'zod/mini';
import type { DesktopScanConfig } from '../../lib/native/desktop.ts';

/** Only on this computer: the paths say how its disks are organized. */
const STORAGE_KEY = 'gamebox:desktop-scan';

export const ROM_PLATFORMS = [
  { id: 'emulator_retro', label: 'Consolas clásicas' },
  { id: 'emulator_switch', label: 'Nintendo Switch' },
  { id: 'emulator_ps3', label: 'PlayStation 3' },
] as const;

const path = z.catch(z.nullable(z.string().check(z.minLength(1))), null);
const enabled = z.catch(z.boolean(), true);
const configSchema = z.object({
  steam: enabled,
  epic: enabled,
  hydra: enabled,
  hydraFolder: path,
  playnite: enabled,
  playniteExport: path,
  romFolders: z.catch(z.array(z.object({ path: z.string().check(z.minLength(1)), platformId: z.enum(ROM_PLATFORMS.map(({ id }) => id)) })), []),
});

export function parseDesktopConfig(raw: string | null): DesktopScanConfig {
  let saved: unknown = {};
  try {
    saved = JSON.parse(raw ?? '{}');
  } catch {
    // Corrupt value: the defaults apply.
  }
  return z.catch(configSchema, () => configSchema.parse({})).parse(saved);
}

export const loadDesktopConfig = () => parseDesktopConfig(localStorage.getItem(STORAGE_KEY));
export const saveDesktopConfig = (config: DesktopScanConfig) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
