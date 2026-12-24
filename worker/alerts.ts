import { countBy } from 'es-toolkit';
import { SESSION_MINUTES } from './measures';
import { sourceName } from './names';
import { fromBase64Url, isSubscription, publicKeyOf, send, type Sent, type Subscription, type Vapid } from './push';
import { ALERT_AT } from './thresholds';
import { addressesOf, exportDays, separateCrawlers, visitsByBrowser, type SiteEvent } from './visitors';

// The alert: a notification on Drew's devices when the visitors in the last
// hour reach a number he picks. A cron trigger runs a check every few minutes
// (`check`), the rule decides whether it sends (`decide`), and the page's
// routes hold the devices and the number (`alertsRoute`).
// specs/alerts.spec.md has the rules and the reasons.

const HOUR_MS = 3_600_000;
/** After a 429 a check asks Mixpanel nothing for this long, as the screens' groups do. */
const BACKOFF_MS = 600_000;
/** A notification names this many sites and this many sources. */
const NAMED = 3;
/** Newer alerts replace older ones, waiting at the push service or on the screen. */
const TOPIC = 'visitors';
const MAX_N = 100_000;

// ---------------------------------------------------------------------------
// The count
// ---------------------------------------------------------------------------

export interface Named { name: string; n: number }

/** The visitors with a page view in the 60 minutes before a check, and the sites and sources with the most of them. */
export interface LastHour { count: number; sites: Named[]; sources: Named[] }

const mostFirst = (names: string[]): Named[] => Object.entries(countBy(names, (name) => name))
  .map(([name, n]) => ({ name, n }))
  .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

/**
 * A visitor counts once, by their latest visit with a page view in the hour:
 * its site is where it landed and its source where it came from, as the
 * visitors screen has them.
 */
export function lastHour(events: SiteEvent[], pageview: string, now: Date): LastHour {
  const to = now.getTime();
  const inHour = (e: SiteEvent) => e.name === pageview && e.at > to - HOUR_MS && e.at <= to;
  const readers = separateCrawlers(events, pageview, now).events;
  const here = visitsByBrowser(readers, pageview).flatMap(({ visits }) => {
    const visit = visits.filter((ofVisit) => ofVisit.some(inHour)).at(-1);
    if (!visit) return [];
    const first = visit[0]!;
    return [{ site: addressesOf(visit, pageview)[0]!.site, source: sourceName(first.referrer, first.utmSource) }];
  });
  return { count: here.length, sites: mostFirst(here.map((v) => v.site)), sources: mostFirst(here.map((v) => v.source)) };
}

// ---------------------------------------------------------------------------
// The rule
// ---------------------------------------------------------------------------

/** What the rule remembers between checks. */
export interface Memory {
  n: number;                // the number the last alert went at; another n starts over
  alertedAt: number | null; // UTC milliseconds
  alertedCount: number;
  under: boolean;           // the count has been under n since the last alert
}

const NEVER = (n: number): Memory => ({ n, alertedAt: null, alertedCount: 0, under: false });

/**
 * Whether a check sends. The count has to be n or more, and then: no alert
 * has gone at this n, or the count is double the last alert's, or the count
 * has been under n since and the last alert was an hour ago or more.
 */
export function decide(was: Memory, count: number, n: number, now: number): { send: boolean; memory: Memory } {
  const memory = was.n === n ? was : NEVER(n);
  if (count < n) return { send: false, memory: { ...memory, under: true } };
  const first = memory.alertedAt === null;
  const doubled = !first && count >= 2 * memory.alertedCount;
  const again = !first && memory.under && now - memory.alertedAt! >= HOUR_MS;
  if (!first && !doubled && !again) return { send: false, memory };
  return { send: true, memory: { n, alertedAt: now, alertedCount: count, under: false } };
}

// ---------------------------------------------------------------------------
// The notification
// ---------------------------------------------------------------------------

export interface Message { title: string; body: string; navigate: string }

const visitors = (count: number) => `${count} visitor${count === 1 ? '' : 's'} in the last hour`;
const line = (named: Named[]) => named.slice(0, NAMED).map(({ name, n }) => `${name} ${n}`).join(' · ');

/** The count, the sites and the sources. A tap opens the visitors screen, whose Arrivals has the same sources. */
export function messageOf(hour: LastHour, page: string): Message {
  const body = [line(hour.sites), hour.sources.length > 0 ? `from ${line(hour.sources)}` : ''].filter((l) => l !== '');
  return { title: visitors(hour.count), body: body.join('\n'), navigate: `${page}?v=visitors` };
}

