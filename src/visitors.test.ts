import { describe, expect, it } from 'vitest';
import { CARDS_SHOWN, renderVisitors, type VisitorsView } from './visitors';
import type { Span, Visitors } from './stats';

const answer = (span: Span): Visitors =>
  ({ v: 2, span, fetchedAt: '2026-11-17T14:40:00.000Z', visitors: [], arrivals: [], reads: [] });
const view = (span: Span): VisitorsView => ({ span, cards: CARDS_SHOWN, site: null, landing: null, open: null, wide: false });

describe('the visitors screen\'s span', () => {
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
