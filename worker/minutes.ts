import { groupBy, sumBy, uniq } from 'es-toolkit';
import { addressOf } from './names';
import { localMidnight, localNow } from './time';
import { FOCUSED, type SiteEvent } from './visitors';

// A browser earns time once, even across tabs. The two thresholds apply
// separately to each site (including each PUN sport) in the chosen period.
const FIVE_MINUTES = 300_000;
const MINUTE = 60_000;

export interface PageTime {
  page: string;
  href: string;
  ms: number;
  fiveMs: number;
  fiveVisitors: number;
}

interface DeviceTime {
  visitors: number;
  measured: number;
  ms: number;
  fiveVisitors: number;
  fiveMs: number;
  twoDays: number;
}

type Device = 'Mobile' | 'Desktop' | 'Unknown';

// Mixpanel's web SDK reports phones and tablets in $device. Missing
// $device alone tells us nothing about a browser's operating system.
function deviceOf(e: SiteEvent): Device {
  if (/^(iPhone|iPad|iPod Touch|Android|BlackBerry|Windows Phone)$/i.test(e.deviceName ?? '') ||
    /^(iOS|iPadOS|Android|BlackBerry|Windows Phone)$/i.test(e.os ?? '')) return 'Mobile';
  if (/^(Mac OS X|Windows|Linux|Chrome OS)$/i.test(e.os ?? '')) return 'Desktop';
  return 'Unknown';
}

export interface SiteTime extends DeviceTime {
  site: string;
  devices: Record<Device, DeviceTime>;
  topMs: number;
  medianMs: number | null;
  meanMs: number | null;
  days: (number | null)[];
  pages: PageTime[];
}

export interface Minutes {
  v: 1;
  fetchedAt: string;
  staleSince?: string | null;
  dates: string[];
  today: SiteTime[];
  week: SiteTime[];
}

interface Page { device: string; site: string; page: string; href: string }
interface Interval extends Page { start: number; end: number; load: string }
interface Time extends Page { day: number; ms: number }

