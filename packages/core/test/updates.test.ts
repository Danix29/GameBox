import { describe, expect, it } from 'vitest';
import {
  findDownloads,
  evaluateDesktopUpdate,
  evaluateUpdateDecision,
  isReleaseDownloadUrl,
  releaseManifestSchema,
  sha256Schema,
  toVersionCode,
  type ReleaseManifest,
} from '../src/index.ts';

const HASH = 'a1'.repeat(32);
const file = (name: string, version = '0.6.0') =>
  `https://github.com/Danix29/GameBox/releases/download/v${version}/${name}`;
const makeManifest = (changes: Partial<ReleaseManifest> = {}): ReleaseManifest => ({
  schemaVersion: 1,
  version: '0.6.0',
  publishedAt: '2026-12-22T10:00:00Z',
  web: { url: file('web-bundle.zip'), sha256: HASH },
  minNativeVersionCode: 500,
  android: { versionCode: 600, versionName: '0.6.0', url: file('GameBox-0.6.0.apk'), sha256: HASH },
  desktop: { url: file('GameBox-0.6.0-setup.exe'), sha256: HASH },
  ...changes,
});
const accepts = (manifest: unknown) => releaseManifestSchema.safeParse(manifest).success;

describe('download addresses', () => {
  it('accepts files of our releases', () => {
    expect(isReleaseDownloadUrl(file('web-bundle.zip'))).toBe(true);
    expect(isReleaseDownloadUrl(file('GameBox_1.2.3-x64.msi', '12.0.10'))).toBe(true);
  });
  it.each([
    'http://github.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com.evil.example/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://evil.example/https://github.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com@evil.example/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://user:pass@github.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com:8443/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com/Danix29/GameBox-evil/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com/danix29/gamebox/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com/evil/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com/Danix29/GameBox/releases/download/v0.6.0/../../../../evil/x.zip',
    'https://github.com/Danix29/GameBox/releases/download/v0.6.0/..',
    'https://github.com/Danix29/GameBox/releases/download/v0.6.0/%2e%2e%2fx.zip',
    'https://github.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip?next=evil',
    'https://github.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip#evil',
    'https://github.com/Danix29/GameBox/releases/download/latest/web-bundle.zip',
    'https://github.com/Danix29/GameBox/releases/latest/download/web-bundle.zip',
    'https://github.com/Danix29/GameBox/archive/refs/heads/main.zip',
    'https://github.com\\Danix29\\GameBox\\releases\\download\\v0.6.0\\web-bundle.zip',
    ' https://github.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'https://github.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip\n',
    'https://gіthub.com/Danix29/GameBox/releases/download/v0.6.0/web-bundle.zip',
    'javascript:alert(1)',
    '',
  ])('refuses %j', (url) => {
    expect(isReleaseDownloadUrl(url)).toBe(false);
    expect(accepts(makeManifest({ web: { url, sha256: HASH } }))).toBe(false);
  });
});

describe('findDownloads', () => {
  const file = (name: string, version = '1.2.0') => ({
    browser_download_url: `https://github.com/Danix29/GameBox/releases/download/v${version}/${name}`,
  });

  it('finds the file of each device', () => {
    const assets = [file('SHA256SUMS.txt'), file('GameBox-1.2.0-setup.exe'), file('GameBox-1.2.0.apk')];
    expect(findDownloads({ tag_name: 'v1.2.0', assets })).toEqual({
      version: '1.2.0',
      android: file('GameBox-1.2.0.apk').browser_download_url,
      windows: file('GameBox-1.2.0-setup.exe').browser_download_url,
    });
  });
  it('ignores files from another place or another release', () => {
    const assets = [{ browser_download_url: 'https://example.com/GameBox-1.2.0.apk' }, file('GameBox.exe', '1.1.0')];
    expect(findDownloads({ tag_name: 'v1.2.0', assets })).toEqual({ version: '1.2.0', android: null, windows: null });
  });
  it.each([null, {}, { tag_name: '1.2.0', assets: [] }, { tag_name: 'v1.2', assets: [] }, { tag_name: 'v1.2.0' }])(
    'does not trust %j',
    (release) => {
      expect(findDownloads(release)).toBeNull();
    },
  );
});

