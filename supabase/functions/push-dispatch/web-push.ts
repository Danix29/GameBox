/** Web Push with nothing but Web Crypto: VAPID (RFC 8292) and `aes128gcm` (RFC 8188, RFC 8291). */
import { concat, fromBase64Url, toBase64Url, utf8, type Bytes } from './encoding.ts';

const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const PUBLIC_KEY_BYTES = 65;
const RECORD_SIZE = 4096;
/** The services refuse tokens that last more than a day. */
const TOKEN_LIFE_S = 12 * 3600;
const MESSAGE_LIFE_S = 24 * 3600;

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** Who sends the messages, as an https: or mailto: address. */
  subject: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** An uncompressed P-256 point: 0x04, then x and y. */
function readPoint(key: string): Bytes {
  const bytes = fromBase64Url(key);
  if (bytes.length !== PUBLIC_KEY_BYTES || bytes[0] !== 4) throw new Error('invalid_public_key');
  return bytes;
}

function importSigningKey({ publicKey, privateKey }: VapidKeys): Promise<CryptoKey> {
  const point = readPoint(publicKey);
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: toBase64Url(point.subarray(1, 33)),
    y: toBase64Url(point.subarray(33)),
    d: privateKey,
  };
  return crypto.subtle.importKey('jwk', jwk, ECDSA, false, ['sign']);
}

/** The Authorization header for one push service. A token only works for its `aud`. */
export async function signVapidHeader(keys: VapidKeys, endpoint: string, nowMs: number): Promise<string> {
  const encode = (value: object) => toBase64Url(utf8(JSON.stringify(value)));
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({
    aud: new URL(endpoint).origin,
    exp: Math.floor(nowMs / 1000) + TOKEN_LIFE_S,
    sub: keys.subject,
  })}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    await importSigningKey(keys),
    utf8(unsigned),
  );
  return `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

async function deriveBytes(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, length * 8));
}

/** Both are random for each message. Only the test of the RFC sets them. */
export interface EncryptionSeed {
  salt: Bytes;
  keys: CryptoKeyPair;
}

const makeSeed = async (): Promise<EncryptionSeed> => ({
  salt: crypto.getRandomValues(new Uint8Array(16)),
  keys: await crypto.subtle.generateKey(P256, true, ['deriveBits']),
});

/** Only the browser that made the subscription can read the result, not its push service. */
export async function encryptPayload(
  { p256dh, auth }: Pick<PushTarget, 'p256dh' | 'auth'>,
  payload: string,
  seed?: EncryptionSeed,
): Promise<Bytes> {
  const { salt, keys } = seed ?? (await makeSeed());
  const receiver = readPoint(p256dh);
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: await crypto.subtle.importKey('raw', receiver, P256, false, []) },
      keys.privateKey,
      256,
    ),
  );
  const material = await deriveBytes(
    shared,
    fromBase64Url(auth),
    concat(utf8('WebPush: info\0'), receiver, sender),
    32,
  );
  const contentKey = await deriveBytes(material, salt, utf8('Content-Encoding: aes128gcm\0'), 16);
  const iv = await deriveBytes(material, salt, utf8('Content-Encoding: nonce\0'), 12);

  const plain = concat(utf8(payload), new Uint8Array([2])); // 2 marks the last record
  if (plain.length + 16 > RECORD_SIZE - 16 - 4 - 1 - PUBLIC_KEY_BYTES) throw new Error('payload_too_large');
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']),
    plain,
  );
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_SIZE);
  return concat(salt, size, new Uint8Array([sender.length]), sender, new Uint8Array(sealed));
}

/** Same list as the check of push_subscriptions.endpoint. Nothing else is a push service. */
const PUSH_ENDPOINT =
  /^https:\/\/(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))\//;

/**
 * The database already checks it. Repeated here because this server, which holds the service key,
 * would otherwise write to any address that got into the table. No ports, users nor bare IPs.
 */
export const isPushEndpoint = (endpoint: string): boolean =>
  endpoint.length <= 1000 && PUSH_ENDPOINT.test(endpoint) && URL.canParse(endpoint);

/** Throws `invalid_endpoint` before signing anything for an address that is not a push service. */
export async function buildPushRequest(
  target: PushTarget,
  payload: string,
  keys: VapidKeys,
  nowMs: number,
): Promise<Request> {
  if (!isPushEndpoint(target.endpoint)) throw new Error('invalid_endpoint');
  return new Request(target.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await signVapidHeader(keys, target.endpoint, nowMs),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(MESSAGE_LIFE_S),
      Urgency: 'normal',
    },
    body: await encryptPayload(target, payload),
    // The address came from a browser: it must not lead anywhere else.
    redirect: 'manual',
  });
}
