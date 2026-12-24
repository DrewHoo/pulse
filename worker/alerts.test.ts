import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alertsRoute, check, decide, declarative, lastHour, messageOf, type AlertEnv, type Alerts, type Memory, type State } from './alerts';
import type { Sent } from './push';
import type { SiteEvent } from './visitors';

const PAGEVIEW = '$mp_web_page_view';
const NOW = new Date('2026-11-21T02:00:00Z'); // 9 pm in New York
const MINUTE = 60_000;
const HT = 'https://drewhoover.com/hostile-territory/';
const SK = 'https://drewhoover.com/cfb-streak-king/';

const view = (device: string, minutesAgo: number, url = HT, more: Partial<SiteEvent> = {}): SiteEvent =>
  ({ name: PAGEVIEW, at: NOW.getTime() - minutesAgo * MINUTE, device, url, own: {}, ...more });
const crowd = (n: number, more: Partial<SiteEvent> = {}) => Array.from({ length: n }, (_, i) => view(`v${i}`, 5 + (i % 50), HT, more));

describe('the last hour', () => {
  it('counts a visitor once, whatever they viewed, and nobody from before it', () => {
    const hour = lastHour([
      view('a', 50), view('a', 49, `${HT}coach/kirby-smart`), view('b', 1), view('c', 59),
      view('d', 61), view('e', 200),
      { ...view('f', 10), name: 'leave' }, // no page view in the hour
    ], PAGEVIEW, NOW);
    expect(hour.count).toBe(3);
  });

  it('leaves out a page view after the check, which a late clock can send', () => {
    expect(lastHour([view('a', -3)], PAGEVIEW, NOW).count).toBe(0);
  });

  it('keeps a reader with a tap and leaves the matching crawls out of the alert', () => {
    const visits = crowd(40, { crawler: 'Chrome 1280×1200' });
    const tap = { ...visits[0]!, name: 'leave', own: { taps: 1 } };
    const future = { ...visits[1]!, name: 'query', at: NOW.getTime() + MINUTE };
    expect(lastHour([...visits, tap, future], PAGEVIEW, NOW).count).toBe(1);
  });

  it('names each visitor\'s site and source by the visit they are on', () => {
    const reddit = { referrer: 'https://www.reddit.com/' };
    const hour = lastHour([
      view('a', 30, HT, { site: 'hostile-territory', ...reddit }),
      view('b', 20, HT, { site: 'hostile-territory', ...reddit }),
      view('c', 10, SK, { site: 'cfb-streak-king', referrer: 'https://www.google.com/' }),
      // a visit that began before the hour: its source is where it began
      view('d', 70, HT, { site: 'hostile-territory', ...reddit }), view('d', 55, `${HT}coach/x`, { site: 'hostile-territory', referrer: HT }),
    ], PAGEVIEW, NOW);
    expect(hour.sites).toEqual([{ name: 'hostile territory', n: 3 }, { name: 'streak king', n: 1 }]);
    expect(hour.sources).toEqual([{ name: 'reddit', n: 3 }, { name: 'google', n: 1 }]);
  });
});

describe('when a check sends', () => {
  const never: Memory = { n: 25, alertedAt: null, alertedCount: 0, under: false };
  const at = (clock: string) => Date.parse(`2026-11-21T${clock}:00Z`);

  // the spec's evening at n = 25
  it('says so once, again when the count doubles, and again an hour on if it dipped under', () => {
    const evening: [string, number, boolean][] = [
      ['20:55', 12, false], ['21:00', 27, true], ['21:05', 31, false], ['21:40', 55, true],
      ['22:30', 24, false], ['22:35', 26, false], ['22:45', 28, true],
    ];
    let memory = never;
    for (const [clock, count, sends] of evening) {
      const decided = decide(memory, count, 25, at(clock));
      expect([clock, decided.send]).toEqual([clock, sends]);
      memory = decided.memory;
    }
  });

  it('sends at n, not only over it', () => {
    expect(decide(never, 25, 25, at('21:00')).send).toBe(true);
    expect(decide(never, 24, 25, at('21:00')).send).toBe(false);
  });

  it('stays quiet through hours over n that never dip', () => {
    const { memory } = decide(never, 30, 25, at('18:00'));
    expect(decide(memory, 40, 25, at('21:00')).send).toBe(false);
  });

  it('starts over at a new n', () => {
    const { memory } = decide(never, 30, 25, at('21:00'));
    expect(decide(memory, 30, 25, at('21:05')).send).toBe(false);
    expect(decide(memory, 30, 10, at('21:05')).send).toBe(true);
    expect(decide(memory, 30, 50, at('21:05'))).toEqual({ send: false, memory: { n: 50, alertedAt: null, alertedCount: 0, under: true } });
  });
});

