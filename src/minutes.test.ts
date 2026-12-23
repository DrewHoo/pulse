import { describe, expect, it } from 'vitest';
import { minutesOf } from '../worker/minutes';
import { renderMinutes } from './minutes';

const now = new Date('2026-12-21T16:00:00Z');
const start = now.getTime() - 30_000;
const view = { name: 'view', url: 'https://puttingupnumbers.com/nhl/teams/bruins/?state=foo', at: start, device: 'a', own: { load: 'tab' } };
const report = { ...view, name: 'focused time', own: { load: 'tab', page: '/nhl/teams/bruins/', start, ms: 25_000 } };
const data = minutesOf([view, report, { ...view, url: 'https://drewhoover.com/blog/' }], 'view', 'America/New_York', now);

describe('minutes', () => {
  it('shows all-site totals, average and peak for the active clock', () => {
    const dates = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
    const html = renderMinutes({ ...data, dates, completed: [0, 0, 0, 420000, 0, 0, 0] }, { period: 'week', site: null }, true);
    expect(html).toContain('1m</b><span>daily avg');
    expect(html).toContain('7m</b><span>peak day<em>Dec 27');
    expect(html).toContain('25s</b><span>today');
  });
  it('shows time in view with its own caveat and no focused pages', () => {
    const old = minutesOf([view, { ...view, name: 'leave', own: { load: 'tab', seconds: 30 } }],
      'view', 'America/New_York', now);
    const html = renderMinutes(old, { period: 'week', site: 'PUN NHL', visible: true }, true);
    expect(html).toContain('Includes idle time');
    expect(html).toContain('PUN NHL <b>30s');
    expect(html).not.toContain('Partial data');
    expect(html).not.toContain('minute-page');
  });

  it('compares shares of all visitors and sustained visitors even when coverage differs', () => {
    const mixed = minutesOf([{ ...view, os: 'Mac OS X' }, report, { ...view, device: 'b', deviceName: 'iPhone' }],
      'view', 'America/New_York', now);
    const html = renderMinutes(mixed, { period: 'today', site: 'PUN NHL' }, false);
    expect(html).toContain('Mobile – · Desktop 25s');
    expect(html).toContain('1<small>50%</small>');
    expect(html).toContain('25s<small>100%</small>');
    expect(html).not.toContain('Unknown');
    expect(html).not.toContain('NaN');
  });

  it('keeps the week and its pages local and marks the partial week', () => {
    const html = renderMinutes(data, { period: 'week', site: 'PUN NHL' }, false);
    expect(html).toContain('Partial data');
    expect(html).toContain('Visitors active on 2+ days');
    expect(html).toContain('Visitors with recorded time');
    expect(html).toContain('Total minutes');
    expect(html).toContain('Minutes from 5m+ visitors');
    expect(html).toContain('Time recorded for 1 of 1 visitor · top visitor 100%');
    expect(html).toContain('href="https://puttingupnumbers.com/nhl/teams/bruins/"');
    expect(html).not.toContain('state=foo');
    expect(html).toContain('Time recorded for 0 of 1 visitor');
    expect(html).not.toContain('NaN');
  });
  it('opens the leading site alongside the desktop list and shows stale data', () => {
    const html = renderMinutes({ ...data, staleSince: now.toISOString() }, { period: 'today', site: null }, true);
    expect(html).toContain('Using data from');
    expect(html).toContain('<h2>PUN NHL <b>25s</b>');
    expect(html).not.toContain('2+ days');
    expect(html).toContain('Partial data');
  });
});
