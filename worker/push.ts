// Web Push, sent from the worker with WebCrypto and nothing else: a message
// encrypted to one browser's subscription (RFC 8291, `aes128gcm`), with a
// signed token that says who is sending (RFC 8292, VAPID), POSTed to the
// address the browser's push service gave it. specs/alerts.spec.md, "The push".

/** What a browser hands over when it subscribes: where to POST, and the keys to encrypt to. */
export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

/** The worker's key pair as a private JWK (`scripts/gen-vapid.mjs`), and the contact address its tokens carry. */
export interface Vapid { jwk: JsonWebKey; subject: string }

/** What the push service answered. `gone` is a subscription that no longer exists. */
export interface Sent { ok: boolean; status: number; gone: boolean; reason: string }

const RECORD_SIZE = 4096;
const TOKEN_HOURS = 12; // a push service refuses a token good for more than 24
const P256 = { name: 'ECDH', namedCurve: 'P-256' };

const enc = new TextEncoder();

export const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromBase64Url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey('raw', concat(secret), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: concat(salt), info: concat(info) }, key, length * 8));
}

/**
 * A message as the one record a push service passes on: the salt, the record
 * size, the sender's public key, then the sealed message. `fixed` is the
 * RFC's test vector, which names the salt and the sender's keys.
 */
export async function encrypt(
  message: Uint8Array, to: Subscription, fixed?: { salt: Uint8Array; keys: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  const theirPublic = fromBase64Url(to.keys.p256dh);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const keys = fixed?.keys ?? await crypto.subtle.generateKey(P256, true, ['deriveBits']) as CryptoKeyPair;
  const ourPublic = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey) as ArrayBuffer);

  const theirKey = await crypto.subtle.importKey('raw', theirPublic, P256, false, []);
  // the runtime's name for the other side's key is `public`, which the Workers types spell `$public`
  const agreed = { name: 'ECDH', public: theirKey } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreed, keys.privateKey, 256));

  const secret = await hkdf(fromBase64Url(to.keys.auth), shared, concat(enc.encode('WebPush: info\0'), theirPublic, ourPublic), 32);
  const contentKey = await hkdf(salt, secret, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, secret, enc.encode('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  // a 2 after the message marks the last record, and this is the only one
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(message, Uint8Array.of(2))));

  const head = new Uint8Array(16 + 4 + 1);
  head.set(salt);
  new DataView(head.buffer).setUint32(16, RECORD_SIZE);
  head[20] = ourPublic.length;
  return concat(head, ourPublic, sealed);
}

/** The key pair's public half as a browser's `applicationServerKey` takes it: the uncompressed point. */
export const publicKeyOf = (jwk: JsonWebKey) =>
  toBase64Url(concat(Uint8Array.of(4), fromBase64Url(jwk.x!), fromBase64Url(jwk.y!)));

/** The `Authorization` header: a token for this push service's origin, signed with the private key, and the public key. */
export async function vapidHeader(vapid: Vapid, endpoint: string, now = Date.now()): Promise<string> {
  const part = (o: unknown) => toBase64Url(enc.encode(JSON.stringify(o)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + TOKEN_HOURS * 3600, sub: vapid.subject };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const key = await crypto.subtle.importKey('jwk', vapid.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned)));
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${publicKeyOf(vapid.jwk)}`;
}

// A subscription's address comes from the page, so the worker POSTs only to
// the push services browsers use: Apple's, Google's, Mozilla's, Microsoft's.
const PUSH_HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function isSubscription(s: unknown): s is Subscription {
  const sub = s as Partial<Subscription> | null;
  if (typeof sub?.endpoint !== 'string' || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return false;
  try {
    const url = new URL(sub.endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch { return false; }
}

/**
 * One message to one subscription. `ttl` is how long the push service keeps
 * it for a device that is off, and a newer message of the same `topic`
 * replaces one still waiting.
 */
export async function send(
  to: Subscription, message: unknown, vapid: Vapid, { ttl = 3600, topic }: { ttl?: number; topic?: string } = {},
): Promise<Sent> {
  try {
    const res = await fetch(to.endpoint, {
      method: 'POST',
      headers: {
        authorization: await vapidHeader(vapid, to.endpoint),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(ttl),
        urgency: 'high',
        ...(topic ? { topic } : {}),
      },
      body: await encrypt(enc.encode(JSON.stringify(message)), to),
    });
    const reason = res.ok ? '' : (await res.text()).slice(0, 200);
    return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410, reason };
  } catch (e) {
    return { ok: false, status: 0, gone: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