describe('the notification', () => {
  const hour = {
    count: 40,
    sites: [{ name: 'hostile territory', n: 34 }, { name: 'streak king', n: 4 }, { name: 'PUN CFB', n: 1 }, { name: 'blog', n: 1 }],
    sources: [{ name: 'reddit', n: 31 }, { name: 'direct', n: 6 }, { name: 'google', n: 3 }],
  };

  it('is the count, three sites and three sources, and opens the visitors screen', () => {
    expect(messageOf(hour, 'https://drewhoover.com/pulse/')).toEqual({
      title: '40 visitors in the last hour',
      body: 'hostile territory 34 · streak king 4 · PUN CFB 1\nfrom reddit 31 · direct 6 · google 3',
      navigate: 'https://drewhoover.com/pulse/?v=visitors',
    });
  });

  it('goes as the declarative message iOS shows by itself', () => {
    const message = declarative(messageOf(hour, 'https://drewhoover.com/pulse/'));
    expect(message.web_push).toBe(8030);
    expect(message.notification).toMatchObject({ title: '40 visitors in the last hour', navigate: 'https://drewhoover.com/pulse/?v=visitors' });
  });
});

// The worker's storage and the push service, stood in for.
const DEVICE = { endpoint: 'https://web.push.apple.com/QOphone', keys: { p256dh: '', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } };
let kv: Map<string, string>;
let pushes: { url: string; headers: Headers }[];
let pushStatus: number;
let env: AlertEnv;

beforeEach(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']) as CryptoKeyPair;
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey;
  // a real point for the device's key, since the worker agrees a secret with it
  const theirs = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const point = new Uint8Array(await crypto.subtle.exportKey('raw', theirs.publicKey) as ArrayBuffer);
  DEVICE.keys.p256dh = btoa(String.fromCharCode(...point)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  kv = new Map();
  pushes = [];
  pushStatus = 201;
  env = {
    ALERTS: {
      get: async (key: string) => (kv.has(key) ? JSON.parse(kv.get(key)!) : null),
      put: async (key: string, value: string) => { kv.set(key, value); },
    },
    VAPID_JWK: JSON.stringify({ kty, crv, x, y, d }),
    VAPID_SUBJECT: 'https://drewhoover.com',
    PULSE_PAGE: 'https://drewhoover.com/pulse/',
    PAGEVIEW_EVENT: PAGEVIEW,
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    pushes.push({ url: String(input), headers: new Headers(init?.headers) });
    return new Response(pushStatus === 201 ? null : '{"reason":"BadJwtToken"}', { status: pushStatus });
  });
});
afterEach(() => vi.unstubAllGlobals());

const post = (path: string, body: unknown) =>
  alertsRoute(new Request(`https://drewhoover.com/pulse/api${path}`, { method: 'POST', body: JSON.stringify(body) }), path, env);
const state = () => JSON.parse(kv.get('state')!) as State;
const devices = () => JSON.parse(kv.get('devices') ?? '[]') as unknown[];

