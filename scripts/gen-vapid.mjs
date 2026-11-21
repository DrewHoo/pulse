// The worker's push key pair, printed as the private JWK the VAPID_JWK secret
// holds (specs/alerts.spec.md, "The push"). The public half is inside it, and
// the page asks the worker for that. A new pair orphans every subscription, so
// run this once:
//
//   node scripts/gen-vapid.mjs | pnpm exec wrangler secret put VAPID_JWK -c worker/wrangler.jsonc
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
