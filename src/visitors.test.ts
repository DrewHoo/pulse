import { describe, expect, it } from 'vitest';
import { CARDS_SHOWN, landingAt, renderVisitors, type VisitorsView } from './visitors';
import { visitorsOf } from '../worker/visitors';
import type { Span, Visitors } from './stats';

const answer = (span: Span): Visitors =>
  ({ v: 2, span, fetchedAt: '2026-11-17T14:40:00.000Z', visitors: [], arrivals: [], reads: [] });
const view = (span: Span): VisitorsView => ({ span, cards: CARDS_SHOWN, site: null, landing: null, open: null, wide: false });

describe('focused time on visitor cards', () => {
  const now = new Date('2026-12-24T23:30Z');
  const at = now.getTime() - 60_000;
  const page = { name: 'view', device: 'a', at, own: { load: 'tab' }, url: 'https://puttingupnumbers.com/nfl/' };
  const report = { ...page, name: 'focused time', at: at + 20_000, own: { ...page.own, page: '/nfl/', start: at, ms: 20_000 } };
  const leave = { ...page, name: 'leave', at: at + 30_000, own: { ...page.own, seconds: 30, scroll: 75 } };
  const render = (events: Parameters<typeof visitorsOf>[0], wide = false) =>
    renderVisitors(visitorsOf(events, [], 'view', 'America/New_York', 'today', now), { ...view('today'), open: 'a', wide });

  it.each([true, false])('shows each visit’s own time with the visitor open (wide: %s)', wide => {
    const earlier = at - 3600_000;
    const html = render([{ ...page, at: earlier },
      { ...report, at: earlier + 300, own: { ...report.own, start: earlier, ms: 300 } }, page, report, leave], wide);
    expect(html.match(/30s <strong class="focused" title="Focused time">\(20s\)<\/strong>.*75%/g)).toHaveLength(wide ? 2 : 1);
    expect(html).toContain('(&lt;1s)</strong>');
  });

  it('keeps the estimate and omits missing measurements independently', () => {
    expect(render([page, report])).toContain('(20s)</strong>');
    expect(render([page, report, { ...page, at: at + 30_000, name: 'query' }])).toContain('30s~ <strong');
    const html = render([page, leave]);
    expect(html).toContain('30s <span class="dot">·</span> 75%');
    expect(html).not.toContain('title="Focused time"');
  });
});

describe('the visitors screen\'s span', () => {
  it('opens a grouped PUN arrival and filters cards by the full sport path', () => {
    const events = ['nba', 'nfl'].map(sport => ({ name: 'view', device: sport, at: Date.now(), own: {}, sport,
      url: `https://puttingupnumbers.com/${sport}/build/`, site: 'puttingupnumbers' }));
    const data = visitorsOf(events, [], 'view', 'America/New_York', 'today');
    const html = renderVisitors(data, { ...view('today'), landing: landingAt(data, '0 0') });
    expect(html).toContain('/nba/build');
    expect(html).toContain('/nfl/build');
    expect(html.match(/class="who/g)).toHaveLength(1);
  });
  it('expands crawler rows to the top paths with previous period counts even without visitors', () => {
    const data = answer('24h');
    data.crawlers = { at: data.fetchedAt, rows: [{ agent: 'GPTBot', site: 'cfb-streak-king', count: 12345,
      earlier: 111, bytes: 25000, forbidden: 0, paths: [{ path: '/cfb-streak-king/', count: 230 }] }] };
    const html = renderVisitors(data, view('24h'));
    expect(html).toContain('Crawled by Crawlers');
    expect(html).toContain('12,345');
    expect(html).toContain('prev 24h');
    expect(html).toContain('https://drewhoover.com/cfb-streak-king/');
  });

  it('keeps anonymous visits and their reason available when Cloudflare is unavailable', () => {
    const data = answer('week');
    data.crawlers = null;
    data.anonymous = [{ browser: 'Windows Chrome 146', site: 'PUN', visits: 57, earlier: 3, reason: 'Direct at 1920×1080.',
      paths: [{ path: '/cfb/teams/a/', href: 'https://puttingupnumbers.com/cfb/teams/a/', visits: 2 }] }];
    const html = renderVisitors(data, view('week'));
    expect(html).toContain('Named crawlers</h3><span class="n">reqs');
    expect(html).toContain('Cloudflare unavailable');
    expect(html).toContain('Anonymous crawlers</h3><span class="n">visits');
    expect(html).toContain('prev wk');
    expect(html).toContain('57</span><span class="w">3');
    expect(html).toContain('Direct at 1920×1080.');
    expect(html).toContain('href="https://puttingupnumbers.com/cfb/teams/a/"');
  });
  // Drew, 2026-11-29: a "last 24hrs" view beside "since midnight" and "7 days"
  it('offers since midnight, 24 hrs and 7 days, in that order, the chosen one lit', () => {
    const html = renderVisitors(answer('24h'), view('24h'));
    const buttons = [...html.matchAll(/<button type="button" data-span="([^"]+)" class="([^"]*)" aria-pressed="(true|false)">([^<]+)<\/button>/g)]
      .map(([, span, cls, pressed, words]) => [span, cls, pressed, words]);
    expect(buttons).toEqual([
      ['today', '', 'false', 'since midnight'],
      ['24h', 'on', 'true', '24 hrs'],
      ['week', '', 'false', '7 days'],
    ]);
  });

  it('says nobody in the span\'s own words', () => {
    expect(renderVisitors(answer('24h'), view('24h'))).toContain('nobody in 24 hours');
    expect(renderVisitors(answer('today'), view('today'))).toContain('nobody since midnight');
  });
});
