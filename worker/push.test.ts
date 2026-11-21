import { describe, expect, it } from 'vitest';
import { encrypt, fromBase64Url, isSubscription, publicKeyOf, toBase64Url, vapidHeader, type Subscription } from './push';

const P256 = { name: 'ECDH', namedCurve: 'P-256' };

// A private key from its two halves as the RFC prints them: the scalar, and the public point.
function jwkOf(d: string, publicPoint: string): JsonWebKey {
  const point = fromBase64Url(publicPoint);
  return { kty: 'EC', crv: 'P-256', d, x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)) };
}
async function keyPair(d: string, publicPoint: string): Promise<CryptoKeyPair> {
  return {
    privateKey: await crypto.subtle.importKey('jwk', jwkOf(d, publicPoint), P256, true, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('raw', fromBase64Url(publicPoint), P256, true, []),
  };
}

describe('a message encrypted to a subscription', () => {
  // RFC 8291, section 5 and appendix A
  const sender = { d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', point: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' };
  const to: Subscription = {
    endpoint: 'https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV',
    keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
  };

  it('is the RFC\'s own bytes for the RFC\'s keys and salt', async () => {
    const body = await encrypt(new TextEncoder().encode('When I grow up, I want to be a watermelon'), to, {
      salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'), keys: await keyPair(sender.d, sender.point),
    });
    expect(toBase64Url(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('has a salt and a key of its own each time', async () => {
    const message = new TextEncoder().encode('hello');
    expect(toBase64Url(await encrypt(message, to))).not.toBe(toBase64Url(await encrypt(message, to)));
  });
});

describe('the token that says who is sending', () => {
  it('is signed by the key pair, for the push service\'s origin, and good for under a day', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey;
    const jwk = { kty, crv, x, y, d };
    const now = Date.parse('2026-11-21T12:00:00Z');
    const header = await vapidHeader({ jwk, subject: 'https://drewhoover.com' }, 'https://web.push.apple.com/QOabc', now);

    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    expect(key).toBe(publicKeyOf(jwk));
    expect(fromBase64Url(key!)).toHaveLength(65);
    const [head, claims, signature] = token!.split('.');
    const read = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
    expect(read(head!)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(read(claims!)).toEqual({ aud: 'https://web.push.apple.com', exp: now / 1000 + 12 * 3600, sub: 'https://drewhoover.com' });
    const signed = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, fromBase64Url(signature!), new TextEncoder().encode(`${head}.${claims}`),
    );
    expect(signed).toBe(true);
  });
});

describe('a subscription the worker will send to', () => {
  const keys = { p256dh: 'p', auth: 'a' };
  it('is at a browser\'s push service', () => {
    expect(isSubscription({ endpoint: 'https://web.push.apple.com/QOabc', keys })).toBe(true);
    expect(isSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys })).toBe(true);
    expect(isSubscription({ endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/abc', keys })).toBe(true);
  });
  it('is nowhere else', () => {
    expect(isSubscription({ endpoint: 'https://example.com/push', keys })).toBe(false);
    expect(isSubscription({ endpoint: 'http://web.push.apple.com/abc', keys })).toBe(false);
    expect(isSubscription({ endpoint: 'https://push.apple.com.example.com/abc', keys })).toBe(false);
    expect(isSubscription({ endpoint: 'https://web.push.apple.com/abc' })).toBe(false);
    expect(isSubscription(null)).toBe(false);
  });
});