const testMessage = (count: number | null, n: number, page: string): Message => ({
  title: 'pulse can reach this device',
  body: `${count === null ? 'No check has run yet' : visitors(count)}. The alert is at ${n}.`,
  navigate: page,
});

/**
 * A message as a declarative Web Push, which iOS 18.4 and later shows without
 * running the page's code. 8030 is the value WebKit reads as "this is one".
 * public/sw.js shows the same object where a browser doesn't.
 */
export const declarative = (m: Message, tag = TOPIC) =>
  ({ web_push: 8030, notification: { title: m.title, body: m.body, navigate: m.navigate, tag } });

// ---------------------------------------------------------------------------
// What the worker keeps
// ---------------------------------------------------------------------------

/** The part of a KV namespace the alert uses, so the page can read this module's types without the Workers'. */
export interface Store {
  get<T>(key: string, type: 'json'): Promise<T | null>;
  put(key: string, value: string): Promise<void>;
}

export interface AlertEnv {
  ALERTS?: Store;           // a KV namespace: devices, settings and state, a key each
  VAPID_JWK?: string;       // secret: the push key pair, a private JWK (scripts/gen-vapid.mjs)
  VAPID_SUBJECT: string;    // the contact address a push's token carries
  PULSE_PAGE: string;       // the page's address, which a notification opens
  PAGEVIEW_EVENT: string;
}

interface Device extends Subscription { added: string }
interface Settings { n: number }

/** The rule's memory, and what the last check found. Only a check writes it. */
export interface State extends Memory {
  checkedAt: string | null;
  count: number | null;
  refused: string | null; // what the push service said, when the last alert reached no device
  backoffUntil: number;   // after a 429, no check asks Mixpanel before this
}

/** The page's view of the alert. */
export interface Alerts {
  v: 1;
  key: string | null;       // what a browser subscribes with; null when the worker has no key pair
  n: number;
  devices: number;
  checkedAt: string | null;
  count: number | null;
  alertedAt: string | null;
  alertedCount: number | null;
  refused: string | null;
}

function vapidOf(env: AlertEnv): Vapid | null {
  if (!env.VAPID_JWK) return null;
  try {
    const jwk = JSON.parse(env.VAPID_JWK) as JsonWebKey;
    // a secret that isn't a P-256 private key reads as no key, which the screen says
    return jwk.d && fromBase64Url(publicKeyOf(jwk)).length === 65 ? { jwk, subject: env.VAPID_SUBJECT } : null;
  } catch { return null; }
}

async function kept(kv: Store) {
  const [devices, settings, state] = await Promise.all([
    kv.get<Device[]>('devices', 'json'), kv.get<Settings>('settings', 'json'), kv.get<State>('state', 'json'),
  ]);
  const n = settings?.n ?? ALERT_AT;
  return {
    devices: devices ?? [],
    n,
    state: state ?? { ...NEVER(n), checkedAt: null, count: null, refused: null, backoffUntil: 0 },
  };
}

const put = (kv: Store, key: 'devices' | 'settings' | 'state', value: unknown) => kv.put(key, JSON.stringify(value));

