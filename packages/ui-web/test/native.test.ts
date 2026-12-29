import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCsp } from '../build/csp.ts';
import { chunkFolder, NATIVE_FOLDER } from '../build/native-chunks.ts';
import * as android from '../src/lib/native/android.ts';
import * as desktop from '../src/lib/native/desktop.ts';
import { nativeErrorCode, toNativeError } from '../src/lib/native/errors.ts';
import { detectRuntime } from '../src/lib/native/runtime.ts';
import { APP_VERSION, updates } from '../src/lib/native/updates.svelte.ts';
import { removeServiceWorkers } from '../src/lib/service-worker.ts';

type Method = (...args: unknown[]) => Promise<unknown>;
const native = vi.hoisted(() => ({
  runtime: 'android',
  methods: {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
  calls: [] as string[],
  invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(),
  verify: vi.fn<(manifest: string, signature: string) => string>(),
}));

vi.mock('../src/lib/native/runtime.ts', async (original) => ({
  ...(await original<typeof import('../src/lib/native/runtime.ts')>()),
  get runtime() { return native.runtime; },
}));
// Like the real one: a plugin has every method, `then` included.
vi.mock('@capacitor/core', () => ({
  registerPlugin: (plugin: string) =>
    new Proxy({}, {
      get: (_, method) => (...args: unknown[]) => {
        const name = `${plugin}.${String(method)}`;
        native.calls.push(name);
        return native.methods[name]?.(...args) ?? Promise.reject(new Error(`${name} is not implemented`));
      },
    }),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
// The real one is tested in packages/core, with keys that no app trusts.
vi.mock('@gamebox/core/ota-signature', async (original) => ({
  ...(await original<typeof import('@gamebox/core/ota-signature')>()),
  checkManifestSignature: native.verify,
}));

const HASH = 'a'.repeat(64);
const download = (file: string, version = '99.0.0') =>
  `https://github.com/Danix29/GameBox/releases/download/v${version}/${file}`;
const manifest = (changes: object = {}) =>
  JSON.stringify({
    schemaVersion: 1,
    version: '99.0.0',
    publishedAt: '2026-12-22T10:00:00.000Z',
    web: { url: download('web-bundle.zip'), sha256: HASH },
    minNativeVersionCode: 500,
    android: { versionCode: 990_000, versionName: '99.0.0', url: download('GameBox.apk'), sha256: HASH },
    desktop: { url: download('GameBox-setup.exe'), sha256: HASH },
    ...changes,
  });
const signed = (text = manifest()) => ({ manifest: text, signature: 'signature' });
const coded = (code: string) => Object.assign(new Error(code), { code });
const listen = (percent: number): Method => (_event, listener) => {
  (listener as (event: { percent: number }) => void)({ percent });
  return Promise.resolve({ remove: () => Promise.resolve(native.calls.push('removed')) });
};

beforeEach(() => {
  native.runtime = 'android';
  native.calls.length = 0;
  native.invoke.mockReset();
  native.verify.mockReset().mockReturnValue('valid');
  native.methods = {
    'AppUpdater.fetchManifest': () => Promise.resolve(signed()),
    'AppUpdater.getInfo': () => Promise.resolve({ versionCode: 500, versionName: '0.5.0' }),
  };
  updates.decision = null;
  vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('where the page runs', () => {
  it('only trusts what the native shells leave in the page', () => {
    expect(detectRuntime({})).toBe('web');
    expect(detectRuntime({ __TAURI_INTERNALS__: {} })).toBe('desktop');
    expect(detectRuntime({ Capacitor: { isNativePlatform: () => true } })).toBe('android');
    // The library of Capacitor, loaded in a browser.
    expect(detectRuntime({ Capacitor: { isNativePlatform: () => false } })).toBe('web');
    expect(detectRuntime({ Capacitor: {} })).toBe('web');
  });

  it('puts native code in a folder of its own', () => {
    const page = '/repo/packages/ui-web/src/modules/devices/DevicesPage.svelte';
    expect(chunkFolder([page, '/repo/packages/ui-web/src/lib/native/runtime.ts'])).toBe('assets');
    expect(chunkFolder([])).toBe('assets');
    for (const id of [
      '/repo/node_modules/@capacitor/core/dist/index.js',
      'C:\\repo\\node_modules\\@tauri-apps\\api\\core.js',
      '/repo/packages/ui-web/src/lib/native/shell.ts',
      '/repo/packages/ui-web/src/modules/devices/NativeDevices.svelte',
    ]) expect(chunkFolder([id, '/repo/other.ts']), id).toBe(NATIVE_FOLDER);
  });

  it('opens the way to Rust only in the desktop app', () => {
    const sources = { supabaseUrl: 'https://x.supabase.co', proxyUrl: undefined };
    expect(buildCsp(sources)).not.toContain('ipc');
    expect(buildCsp({ ...sources, isDesktop: true })).toContain("connect-src 'self' https://x.supabase.co wss://x.supabase.co ipc: http://ipc.localhost https://ipc.localhost;");
    expect(buildCsp({ ...sources, isDesktop: true })).toContain("script-src 'self';");
  });

  it('removes the worker and the files of a web version', async () => {
    const unregister = vi.fn(() => Promise.resolve(true));
    const remove = vi.fn(() => Promise.resolve(true));
    const getRegistrations = vi.fn(() => Promise.resolve([{ unregister }]));
    vi.stubGlobal('navigator', { serviceWorker: { getRegistrations } });
    vi.stubGlobal('caches', { keys: () => Promise.resolve(['a', 'b']), delete: remove });
    await removeServiceWorkers();
    expect(unregister).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledTimes(2);

    getRegistrations.mockResolvedValueOnce([]);
    await removeServiceWorkers();
    expect(remove).toHaveBeenCalledTimes(2);
    vi.stubGlobal('navigator', {});
    await removeServiceWorkers();
  });
});

describe('errors of the native side', () => {
  it('reads the code of both platforms', () => {
    expect(nativeErrorCode('offline')).toBe('offline');
    expect(nativeErrorCode(coded('busy'))).toBe('busy');
    expect(nativeErrorCode(new Error('busy'))).toBe('');
    expect(nativeErrorCode(undefined)).toBe('');
  });
  it('explains the known ones and leaves the rest alone', () => {
    expect(toNativeError('hash_mismatch')).toMatchObject({ name: 'UserError' });
    const strange = new Error('strange');
    expect(toNativeError(strange)).toBe(strange);
  });
});

describe('bridge', () => {
  it('never waits for a plugin as if it were a promise', async () => {
    native.methods['AppScanner.scanInstalledGames'] = (options) => Promise.resolve({ apps: [], options });
    expect(await android.scanInstalledGames(true)).toEqual({ apps: [], options: { includeUserApps: true } });
    expect(native.calls).toEqual(['AppScanner.scanInstalledGames']);
  });
  it('sends to Rust the names it expects', async () => {
    native.invoke.mockResolvedValue({ sources: [] });
    const config = {
      steam: true, epic: false, hydra: false, hydraFolder: null, playnite: false, playniteExport: null, romFolders: [],
    };
    await desktop.scanComputer(config);
    expect(native.invoke).toHaveBeenCalledWith('scan_pc_sources', { config });
  });
});

describe('updates', () => {
  it('knows its own version', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('installs an interface with its hash, shows the progress and stops listening', async () => {
    const seen: (number | null)[] = [];
    native.methods['CapacitorUpdater.addListener'] = listen(40);
    native.methods['CapacitorUpdater.download'] = (options) => {
      seen.push(updates.progress);
      expect(options).toEqual({ version: '99.0.0', url: download('web-bundle.zip'), checksum: HASH });
      return Promise.resolve({ id: 'bundle' });
    };
    native.methods['CapacitorUpdater.set'] = (options) => {
      expect(options).toEqual({ id: 'bundle' });
      return Promise.resolve();
    };
    await updates.check();
    expect(updates.decision).toMatchObject({ action: 'ota', version: '99.0.0' });
    await updates.install();
    expect(seen).toEqual([40]);
    expect(updates.progress).toBeNull();
    expect(native.calls.slice(-2)).toEqual(['CapacitorUpdater.set', 'removed']);
  });

  it('never applies an interface that failed its check', async () => {
    native.methods['CapacitorUpdater.addListener'] = listen(100);
    native.methods['CapacitorUpdater.download'] = () => Promise.reject(new Error('Checksum failed'));
    await updates.check();
    await expect(updates.install()).rejects.toMatchObject({ name: 'UserError' });
    expect(native.calls).not.toContain('CapacitorUpdater.set');
    expect(native.calls.at(-1)).toBe('removed');
    expect(updates.progress).toBeNull();
  });

  it('asks for the APK when the interface needs a newer app', async () => {
    native.methods['AppUpdater.fetchManifest'] = () => Promise.resolve(signed(manifest({ minNativeVersionCode: 501 })));
    native.methods['AppUpdater.addListener'] = listen(10);
    native.methods['AppUpdater.installApk'] = (options) => {
      expect(options).toEqual({ url: download('GameBox.apk'), sha256: HASH });
      return Promise.reject(coded('permission_needed'));
    };
    await updates.check();
    expect(updates.decision).toMatchObject({ action: 'native' });
    await expect(updates.install()).rejects.toThrow('Permite que GameBox instale');
    expect(native.calls).not.toContain('CapacitorUpdater.download');
  });

  it('does not ask the network without connection', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await expect(updates.check()).rejects.toMatchObject({ name: 'UserError' });
    expect(native.calls).toEqual([]);
  });

  it('downloads nothing from a strange manifest', async () => {
    for (const text of ['<html>', 'null', manifest({ web: { url: 'https://evil.example/a.zip', sha256: HASH } })]) {
      native.methods['AppUpdater.fetchManifest'] = () => Promise.resolve(signed(text));
      await updates.check();
      expect(updates.decision, text).toEqual({ action: 'invalid' });
      await updates.install();
    }
    expect(native.calls.some((name) => /download|installApk/.test(name))).toBe(false);
  });

  it.each(['malformed', 'unknown_schema', 'unknown_key', 'bad_signature'])('trusts nobody else: %s', async (verdict) => {
    native.verify.mockReturnValue(verdict);
    await updates.check();
    expect(native.verify.mock.calls).toEqual([[manifest(), 'signature']]);
    expect(updates.decision).toEqual({ action: 'invalid' });
    native.runtime = 'desktop';
    native.invoke.mockResolvedValue(signed());
    await updates.check();
    expect(updates.decision).toEqual({ action: 'invalid' });
  });

  it('believes Kotlin and Rust when they refuse the signature', async () => {
    native.methods['AppUpdater.fetchManifest'] = () => Promise.reject(coded('bad_signature'));
    await updates.check();
    expect(updates.decision).toEqual({ action: 'invalid' });
    native.runtime = 'desktop';
    native.invoke.mockRejectedValue('bad_signature');
    await updates.check();
    expect(updates.decision).toEqual({ action: 'invalid' });
    expect(native.verify).not.toHaveBeenCalled();
  });

  it('is up to date while nothing has been published', async () => {
    native.methods['AppUpdater.fetchManifest'] = () => Promise.reject(coded('not_published'));
    await updates.check();
    expect(updates.decision).toEqual({ action: 'none' });
    native.methods['AppUpdater.fetchManifest'] = () => Promise.reject(coded('offline'));
    await expect(updates.check()).rejects.toThrow('No hay conexión con GitHub');
  });

  it('only points to the installer on a computer', async () => {
    native.runtime = 'desktop';
    native.invoke.mockResolvedValue(signed());
    await updates.check();
    expect(updates.decision).toMatchObject({ action: 'installer', url: download('GameBox-setup.exe') });
    await updates.install();
    expect(native.invoke.mock.calls).toEqual([['fetch_update_manifest', undefined]]);
    expect(native.calls).toEqual([]);
  });
});