describe('release manifest', () => {
  it('reads its own output', () => {
    expect(releaseManifestSchema.parse(makeManifest())).toEqual(makeManifest());
    expect(accepts(makeManifest({ android: null, desktop: null }))).toBe(true);
  });
  it('needs 64 hexadecimal digits and compares them in lower case', () => {
    expect(sha256Schema.parse(HASH.toUpperCase())).toBe(HASH);
    for (const hash of ['', HASH.slice(1), `${HASH}0`, 'g'.repeat(64), `${HASH}\n`, 'a'.repeat(32)]) {
      expect(sha256Schema.safeParse(hash).success).toBe(false);
    }
  });
  it.each<[string, unknown]>([
    ['another format', { ...makeManifest(), schemaVersion: 2 }],
    ['unknown fields', { ...makeManifest(), script: 'x' }],
    ['a date that is not one', makeManifest({ publishedAt: 'ayer' })],
    ['a version that is not one', makeManifest({ version: '0.6' })],
    ['a version with leading zeros', makeManifest({ version: '0.06.0' })],
    ['a decimal version code', makeManifest({ minNativeVersionCode: 1.5 })],
    ['files of another release', makeManifest({ web: { url: file('web-bundle.zip', '0.4.0'), sha256: HASH } })],
    ['an APK where the web should be', makeManifest({ web: { url: file('GameBox.apk'), sha256: HASH } })],
    ['a zip where the installer should be', makeManifest({ desktop: { url: file('web-bundle.zip'), sha256: HASH } })],
    ['an APK that would not be enough', makeManifest({ minNativeVersionCode: 700 })],
    ['nothing', null],
  ])('refuses %s', (_, manifest) => {
    expect(accepts(manifest)).toBe(false);
    expect(evaluateUpdateDecision('0.5.0', 500, manifest)).toEqual({ action: 'invalid' });
    expect(evaluateDesktopUpdate('0.5.0', manifest)).toEqual({ action: 'invalid' });
  });
  it('orders versions as Android does', () => {
    const versions = ['0.0.1', '0.5.0', '0.5.12', '0.10.0', '1.0.0', '1.0.1', '10.0.0'];
    const codes = versions.map(toVersionCode);
    expect(codes).toEqual([...codes].sort((a, b) => a - b));
    expect(new Set(codes).size).toBe(versions.length);
    expect(() => toVersionCode('1.100.0')).toThrow();
  });
});

describe('evaluateUpdateDecision', () => {
  it('changes only the interface when the app is recent enough', () => {
    expect(evaluateUpdateDecision('0.5.0', 500, makeManifest())).toEqual({
      action: 'ota', version: '0.6.0', url: file('web-bundle.zip'), sha256: HASH,
    });
  });
  it('asks for the APK when the interface needs a newer app', () => {
    expect(evaluateUpdateDecision('0.5.0', 499, makeManifest())).toEqual({
      action: 'native', version: '0.6.0', versionCode: 600, url: file('GameBox-0.6.0.apk'), sha256: HASH,
    });
  });
  it('says so when the release brings no APK', () => {
    expect(evaluateUpdateDecision('0.5.0', 499, makeManifest({ android: null }))).toEqual({
      action: 'native_missing', version: '0.6.0',
    });
  });
  it.each(['0.6.0', '0.6.1', '1.0.0'])('never goes back from %s', (current) => {
    expect(evaluateUpdateDecision(current, 1, makeManifest())).toEqual({ action: 'none' });
    expect(evaluateDesktopUpdate(current, makeManifest())).toEqual({ action: 'none' });
  });
  it('does nothing without knowing the current version', () => {
    expect(evaluateUpdateDecision('dev', 500, makeManifest())).toEqual({ action: 'invalid' });
    expect(evaluateDesktopUpdate('', makeManifest())).toEqual({ action: 'invalid' });
  });
});

describe('evaluateDesktopUpdate', () => {
  it('offers the installer when there is one', () => {
    expect(evaluateDesktopUpdate('0.5.0', makeManifest())).toEqual({
      action: 'installer', version: '0.6.0', url: file('GameBox-0.6.0-setup.exe'), sha256: HASH,
    });
    expect(evaluateDesktopUpdate('0.5.0', makeManifest({ desktop: null }))).toEqual({ action: 'none' });
  });
});