async function alertsOf(env: AlertEnv): Promise<Alerts> {
  const { devices, n, state } = await kept(env.ALERTS!);
  const vapid = vapidOf(env);
  return {
    v: 1,
    key: vapid ? publicKeyOf(vapid.jwk) : null,
    n,
    devices: devices.length,
    checkedAt: state.checkedAt,
    count: state.count,
    alertedAt: state.alertedAt === null ? null : new Date(state.alertedAt).toISOString(),
    alertedCount: state.alertedAt === null ? null : state.alertedCount,
    refused: state.refused,
  };
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

/** Browsers' events for the UTC days `from` to `to`, straight from the export. */
export type Load = (from: string, to: string) => Promise<SiteEvent[]>;

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const said = (sent: Sent) => `${sent.status}${sent.reason ? ` ${sent.reason}` : ''}`;

/**
 * One run of the schedule, answering what it did for the log. With no device
 * subscribed it asks Mixpanel nothing. An alert that reached no device isn't
 * remembered as sent, so the next check tries again.
 */
export async function check(env: AlertEnv, load: Load, now: Date = new Date()): Promise<string> {
  const vapid = vapidOf(env);
  if (!env.ALERTS || !vapid) return 'not set up';
  const { devices, n, state } = await kept(env.ALERTS);
  if (devices.length === 0) return 'no device';
  if (state.backoffUntil > now.getTime()) return 'waiting out a 429';

  // Activity just before the hour can distinguish a reader from a crawler.
  const days = exportDays(now, 1 + SESSION_MINUTES / 60);
  let events: SiteEvent[];
  try {
    events = await load(days[0]!, days.at(-1)!);
  } catch (e) {
    const limited = (e as { status?: number }).status === 429;
    if (limited) await put(env.ALERTS, 'state', { ...state, backoffUntil: now.getTime() + BACKOFF_MS } satisfies State);
    return `failed: ${why(e)}`;
  }

  const hour = lastHour(events, env.PAGEVIEW_EVENT, now);
  const decided = decide(state, hour.count, n, now.getTime());
  const checked = { checkedAt: now.toISOString(), count: hour.count, backoffUntil: 0 };
  if (!decided.send) {
    await put(env.ALERTS, 'state', { ...decided.memory, ...checked, refused: state.refused } satisfies State);
    return `${hour.count} of ${n}`;
  }

  const message = declarative(messageOf(hour, env.PULSE_PAGE));
  const sent = await Promise.all(devices.map((device) => send(device, message, vapid, { topic: TOPIC })));
  const here = devices.filter((_, i) => !sent[i]!.gone);
  if (here.length < devices.length) await put(env.ALERTS, 'devices', here);
  const reached = sent.filter((s) => s.ok).length;
  const refused = reached > 0 ? null : said(sent.find((s) => !s.ok)!);
  const memory: Memory = reached > 0 ? decided.memory : state; // unreached, the rule remembers nothing new
  await put(env.ALERTS, 'state', { ...memory, ...checked, refused } satisfies State);
  return reached > 0 ? `${hour.count} of ${n}: alerted ${reached} of ${devices.length}` : `${hour.count} of ${n}: no device took it (${refused})`;
}

// ---------------------------------------------------------------------------
// The routes
// ---------------------------------------------------------------------------

export interface Answer { status: number; body: unknown }
const refuse = (status: number, error: string): Answer => ({ status, body: { error } });

const ROUTES = new Map<string, 'GET' | 'POST'>([
  ['/alerts', 'GET'], ['/alerts/subscribe', 'POST'], ['/alerts/unsubscribe', 'POST'], ['/alerts/settings', 'POST'], ['/alerts/test', 'POST'],
]);
export const isAlertsRoute = (path: string) => ROUTES.has(path);

/** The alert's routes, behind the worker's token check. Every one but `test` answers the alert as it now stands. */
export async function alertsRoute(req: Request, path: string, env: AlertEnv): Promise<Answer> {
  const method = ROUTES.get(path);
  if (!method) return refuse(404, 'not found');
  if (req.method !== method) return refuse(405, 'method not allowed');
  const kv = env.ALERTS;
  if (!kv) return refuse(503, 'alerts not set up: the worker has no ALERTS namespace');
  if (path === '/alerts') return { status: 200, body: await alertsOf(env) };

  const asked = await req.json().catch(() => null) as Record<string, unknown> | null;
  const { devices, n, state } = await kept(kv);
  const endpoint = typeof asked?.endpoint === 'string' ? asked.endpoint : null;

  if (path === '/alerts/settings') {
    const to = asked?.n;
    if (typeof to !== 'number' || !Number.isInteger(to) || to < 1 || to > MAX_N) return refuse(400, `n is a whole number from 1 to ${MAX_N}`);
    if (to !== n) await put(kv, 'settings', { n: to } satisfies Settings);
  } else if (path === '/alerts/unsubscribe') {
    if (!endpoint) return refuse(400, 'no endpoint');
    if (devices.some((d) => d.endpoint === endpoint)) await put(kv, 'devices', devices.filter((d) => d.endpoint !== endpoint));
  } else {
    const vapid = vapidOf(env);
    if (!vapid) return refuse(503, 'alerts not set up: the worker has no VAPID_JWK secret');
    if (path === '/alerts/test') {
      const device = devices.find((d) => d.endpoint === endpoint);
      if (!device) return refuse(404, 'this device is not subscribed');
      const sent = await send(device, declarative(testMessage(state.count, n, env.PULSE_PAGE), 'test'), vapid, { ttl: 60 });
      if (sent.gone) await put(kv, 'devices', devices.filter((d) => d !== device));
      return { status: 200, body: sent };
    }
    if (!isSubscription(asked)) return refuse(400, 'not a push subscription');
    const { keys: { p256dh, auth } } = asked;
    const known = devices.find((d) => d.endpoint === asked.endpoint);
    // written only when it is new, since the app sends its subscription every time it opens
    if (known?.keys.p256dh !== p256dh || known.keys.auth !== auth) {
      const device: Device = { endpoint: asked.endpoint, keys: { p256dh, auth }, added: new Date().toISOString() };
      await put(kv, 'devices', [...devices.filter((d) => d !== known), device]);
    }
  }
  return { status: 200, body: await alertsOf(env) };
}
