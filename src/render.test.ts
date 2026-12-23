import { describe, expect, it } from 'vitest';
import { numbersOf } from '../worker/numbers';
import type { SiteEvent } from '../worker/visitors';
import { render } from './render';
import type { Stats } from './stats';

const SK = 'https://drewhoover.com/cfb-streak-king/';
const at = (local: string) => Date.parse(`${local.replace(' ', 'T')}:00-04:00`);
const event = (name: string, local: string, own: SiteEvent['own'] = {}): SiteEvent => ({ name, at: at(local), device: 'a', url: SK, own });
const stats = numbersOf(
  [event('$mp_web_page_view', '2026-10-11 09:00'), event('leave', '2026-10-11 09:02', { load: 'l', seconds: 95, scroll: 40, taps: 1 })],
  [{ at: at('2026-10-11 08:00'), assistant: 'claude', url: `${SK}longest-home-win-streaks/` }],
  '$mp_web_page_view', { date: '2026-10-11', hour: 11, minute: 38, tz: 'America/New_York' }, 'cfb-streak-king',
  { shares: null, redditLinks: null, measures: null, redditLandings: [] }, new Date('2026-10-11T15:38:00Z'),
);

describe('the numbers screen\'s days', () => {
  it('shows the two weekly query counts only when the worker sends them', () => {
    expect(render(stats)).not.toContain('ran a query');
    expect(render({ ...stats, path: 'puttingupnumbers', queries: { visitors: 17, repeat: 0 } }))
      .toContain('17 ran a query. 0 ran at least 5 across two or more visits.');
  });

  it('puts minutes in view, the median visit and pages a visit under each day', () => {
    const html = render(stats);
    expect(html).toContain('class="days timed"');
    expect(html).toContain('<em title="the median visit">1m 35s</em>');
    expect(html).toContain('<em title="pages a visit">1.0</em>');
  });

  it('draws the days as they were from a worker older than the page, whose days have no time', () => {
    const older = { ...stats, days: stats.days.map(({ date, n, visitors }) => ({ date, n, visitors })) } as unknown as Stats;
    const html = render(older);
    expect(html).toContain('class="days"');
    expect(html).not.toContain('the median visit');
    expect(html).not.toContain('NaN');
  });
});

describe('the pages assistants read', () => {
  it('shows crawlers separately from assistant reads on Cloudflare sites', () => {
    const crawlers = { at: '2026-12-23T15:00:00Z', rows: [{ name: 'ClaudeBot', today: 5, week: 17000, bytes: 8500000, forbidden: 4 }] };
    expect(render({ ...stats, crawlers })).toContain('ClaudeBot');
    expect(render({ ...stats, crawlers, path: 'breathing-index' })).not.toContain('ClaudeBot');
    const html = render({ ...stats, crawlers, path: 'puttingupnumbers' });
    expect(html).toContain('403 Forbidden this week: ClaudeBot: 4');
    expect(html.indexOf('Crawlers')).toBeGreaterThan(html.indexOf('Read by AI'));
    expect(render({ ...stats, crawlers: null, path: 'puttingupnumbers' })).toContain('Cloudflare unavailable');
  });
  it('lists them under the AI assistants, with no visitors column', () => {
    const html = render(stats);
    expect(html).toContain('<h2>Read by AI</h2>');
    expect(html.indexOf('Read by AI')).toBeGreaterThan(html.indexOf('AI assistants'));
    expect(html).toMatch(/Claude<\/span>\s*<span class="n">1<\/span>\s*<span class="v"><\/span>\s*<span class="w">1<\/span>/);
  });

  it('draws no list from a worker older than the page, or on a filter whose site reports none', () => {
    const { aiReads: _, ...older } = stats;
    expect(render(older as Stats)).not.toContain('Read by AI');
    expect(render({ ...stats, aiReads: null })).not.toContain('Read by AI');
    expect(render({ ...stats, aiReads: [] })).toContain('no pages read this week');
  });
});