// The URL on a timing report may already be the next page. Match the old
// path to a view in this load and take the label and link from that view.
function pageOf(e: SiteEvent, path?: string) {
  let url: URL;
  try { url = new URL(e.url); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (path !== undefined) url.pathname = path;
  const href = url.origin + url.pathname;
  const segment = url.pathname.split('/')[1];
  // A project can leave its registered `site` in storage for the index or blog.
  const site = url.hostname === 'drewhoover.com' && segment !== e.site ? undefined : e.site;
  // The home registers NBA. A sport's path also wins over another tab's
  // persisted sport. European clubs has a different slug than its sport.
  const sport = segment === 'european-clubs' ? 'soccer' : segment;
  const name = addressOf(href, site, sport);
  const key = JSON.stringify([e.device, e.own.load, name.site, href.replace(/\/+$/, '')]);
  return { key, page: { device: e.device, site: name.site, page: name.page, href } };
}

// Newer starts take precedence until they end. An older report can still
// have time left after a shorter one inside it. Exact repeats add nothing.
function splitOverlaps(intervals: Interval[], credit: (page: Page, start: number, end: number) => void) {
  const stack: Interval[] = [];
  let cursor = 0;
  function advance(until: number) {
    while (stack.length && cursor < until) {
      const current = stack.at(-1)!;
      const end = Math.min(until, current.end);
      if (end > cursor) {
        credit(current, cursor, end);
        cursor = end;
      }
      if (current.end <= cursor) stack.pop();
    }
  }
  for (const interval of intervals.sort((a, b) => a.start - b.start || a.site.localeCompare(b.site)
    || a.href.localeCompare(b.href) || a.load.localeCompare(b.load))) {
    advance(interval.start);
    stack.push(interval);
    cursor = interval.start;
  }
  advance(Infinity);
}

function siteTime(site: string, seen: string[], times: Time[], first: number, kinds: Map<string, Device>): SiteTime {
  const byBrowser = groupBy(times, (t) => t.device);
  const empty = (): DeviceTime => ({ visitors: 0, measured: 0, ms: 0, fiveVisitors: 0, fiveMs: 0, twoDays: 0 });
  const devices = { Mobile: empty(), Desktop: empty(), Unknown: empty() };
  const group = (id: string) => devices[kinds.get(id) ?? 'Unknown'];
  const visitors = uniq([...seen, ...Object.keys(byBrowser)]);
  for (const id of visitors) group(id).visitors++;
  const five = new Set<string>();
  let twoDays = 0;
  const totals = Object.entries(byBrowser).map(([device, parts]) => {
    const ms = sumBy(parts, (t) => t.ms);
    const bucket = group(device);
    bucket.measured++;
    bucket.ms += ms;
    if (ms >= FIVE_MINUTES) {
      five.add(device);
      bucket.fiveVisitors++;
      bucket.fiveMs += ms;
    }
    const days = Object.values(groupBy(parts, (t) => t.day));
    if (days.filter((day) => sumBy(day, (t) => t.ms) >= MINUTE).length >= 2) {
      twoDays++;
      bucket.twoDays++;
    }
    return ms;
  }).sort((a, b) => a - b);
  const measured = totals.length;
  const ms = sumBy(totals, (n) => n);
  const days = groupBy(times, (t) => t.day);
  const pages = Object.values(groupBy(times, (t) => t.page)).map((parts) => {
    const { page, href } = parts[0]!;
    const long = parts.filter((t) => five.has(t.device));
    return { page, href, ms: sumBy(parts, (t) => t.ms), fiveMs: sumBy(long, (t) => t.ms),
      fiveVisitors: uniq(long.map((t) => t.device)).length };
  });
  return {
    site, devices, visitors: visitors.length, measured, ms, twoDays,
    fiveVisitors: five.size, fiveMs: sumBy(pages, (p) => p.fiveMs), topMs: totals.at(-1) ?? 0,
    medianMs: measured ? (totals[Math.floor((measured - 1) / 2)]! + totals[Math.floor(measured / 2)]!) / 2 : null,
    meanMs: measured ? ms / measured : null,
    days: Array.from({ length: 7 - first }, (_, i) => {
      const parts = days[first + i];
      return parts ? sumBy(parts, (t) => t.ms) : null;
    }),
    pages: pages.sort((a, b) => b.ms - a.ms || a.page.localeCompare(b.page)),
  };
}

export function minutesOf(events: SiteEvent[], pageview: string, tz: string, now: Date): Minutes {
  const starts = Array.from({ length: 7 }, (_, i) => localMidnight(tz, now, 6 - i));
  const end = now.getTime();
  const seen: { site: string; device: string; at: number }[] = [];
  const views = new Map<string, Page>();
  const kinds = new Map<string, Device>();
  for (const e of events) {
    if (e.name !== pageview || e.at > end) continue;
    const view = pageOf(e);
    if (!view) continue;
    // Keep a browser's whole total together. A positive mobile signal
    // wins if a tablet also identified itself as a Mac.
    const kind = deviceOf(e);
    if (kind === 'Mobile' || (kind === 'Desktop' && !kinds.has(e.device))) kinds.set(e.device, kind);
    seen.push({ site: view.page.site, device: e.device, at: e.at });
    if (typeof e.own.load === 'string' && e.own.load) views.set(view.key, view.page);
  }
  const intervals: Interval[] = [];
  let unmatched = 0;
  for (const e of events) {
    if (e.name !== FOCUSED) continue;
    const { start, ms, page, load } = e.own;
    if (typeof load !== 'string' || !load) continue;
    if (typeof start !== 'number' || !Number.isSafeInteger(start) || typeof ms !== 'number' ||
      !Number.isInteger(ms) || ms <= 0 || ms > MINUTE || typeof page !== 'string' || !page.startsWith('/')) continue;
    if (start >= end || start + ms <= starts[0]!) continue;
    const report = pageOf(e, page);
    const view = report && views.get(report.key);
    if (!view) { unmatched++; continue; }
    intervals.push({ ...view, load, start, end: Math.min(start + ms, end) });
  }
  if (unmatched) console.info(`focused time: ${unmatched} reports without a matching view`);
  const times: Time[] = [];
  for (const browser of Object.values(groupBy(intervals, (t) => t.device))) {
    splitOverlaps(browser, (page, from, to) => {
      starts.forEach((midnight, day) => {
        const ms = Math.min(to, starts[day + 1] ?? end) - Math.max(from, midnight);
        if (ms > 0) times.push({ ...page, day, ms });
      });
    });
  }
  const period = (first: number) => {
    const visitors = groupBy(seen.filter((v) => v.at >= starts[first]!), (v) => v.site);
    const measured = groupBy(times.filter((t) => t.day >= first), (t) => t.site);
    return uniq([...Object.keys(visitors), ...Object.keys(measured)])
      .map((site) => siteTime(site, (visitors[site] ?? []).map((v) => v.device), measured[site] ?? [], first, kinds))
      .sort((a, b) => b.ms - a.ms || a.site.localeCompare(b.site));
  };
  return { v: 1, fetchedAt: now.toISOString(), dates: starts.map((at) => localNow(tz, new Date(at)).date),
    today: period(6), week: period(0) };
}
