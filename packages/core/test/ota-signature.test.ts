import { describe, expect, it } from 'vitest';
import trusted from '../src/ota-public-keys.json' with { type: 'json' };
import { checkManifestSignature, fromBase64, keyIdOf, signedPayload } from '../src/ota-signature.ts';
import { publicKeyOf, signPayload, toBase64 } from '../src/ota-signing.ts';
import vectors from '../../../fixtures/pqc-ota-vectors.json' with { type: 'json' };
import { buildVectors } from './ota-vectors.ts';

const publicKeysOf = (names: readonly string[]) =>
  names.map((name) => vectors.keys[name as keyof typeof vectors.keys].publicKey);

describe('shared vectors', () => {
  it('are the ones this code generates', async () => {
    // After a wanted change: pnpm --filter @gamebox/core exec vitest run ota-signature -u
    await expect(`${JSON.stringify(buildVectors(), null, 2)}\n`).toMatchFileSnapshot('../../../fixtures/pqc-ota-vectors.json');
  });
  it('cover every verdict, each case with its own name', () => {
    expect(new Set(vectors.cases.map(({ expected }) => expected)).size).toBe(5);
    expect(new Set(vectors.cases.map(({ name }) => name)).size).toBe(vectors.cases.length);
  });
  it.each(vectors.cases)('$expected: $name', ({ manifest, signature, trustedKeys, expected }) => {
    expect(checkManifestSignature(manifest, signature, publicKeysOf(trustedKeys))).toBe(expected);
  });
  it('sign the same bytes with the same seed', () => {
    const { key, version, manifest, payload, signature } = vectors.signing;
    const seed = fromBase64(vectors.keys[key as 'primary'].seed);
    expect(toBase64(signedPayload(version, manifest))).toBe(payload);
    expect(toBase64(signPayload(fromBase64(payload), seed))).toBe(signature);
  });
  it.each(Object.entries(vectors.keys))('get the public key %s from its seed', (_, { seed, id, publicKey }) => {
    expect(toBase64(publicKeyOf(fromBase64(seed)))).toBe(publicKey);
    expect(keyIdOf(fromBase64(publicKey))).toBe(id);
  });
});

describe('keys of the apps', () => {
  it('are ML-DSA-65, different, and never those of the tests', () => {
    const keys: readonly string[] = trusted.publicKeys;
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(fromBase64(key)).toHaveLength(1952);
    for (const { publicKey } of Object.values(vectors.keys)) expect(keys).not.toContain(publicKey);
  });
  it('are the ones trusted when nobody says otherwise', () => {
    const [valid] = vectors.cases;
    expect(checkManifestSignature(valid?.manifest ?? '', valid?.signature ?? '')).toBe('unknown_key');
  });
});
