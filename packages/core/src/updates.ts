import { z } from 'zod';

/** The only place updates come from. Kotlin and Rust hold the same constant on their side. */
export const RELEASES_URL = 'https://github.com/Danix29/GameBox/releases';

const VERSION = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/;
const DOWNLOAD_URL =
  /^https:\/\/github\.com\/Danix29\/GameBox\/releases\/download\/v(\d+\.\d+\.\d+)\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export const versionSchema = z.string().regex(VERSION);
/** 64 hexadecimal digits, in lower case to compare with what the device computes. */
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/i).transform((hash) => hash.toLowerCase());

/** Compared as written, never through URL(): what is checked is exactly what gets downloaded. */
export const isReleaseDownloadUrl = (url: string): boolean => DOWNLOAD_URL.test(url);
export const releaseDownloadUrlSchema = z.string().refine(isReleaseDownloadUrl);

/** Android only installs over a lower number, so versions map to integers in order. */
export function toVersionCode(version: string): number {
  const [major = 0, minor = 0, patch = 0] = versionSchema.parse(version).split('.').map(Number);
  return major * 10_000 + minor * 100 + patch;
}

export interface Downloads {
  version: string;
  android: string | null;
  windows: string | null;
}

const publishedReleaseSchema = z.object({
  tag_name: z.string().regex(/^v/),
  assets: z.array(z.object({ browser_download_url: z.string() })),
});

/** The files for people inside what GitHub says about a release. Null when it is not one of ours. */
export function findDownloads(release: unknown): Downloads | null {
  const { data } = publishedReleaseSchema.safeParse(release);
  const version = versionSchema.safeParse(data?.tag_name.slice(1)).data;
  if (!data || version === undefined) return null;
  const urls = data.assets
    .map((asset) => asset.browser_download_url)
    .filter((url) => DOWNLOAD_URL.exec(url)?.[1] === version);
  const find = (extension: string) => urls.find((url) => url.endsWith(extension)) ?? null;
  return { version, android: find('.apk'), windows: find('.exe') };
}

const versionCodeSchema = z.number().int().min(1).max(2_100_000_000);

export const releaseManifestSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    version: versionSchema,
    publishedAt: z.iso.datetime(),
    /** The same interface for every device. */
    web: z.strictObject({ url: releaseDownloadUrlSchema, sha256: sha256Schema }),
    /** Oldest Android app able to run this interface. */
    minNativeVersionCode: versionCodeSchema,
    /** Null when a release carries no signed APK. */
    android: z
      .strictObject({
        versionCode: versionCodeSchema,
        versionName: versionSchema,
        url: releaseDownloadUrlSchema,
        sha256: sha256Schema,
      })
      .nullable(),
    desktop: z.strictObject({ url: releaseDownloadUrlSchema, sha256: sha256Schema }).nullable(),
  })
  .superRefine((manifest, context) => {
    const files = [
      ['web', manifest.web.url, /\.zip$/],
      ['android', manifest.android?.url, /\.apk$/],
      ['desktop', manifest.desktop?.url, /\.(exe|msi)$/],
    ] as const;
    for (const [path, url, extension] of files) {
      if (url === undefined) continue;
      if (!extension.test(url)) context.addIssue({ code: 'custom', path: [path], message: 'Wrong kind of file' });
      // A manifest cannot send people to the files of an older, vulnerable release.
      if (DOWNLOAD_URL.exec(url)?.[1] !== manifest.version) {
        context.addIssue({ code: 'custom', path: [path], message: 'File of another release' });
      }
    }
    if (manifest.android && manifest.android.versionCode < manifest.minNativeVersionCode) {
      context.addIssue({ code: 'custom', path: ['android'], message: 'The APK is older than its own minimum' });
    }
  });
export type ReleaseManifest = z.infer<typeof releaseManifestSchema>;

interface Download {
  version: string;
  url: string;
  sha256: string;
}
export type UpdateDecision =
  | { action: 'none' }
  | ({ action: 'ota' } & Download)
  | ({ action: 'native'; versionCode: number } & Download)
  /** The new interface needs an app that this release does not include. */
  | { action: 'native_missing'; version: string }
  /** The manifest cannot be trusted. Nothing is downloaded. */
  | { action: 'invalid' };

/**
 * What an Android device should do with a published manifest. It takes any value because it
 * comes from the network: a caller cannot forget to validate it. It never goes back.
 */
export function evaluateUpdateDecision(
  currentWebVersion: string,
  currentNativeVersionCode: number,
  manifest: unknown,
): UpdateDecision {
  const release = releaseManifestSchema.safeParse(manifest).data;
  if (!release || !versionSchema.safeParse(currentWebVersion).success) return { action: 'invalid' };
  const { version, web, android, minNativeVersionCode } = release;
  if (toVersionCode(version) <= toVersionCode(currentWebVersion)) return { action: 'none' };
  if (minNativeVersionCode <= currentNativeVersionCode) return { action: 'ota', version, ...web };
  // Its number is at least the minimum, so it is always newer than this app.
  if (!android) return { action: 'native_missing', version };
  const { versionCode, versionName, url, sha256 } = android;
  return { action: 'native', version: versionName, versionCode, url, sha256 };
}

export type DesktopUpdateDecision = { action: 'none' | 'invalid' } | ({ action: 'installer' } & Download);

/** The desktop app replaces itself with the installer that the person downloads. */
export function evaluateDesktopUpdate(currentVersion: string, manifest: unknown): DesktopUpdateDecision {
  const release = releaseManifestSchema.safeParse(manifest).data;
  if (!release || !versionSchema.safeParse(currentVersion).success) return { action: 'invalid' };
  const { version, desktop } = release;
  return desktop && toVersionCode(version) > toVersionCode(currentVersion)
    ? { action: 'installer', version, ...desktop }
    : { action: 'none' };
}
