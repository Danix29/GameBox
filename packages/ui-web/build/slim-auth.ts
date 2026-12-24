import type { Plugin } from 'vite';

const AUTH = /[/\\]@supabase[/\\]auth-js[/\\]/;
/** Ways of signing in that GameBox does not offer. The library carries them inside one class. */
export const UNUSED: Record<string, readonly string[]> = {
  './lib/webauthn': [
    'createCredential',
    'deserializeCredentialCreationOptions',
    'deserializeCredentialRequestOptions',
    'getCredential',
    'serializeCredentialCreationResponse',
    'serializeCredentialRequestResponse',
    'browserSupportsWebAuthn',
    'webAuthnAbortService',
    'WebAuthnApi',
  ],
  './lib/web3/ethereum': ['createSiweMessage', 'fromHex', 'getAddress', 'toHex'],
};
const PREFIX = '\0unused-auth:';

/** `WebAuthnApi` is built with the client; the rest would only run after asking for them. */
export const emptyModule = (names: readonly string[]): string =>
  names.map((name) => `export function ${name}() {}`).join('\n');

/** Passkeys and crypto wallets stay out of the download. If the library asks for something else from them, the build fails. */
export function slimAuthPlugin(): Plugin {
  return {
    name: 'gamebox-slim-auth',
    apply: 'build',
    enforce: 'pre',
    resolveId: (source, importer) => (importer && AUTH.test(importer) && source in UNUSED ? PREFIX + source : null),
    load: (id) => (id.startsWith(PREFIX) ? emptyModule(UNUSED[id.slice(PREFIX.length)] ?? []) : null),
  };
}
