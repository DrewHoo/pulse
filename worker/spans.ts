// Its own module so the page can read the spans without the worker's code.

/**
 * The windows the visitors screen offers, in the picker's order. `today` and
 * `week` start at a local midnight, today's or six days before it; `24h`
 * starts 24 hours before the answer, whatever the clock says. A window's
 * arrivals are compared with the same hours `comparedDaysBack` earlier (for
 * `24h`, the 24 hours before it). An arrival is new when the `newAfterDays`
 * before the window hold none like it.
 */
export const SPANS = {
  today: { days: 1, fromMidnight: true, comparedDaysBack: 1, newAfterDays: 2 },
  '24h': { days: 1, fromMidnight: false, comparedDaysBack: 1, newAfterDays: 2 },
  week: { days: 7, fromMidnight: true, comparedDaysBack: 7, newAfterDays: 7 },
} as const;
export type Span = keyof typeof SPANS;
export const isSpan = (s: unknown): s is Span => typeof s === 'string' && Object.hasOwn(SPANS, s);
