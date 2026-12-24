import { groupBy, sumBy, uniq } from 'es-toolkit';
import { focusedTime, pageOf, pageViews, type Page } from './focusedTime';
import { localMidnight, localNow } from './time';
import { visitsByBrowser, type SiteEvent } from './visitors';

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
  completed?: number[]; // total milliseconds on each of the preceding seven dates
  visible: { today: SiteTime[]; week: SiteTime[]; completed?: number[] };
}

interface Time { device: string; site: string; day: number; ms: number; path?: Page }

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
  const pages = Object.values(groupBy(times.filter(t => t.path), (t) => t.path!.page)).map((parts) => {
    const { page, href } = parts[0]!.path!;
    const long = parts.filter((t) => five.has(t.device));
    return { page, href, ms: sumBy(parts, (t) => t.ms), fiveMs: sumBy(long, (t) => t.ms),
      fiveVisitors: uniq(long.map((t) => t.device)).length };
  });
  return {
    site, devices, visitors: visitors.length, measured, ms, twoDays,
    fiveVisitors: five.size, fiveMs: sumBy(times, t => five.has(t.device) ? t.ms : 0), topMs: totals.at(-1) ?? 0,
    medianMs: measured ? (totals[Math.floor((measured - 1) / 2)]! + totals[Math.floor(measured / 2)]!) / 2 : null,
    meanMs: measured ? ms / measured : null,
    days: Array.from({ length: 8 - first }, (_, i) => {
      const parts = days[first + i];
      return parts ? sumBy(parts, (t) => t.ms) : null;
    }),
    pages: pages.sort((a, b) => b.ms - a.ms || a.page.localeCompare(b.page)),
  };
}

// `leave` reports cumulative visible seconds, including idle time. Read
// increases across visits, even for reports we can't credit to a visit.
// There is no reliable per-path clock in this data.
function timeInView(events: SiteEvent[], pageview: string, starts: number[], end: number): Time[] {
  const times: Time[] = [];
  for (const browser of visitsByBrowser(events.filter(e => e.at <= end), pageview)) {
    const previous = new Map<string, number>();
    const increase = new Map<SiteEvent, number>();
    for (const e of browser.events) {
      if (e.name !== 'leave') continue;
      const { load, seconds } = e.own;
      if (typeof load !== 'string' || !load || typeof seconds !== 'number' || !Number.isFinite(seconds)) continue;
      const last = previous.get(load) ?? 0;
      if (seconds <= last) continue;
      previous.set(load, seconds);
      increase.set(e, (seconds - last) * 1000);
    }
    for (const visit of browser.visits) {
      const day = starts.filter(at => at <= visit[0]!.at).length - 1;
      if (day < 0) continue;
      const totals = new Map<string, number>();
      for (const e of visit) {
        if (e.name !== pageview) continue;
        const view = pageOf(e);
        if (view) totals.set(view.page.site, 0);
      }
      for (const e of visit) {
        const ms = increase.get(e);
        if (!ms) continue;
        const site = pageOf(e)?.page.site;
        if (site && totals.has(site)) totals.set(site, Math.min(30 * MINUTE, totals.get(site)! + ms));
      }
      for (const [site, ms] of totals) {
        if (ms) times.push({ site, device: browser.device, day, ms });
      }
    }
  }
  return times;
}

export function minutesOf(events: SiteEvent[], pageview: string, tz: string, now: Date): Minutes {
  const starts = Array.from({ length: 8 }, (_, i) => localMidnight(tz, now, 7 - i));
  const end = now.getTime();
  const seen: { site: string; device: string; at: number }[] = [];
  const views = pageViews(events, pageview, end);
  const kinds = new Map<string, Device>();
  for (const { event: e, page } of views) {
    // Keep a browser's whole total together. A positive mobile signal
    // wins if a tablet also identified itself as a Mac.
    const kind = deviceOf(e);
    if (kind === 'Mobile' || (kind === 'Desktop' && !kinds.has(e.device))) kinds.set(e.device, kind);
    seen.push({ site: page.site, device: e.device, at: e.at });
  }
  const times: Time[] = [];
  focusedTime(events, views, starts[0]!, end, (page, from, to) => {
    starts.forEach((midnight, day) => {
      const ms = Math.min(to, starts[day + 1] ?? end) - Math.max(from, midnight);
      if (ms > 0) times.push({ site: page.site, device: page.device, path: page, day, ms });
    });
  });
  const period = (first: number, parts: Time[]) => {
    const visitors = groupBy(seen.filter((v) => v.at >= starts[first]!), (v) => v.site);
    const measured = groupBy(parts.filter((t) => t.day >= first), (t) => t.site);
    return uniq([...Object.keys(visitors), ...Object.keys(measured)])
      .map((site) => siteTime(site, (visitors[site] ?? []).map((v) => v.device), measured[site] ?? [], first, kinds))
      .sort((a, b) => b.ms - a.ms || a.site.localeCompare(b.site));
  };
  function clock(parts: Time[]) {
    const completed = Array<number>(7).fill(0);
    for (const { day, ms } of parts) if (day < 7) completed[day] = completed[day]! + ms;
    return { today: period(7, parts), week: period(1, parts), completed };
  }
  return { v: 1, fetchedAt: now.toISOString(), dates: starts.slice(1).map((at) => localNow(tz, new Date(at)).date),
    ...clock(times), visible: clock(timeInView(events, pageview, starts, end)) };
}
