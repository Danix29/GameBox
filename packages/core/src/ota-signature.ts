/**
 * Post-quantum signature of the releases: FIPS 204, ML-DSA-65, over `ota-manifest.json`.
 * Rust and Kotlin do exactly the same, and the three answer to fixtures/pqc-ota-vectors.json.
 * It has its own entry point because it is heavy: load it with import().
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import trusted from './ota-public-keys.json' with { type: 'json' };
import { RELEASES_URL } from './updates.ts';

/** In every browser and in Node, but not in the types of a package without DOM. */
declare const atob: (text: string) => string;

export const SIGNATURE_HEADER = 'gamebox-ota-signature-v1';
/** FIPS 204 mixes it into what is signed: a signature made for something else is worth nothing here. */
export const SIGNATURE_CONTEXT = utf8ToBytes('gamebox-ota-v1');

const HEADER = /^gamebox-ota-signature-v(\d{1,4})\n/;
const FILE =
  /^gamebox-ota-signature-v1\n((?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d?)\.(?:0|[1-9]\d?))\n((?:[0-9a-f]{16} [A-Za-z0-9+/]{4412}\n){1,4})$/;

export type SignatureVerdict = 'valid' | 'malformed' | 'unknown_schema' | 'unknown_key' | 'bad_signature';

export const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

export const keyIdOf = (publicKey: Uint8Array): string => bytesToHex(sha256(publicKey).subarray(0, 8));

/**
 * What is signed. It covers the bytes of the manifest as they are published, so nobody has to agree
 * on how to write JSON, and the manifest in turn holds the SHA-256 of every file.
 */
export const signedPayload = (version: string, manifest: string): Uint8Array =>
  utf8ToBytes(
    ['v1', version, bytesToHex(sha256(utf8ToBytes(manifest))), `${RELEASES_URL}/download/v${version}/ota-manifest.json`].join('\n'),
  );

/** One good signature of a key we trust is enough, so that a release can carry the old key and the new one. */
export function checkManifestSignature(
  manifest: string,
  signatureFile: string,
  publicKeys: readonly string[] = trusted.publicKeys,
): SignatureVerdict {
  const schema = HEADER.exec(signatureFile)?.[1];
  if (schema !== undefined && schema !== '1') return 'unknown_schema';
  const [, version, lines] = FILE.exec(signatureFile) ?? [];
  if (version === undefined || lines === undefined) return 'malformed';

  const keys = new Map(publicKeys.map(fromBase64).map((key) => [keyIdOf(key), key]));
  const payload = signedPayload(version, manifest);
  let verdict: SignatureVerdict = 'unknown_key';
  for (const line of lines.trimEnd().split('\n')) {
    const key = keys.get(line.slice(0, 16));
    if (!key) continue;
    if (ml_dsa65.verify(fromBase64(line.slice(17)), payload, key, { context: SIGNATURE_CONTEXT })) return 'valid';
    verdict = 'bad_signature';
  }
  return verdict;
}
