import { groupBy } from 'es-toolkit';
import { addressOf } from './names';
import { sports } from './sports';
import type { SiteEvent } from './visitors';

export const FOCUSED = 'focused time';
export interface Page { device: string; site: string; page: string; href: string }
interface Interval extends Page { start: number; end: number; load: string; views: SiteEvent[] }

// The URL on a timing report may already be the next page. Match the old
// path to a view in this load and take the label and link from that view.
export function pageOf(e: SiteEvent, path?: string) {
  let url: URL;
  try { url = new URL(e.url); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (path !== undefined) url.pathname = path;
  const href = url.origin + url.pathname;
  const segment = url.pathname.split('/')[1];
  const drew = url.hostname.replace(/^www\./, '') === 'drewhoover.com';
  // The home registers NBA. A sport's path also wins over another tab's
  // persisted sport. European clubs has a different slug than its sport.
  const sport = segment === 'european-clubs' ? 'soccer' : segment;
  const name = drew && !sports.includes(segment ?? '')
    ? { site: 'drewhoover.com', page: url.pathname.replace(/\/+$/, '') || '/' }
    : addressOf(href, drew ? segment : e.site, sport);
  const key = JSON.stringify([e.device, e.own.load, name.site, href.replace(/\/+$/, '')]);
  return { key, page: { device: e.device, site: name.site, page: name.page, href } };
}

export function pageViews(events: SiteEvent[], pageview: string, end: number) {
  return events.flatMap(event => {
    if (event.name !== pageview || event.at > end) return [];
    const view = pageOf(event);
    return view ? [{ ...view, event }] : [];
  });
}

type Credit = (interval: Interval, start: number, end: number) => void;

// Newer starts take precedence until they end. An older report can still
// have time left after a shorter one inside it. Exact repeats add nothing.
function splitOverlaps(intervals: Interval[], credit: Credit) {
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

// Minutes and Visitors count the same intervals. A tab can revisit the
// same path across visits, so keep all matching views for Visitors.
export function focusedTime(events: SiteEvent[], views: ReturnType<typeof pageViews>, from: number, end: number, credit: Credit) {
  const byPage = new Map<string, { page: Page; views: SiteEvent[] }>();
  for (const { key, page, event } of views) {
    if (typeof event.own.load !== 'string' || !event.own.load) continue;
    const match = byPage.get(key);
    if (match) match.views.push(event);
    else byPage.set(key, { page, views: [event] });
  }
  const intervals: Interval[] = [];
  let unmatched = 0;
  for (const e of events) {
    if (e.name !== FOCUSED) continue;
    const { start, ms, page, load } = e.own;
    if (typeof load !== 'string' || !load) continue;
    if (typeof start !== 'number' || !Number.isSafeInteger(start) || typeof ms !== 'number' ||
      !Number.isInteger(ms) || ms <= 0 || ms > 60_000 || typeof page !== 'string' || !page.startsWith('/')) continue;
    if (start >= end || start + ms <= from) continue;
    const report = pageOf(e, page);
    const match = report && byPage.get(report.key);
    if (!match) { unmatched++; continue; }
    intervals.push({ ...match.page, views: match.views, load, start, end: Math.min(start + ms, end) });
  }
  if (unmatched) console.info(`focused time: ${unmatched} reports without a matching view`);
  for (const browser of Object.values(groupBy(intervals, t => t.device))) splitOverlaps(browser, credit);
}