describe('a check', () => {
  const loads: [string, string][] = [];
  const loading = (events: SiteEvent[]) => async (from: string, to: string) => { loads.push([from, to]); return events; };
  beforeEach(() => { loads.length = 0; });

  it('asks Mixpanel nothing while no device is subscribed', async () => {
    expect(await check(env, loading(crowd(40)), NOW)).toBe('no device');
    expect(loads).toEqual([]);
    expect(kv.has('state')).toBe(false);
  });

  it('writes down what it counted, and sends nothing under n', async () => {
    await post('/alerts/subscribe', DEVICE);
    expect(await check(env, loading(crowd(7)), NOW)).toBe('7 of 25');
    expect(pushes).toEqual([]);
    expect(state()).toMatchObject({ checkedAt: NOW.toISOString(), count: 7, alertedAt: null, under: true });
  });

  it('pushes to each device at n, encrypted and signed, and not again five minutes on', async () => {
    await post('/alerts/subscribe', DEVICE);
    expect(await check(env, loading(crowd(40)), NOW)).toBe('40 of 25: alerted 1 of 1');
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.url).toBe(DEVICE.endpoint);
    expect(pushes[0]!.headers.get('content-encoding')).toBe('aes128gcm');
    expect(pushes[0]!.headers.get('authorization')).toMatch(/^vapid t=.+, k=.+$/);
    expect(pushes[0]!.headers.get('topic')).toBe('visitors');
    expect(state()).toMatchObject({ count: 40, alertedAt: NOW.getTime(), alertedCount: 40, refused: null });

    await check(env, loading(crowd(42)), new Date(NOW.getTime() + 5 * MINUTE));
    expect(pushes).toHaveLength(1);
  });

  it('asks for two UTC days in one call when a visit could have started yesterday', async () => {
    await post('/alerts/subscribe', DEVICE);
    await check(env, loading([]), NOW);
    await check(env, loading([]), new Date('2026-11-21T01:20:00Z'));
    expect(loads).toEqual([['2026-11-21', '2026-11-21'], ['2026-11-20', '2026-11-21']]);
  });

  it('drops a device the push service says is gone', async () => {
    await post('/alerts/subscribe', DEVICE);
    pushStatus = 410;
    await check(env, loading(crowd(40)), NOW);
    expect(devices()).toEqual([]);
  });

  it('tries again at the next check when no device took the alert, and says what was answered', async () => {
    await post('/alerts/subscribe', DEVICE);
    pushStatus = 403;
    expect(await check(env, loading(crowd(40)), NOW)).toBe('40 of 25: no device took it (403 {"reason":"BadJwtToken"})');
    expect(state()).toMatchObject({ alertedAt: null, refused: '403 {"reason":"BadJwtToken"}' });
    pushStatus = 201;
    await check(env, loading(crowd(40)), new Date(NOW.getTime() + 5 * MINUTE));
    expect(pushes).toHaveLength(2);
    expect(state().refused).toBeNull();
  });

  it('waits ten minutes after Mixpanel answers 429', async () => {
    await post('/alerts/subscribe', DEVICE);
    const refused = async () => { loads.push(['', '']); throw Object.assign(new Error('mixpanel export 429'), { status: 429 }); };
    expect(await check(env, refused, NOW)).toBe('failed: mixpanel export 429');
    expect(await check(env, refused, new Date(NOW.getTime() + 5 * MINUTE))).toBe('waiting out a 429');
    expect(loads).toHaveLength(1);
    expect(await check(env, loading(crowd(3)), new Date(NOW.getTime() + 10 * MINUTE))).toBe('3 of 25');
  });

  it('does nothing without a key pair', async () => {
    await post('/alerts/subscribe', DEVICE);
    expect(await check({ ...env, VAPID_JWK: undefined }, loading(crowd(40)), NOW)).toBe('not set up');
    expect(loads).toEqual([]);
  });
});

describe('the alert\'s routes', () => {
  const get = async () => (await alertsRoute(new Request('https://drewhoover.com/pulse/api/alerts'), '/alerts', env)).body as Alerts;

  it('answer the alert as it stands, with the key a browser subscribes with', async () => {
    const alerts = await get();
    expect(alerts).toMatchObject({ n: 25, devices: 0, checkedAt: null, count: null, alertedAt: null });
    expect(alerts.key).toHaveLength(87); // 65 bytes
  });

  it('add a device once, however often the app says it has one', async () => {
    expect((await post('/alerts/subscribe', DEVICE)).body).toMatchObject({ devices: 1 });
    const written = kv.get('devices');
    await post('/alerts/subscribe', DEVICE);
    expect(kv.get('devices')).toBe(written);
    expect((await post('/alerts/unsubscribe', { endpoint: DEVICE.endpoint })).body).toMatchObject({ devices: 0 });
  });

  it('refuse a subscription that isn\'t at a push service', async () => {
    expect((await post('/alerts/subscribe', { ...DEVICE, endpoint: 'https://example.com/push' })).status).toBe(400);
    expect(pushes).toEqual([]);
  });

  it('set n to a whole number', async () => {
    expect((await post('/alerts/settings', { n: 50 })).body).toMatchObject({ n: 50 });
    expect((await post('/alerts/settings', { n: 0 })).status).toBe(400);
    expect((await post('/alerts/settings', { n: '50' })).status).toBe(400);
    expect((await get()).n).toBe(50);
  });

  it('send one device a test and answer what the push service said', async () => {
    await post('/alerts/subscribe', DEVICE);
    expect((await post('/alerts/test', { endpoint: DEVICE.endpoint })).body).toMatchObject({ ok: true, status: 201 } satisfies Partial<Sent>);
    pushStatus = 403;
    expect((await post('/alerts/test', { endpoint: DEVICE.endpoint })).body).toMatchObject({ ok: false, status: 403, reason: '{"reason":"BadJwtToken"}' });
    expect((await post('/alerts/test', { endpoint: 'https://web.push.apple.com/other' })).status).toBe(404);
  });

  it('take a POST where they change something and a GET where they don\'t', async () => {
    const wrong = await alertsRoute(new Request('https://drewhoover.com/pulse/api/alerts/settings'), '/alerts/settings', env);
    expect(wrong.status).toBe(405);
  });

  it('say so when the worker has no namespace', async () => {
    expect((await alertsRoute(new Request('https://drewhoover.com/pulse/api/alerts'), '/alerts', { ...env, ALERTS: undefined })).status).toBe(503);
  });
});
