import { describe, expect, it } from 'vitest';
import { minutesOf } from './minutes';
import type { SiteEvent } from './visitors';

const midnight = Date.parse('2026-12-20T05:00:00Z');
const now = new Date(midnight + 3_600_000);
const read = (events: SiteEvent[], at = now) => minutesOf(events, 'view', 'America/New_York', at);
function view(device: string, path = '/nhl/a', at = midnight, load = 'abc'): SiteEvent {
  return { device, name: 'view', url: `https://puttingupnumbers.com${path}`, site: 'puttingupnumbers',
    sport: 'nhl', at, own: { load } };
}
function report(v: SiteEvent, start: number, ms: number): SiteEvent {
  return { ...v, at: start + ms, name: 'focused time', own: { ...v.own, page: new URL(v.url).pathname, start, ms } };
}
const minutes = (v: SiteEvent, n: number) => Array.from({ length: n }, (_, i) => report(v, v.at + i * 60_000, 60_000));

describe('person-minutes', () => {
  it('keeps blog posts and other personal pages under one site with full paths', () => {
    const events = ['/blog/one/', '/blog/two/', '/camera-guide/'].flatMap((path, i) => {
      const v = { ...view('a', path, midnight + 60000 * i), site: 'camera-guide', url: `https://drewhoover.com${path}` };
      return [v, ...minutes(v, 1)];
    });
    expect(read(events).today).toMatchObject([{ site: 'drewhoover.com', visitors: 1, ms: 180000,
      pages: [{ page: '/blog/one' }, { page: '/blog/two' }, { page: '/camera-guide' }] }]);
  });

  it('keeps the seventh completed date out of the seven days including today', () => {
    const old = view('old', '/nba/', midnight - 7 * 86400000);
    const recent = view('recent', '/nhl/', midnight - 86400000);
    const result = read([old, ...minutes(old, 2), recent, ...minutes(recent, 1)]);
    expect(result.completed).toEqual([120000, 0, 0, 0, 0, 0, 60000]);
    expect(result.week).toMatchObject([{ site: 'PUN NHL', ms: 60000 }]);
  });
  it('reports older visible time separately, counting only increases across visits and no invented pages', () => {
    const old = { ...view('reader', '/cfb/', midnight - 2 * 86_400_000), own: {}, os: 'Windows' };
    const leave = (seconds: number, minutes: number) => ({ ...old, name: 'leave',
      at: old.at + minutes * 60_000, own: { load: 'tab', seconds } });
    const events = [old, leave(120, 2), leave(180, 3), leave(180, 4), leave(200, 60),
      { ...old, at: old.at + 120 * 60_000 }, leave(320, 122), leave(320, 123)];
    const result = read(events.reverse());
    expect(result.week[0]?.ms).toBe(0);
    expect(result.visible.today).toEqual([]);
    expect(result.visible.week[0]).toMatchObject({ ms: 300_000, fiveMs: 300_000, fiveVisitors: 1, pages: [],
      days: [null, null, null, null, 300_000, null, null], devices: { Desktop: { fiveMs: 300_000 } } });
  });

  it('caps time in view separately by site, keeps visits on their start date and excludes unmatched sports', () => {
    const a = view('x', '/nhl/', midnight - 600_000);
    const b = view('x', '/cfb/');
    const leave = (v: SiteEvent, load: string, seconds: number) => ({ ...v, name: 'leave', at: midnight + 1000, own: { load, seconds } });
    const { visible } = read([a, b, leave(a, 'a', 4000), leave(b, 'b', 75), leave(view('x', '/nba/'), 'c', 60)]);
    expect(visible.week).toMatchObject([{ site: 'PUN NHL', ms: 1_800_000 }, { site: 'PUN CFB', ms: 75_000 }]);
    expect(visible.today).toMatchObject([{ site: 'PUN CFB', measured: 0 }]);
  });

  it('splits the same visitors and qualifying minutes by device without guessing from screen size', () => {
    const phone = { ...view('a'), deviceName: 'iPhone' };
    const tablet = { ...view('b'), deviceName: 'iPad', os: 'Mac OS X' };
    const pc = { ...view('c', '/nhl/', midnight - 60_000), os: 'Windows' };
    const events = [phone, ...minutes(phone, 1), tablet, { ...tablet, deviceName: undefined },
      pc, ...minutes(pc, 6), view('d'), report(view('d'), midnight, 3000), { ...view('e'), os: 'Android' }];
    const answer = read(events);
    expect(answer).toEqual(read([...events].reverse()));
    expect(answer.week[0]?.devices).toEqual({
      Mobile: { visitors: 3, measured: 1, ms: 60_000, fiveVisitors: 0, fiveMs: 0, twoDays: 0 },
      Desktop: { visitors: 1, measured: 1, ms: 360_000, fiveVisitors: 1, fiveMs: 360_000, twoDays: 1 },
      Unknown: { visitors: 1, measured: 1, ms: 3000, fiveVisitors: 0, fiveMs: 0, twoDays: 0 },
    });
    expect(answer.today[0]?.devices.Desktop).toMatchObject({ ms: 300_000, fiveVisitors: 1, twoDays: 0 });
  });

  it('counts a minute on each date independently of the five-minute threshold', () => {
    const a = view('a', '/nhl/', midnight - 60_000);
    const b = view('b', '/nhl/', midnight - 60_000);
    const events = [a, b, ...minutes(a, 2), ...minutes(b, 1), report(b, midnight, 59_999)];
    expect(read(events).week[0]).toMatchObject({ twoDays: 1, fiveVisitors: 0, medianMs: 119_999.5 });
  });

  it('keeps two projects on the same host separate and drops stale site names on the blog', () => {
    const events = ['blog', 'cfb-streak-king', 'hostile-territory'].flatMap((site, i) => {
      const v = { ...view('x'), site: i ? site : 'hostile-territory', url: `https://drewhoover.com/${site}/` };
      return [v, report(v, midnight + i * 1000, 1000)];
    });
    expect(read(events).today.map(s => s.site)).toEqual(['drewhoover.com', 'hostile territory', 'streak king']);
  });

  it('counts each browser across its pages and dates, then qualifies its pages separately for each period', () => {
    const a = view('one', '/nhl/a/', midnight - 120_000);
    const b = view('one', '/nhl/b?sort=foo');
    const c = view('two');
    const d = view('three');
    const { today, week } = read([a, ...minutes(a, 2), b, ...minutes(b, 4), c, ...minutes(c, 1),
      d, report(d, midnight, 30_000), view('four')]);
    expect(week[0]).toMatchObject({ site: 'PUN NHL', ms: 450_000, measured: 3, visitors: 4,
      fiveVisitors: 1, fiveMs: 360_000, twoDays: 1, topMs: 360_000, medianMs: 60_000, meanMs: 150_000,
      days: [null, null, null, null, null, 120_000, 330_000],
      pages: [{ page: '/b', href: 'https://puttingupnumbers.com/nhl/b', fiveMs: 240_000, fiveVisitors: 1 },
        { page: '/a', ms: 210_000, fiveMs: 120_000, fiveVisitors: 1 }] });
    expect(today[0]).toMatchObject({ ms: 330_000, fiveVisitors: 0, fiveMs: 0, twoDays: 0 });
  });

  it('takes the newer path during overlap and counts replays once, independent of arrival order', () => {
    const a = view('x'), b = view('x', '/nhl/b'), c = view('y', '/nhl/b');
    const old = { ...report(a, midnight, 40_000), url: b.url };
    const events = [a, b, c, old, old, report(b, midnight + 30_000, 20_000), report(c, midnight, 10_000)];
    expect(read(events)).toEqual(read([...events].reverse()));
    expect(read(events).today[0]).toMatchObject({ ms: 60_000, pages: [{ page: '/a', ms: 30_000 }, { page: '/b', ms: 30_000 }] });
    expect(read([a, b, old, report(b, midnight + 10_000, 5000)]).today[0]?.pages[0]?.ms).toBe(35_000);
  });

  it('keeps hockey, CFB and home separate, even with the same load or a stale registered sport', () => {
    const a = view('x'), b = view('x', '/cfb/a', midnight + 300_000), home = view('x', '/');
    const { today } = read([a, ...minutes(a, 5), b, ...minutes(b, 4), report(b, b.at + 240_000, 59_999), home]);
    expect(today).toMatchObject([{ site: 'PUN NHL', fiveVisitors: 1 }, { site: 'PUN CFB', fiveVisitors: 0 },
      { site: 'PUN', measured: 0, medianMs: null, meanMs: null }]);
  });

  it('drops orphan, invalid and legacy reports, and clips time at the answer', () => {
    const v = view('x');
    const r = report(v, midnight, 30_000);
    expect(read([v, { ...r, name: 'leave' }, { ...r, device: 'other' }, report(view('x', '/nhl/b'), midnight, 1000),
      report(view('x', '/nhl/a', midnight, 'other'), midnight, 10), report(v, midnight, -1), report(v, midnight, 60_001),
      report(v, now.getTime() - 1000, 5000)]).today[0]).toMatchObject({ ms: 1000, visitors: 1, measured: 1 });
  });

  it.each(['2026-03-09T04:00:00Z', '2026-11-02T05:00:00Z'])('splits at Eastern midnight after a clock change: %s', (iso) => {
    const at = Date.parse(iso);
    const v = view('x', '/cfb/', at - 30_000);
    const answer = read([v, report(v, v.at, 60_000)], new Date(at + 60_000));
    expect(answer.today[0]).toMatchObject({ visitors: 1, measured: 1, ms: 30_000 });
    expect(answer.week[0]?.days.slice(-2)).toEqual([30_000, 30_000]);
  });
});
