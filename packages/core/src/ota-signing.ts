/** The other half of ota-signature.ts. Only the scripts of a release and the tests use it. */
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { keyIdOf, SIGNATURE_CONTEXT, SIGNATURE_HEADER, signedPayload } from './ota-signature.ts';

declare const btoa: (text: string) => string;

export const SEED_BYTES = 32;

/** One at a time: a function does not take thousands of arguments everywhere. */
export const toBase64 = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));

export const publicKeyOf = (seed: Uint8Array): Uint8Array => ml_dsa65.keygen(seed).publicKey;

/** Without randomness, so that the three languages can compare the result byte by byte. FIPS 204 allows it. */
export const signPayload = (payload: Uint8Array, seed: Uint8Array, context: Uint8Array = SIGNATURE_CONTEXT): Uint8Array =>
  ml_dsa65.sign(payload, ml_dsa65.keygen(seed).secretKey, { context, extraEntropy: false });

export function signManifest(manifest: string, version: string, seeds: readonly Uint8Array[]): string {
  const payload = signedPayload(version, manifest);
  const lines = seeds.map((seed) => `${keyIdOf(publicKeyOf(seed))} ${toBase64(signPayload(payload, seed))}`);
  return `${[SIGNATURE_HEADER, version, ...lines].join('\n')}\n`;
}
