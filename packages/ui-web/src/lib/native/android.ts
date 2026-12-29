import type { PluginListenerHandle } from '@capacitor/core';
import type { CapacitorUpdaterPlugin } from '@capgo/capacitor-updater';
import type { SignedManifest } from './updates.svelte.ts';

interface AppScanner {
  scanInstalledGames(options: { includeUserApps: boolean }): Promise<unknown>;
}
interface AppUpdater {
  getInfo(): Promise<{ versionCode: number; versionName: string }>;
  fetchManifest(): Promise<SignedManifest>;
  installApk(options: { url: string; sha256: string }): Promise<void>;
  addListener(event: 'downloadProgress', listener: (event: { percent: number }) => void): Promise<PluginListenerHandle>;
}
interface SystemBars {
  setTheme(options: { background: string; isDark: boolean }): Promise<void>;
}
export interface UpdateFile {
  version: string;
  url: string;
  sha256: string;
}
type OnProgress = (percent: number) => void;

async function load() {
  const { registerPlugin } = await import('@capacitor/core');
  // Inside an object on purpose: a plugin answers to any method name, and `await` would call its then().
  return {
    scanner: registerPlugin<AppScanner>('AppScanner'),
    updater: registerPlugin<AppUpdater>('AppUpdater'),
    bars: registerPlugin<SystemBars>('SystemBars'),
    ota: registerPlugin<CapacitorUpdaterPlugin>('CapacitorUpdater'),
  };
}
let loading: ReturnType<typeof load> | undefined;
const plugins = () => (loading ??= load());

export const scanInstalledGames = async (includeUserApps: boolean): Promise<unknown> =>
  (await plugins()).scanner.scanInstalledGames({ includeUserApps });

export const readManifest = async (): Promise<SignedManifest> => (await plugins()).updater.fetchManifest();

export const nativeVersionCode = async (): Promise<number> => (await (await plugins()).updater.getInfo()).versionCode;

export const setSystemBars = async (background: string, isDark: boolean): Promise<void> =>
  (await plugins()).bars.setTheme({ background, isDark });

/** Without this call in time, the updater goes back to the last interface that worked. */
export async function confirmHealthyStart(): Promise<void> {
  await (await plugins()).ota.notifyAppReady();
}

/** Downloads the interface, checks its SHA-256 and reloads the app with it. */
export async function applyInterface({ version, url, sha256 }: UpdateFile, onprogress: OnProgress): Promise<void> {
  const { ota } = await plugins();
  const listener = await ota.addListener('download', ({ percent }) => onprogress(percent));
  try {
    const { id } = await ota.download({ version, url, checksum: sha256 });
    await ota.set({ id });
  } finally {
    await listener.remove();
  }
}

/** Kotlin downloads the APK, checks its SHA-256 and hands it to the installer of Android. */
export async function installApp({ url, sha256 }: UpdateFile, onprogress: OnProgress): Promise<void> {
  const { updater } = await plugins();
  const listener = await updater.addListener('downloadProgress', ({ percent }) => onprogress(percent));
  try {
    await updater.installApk({ url, sha256 });
  } finally {
    await listener.remove();
  }
}
