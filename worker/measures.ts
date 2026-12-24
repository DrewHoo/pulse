import { BOT_JQL, groupedCrawls, type DirectVisit } from './bots';
import { QUICK_SECONDS } from './thresholds';
import { addDays } from './time';

// The three numbers on Putting Up Numbers' screen (the README's "The three
// numbers" holds the definitions, and a changed definition resets the before).
// JQL sessions the events, since nothing else in Mixpanel can say what a
// visitor did first, and answers one row a day; measures() adds the days into
// windows here, so a window can change without touching the query.

// Everything a visitor can do that the numbers read, beside the pageview.
export const ACTS = ['query', 'find', 'split', 'open', 'answer'];
export const SESSION_MINUTES = 30;
export const RESOLVE_SECONDS = 2;
export const MEASURE_DAYS = 56;

export interface Tally {
  landings: number;
  hunted: number; // landings whose first act was a search or a sentence change
  acted: number;  // landings with any act
  named: number;  // the sessions' named pages, added up
}
export interface MeasureDay extends Tally { team: Tally; ms: number[] }
export type MeasureDays = Record<string, MeasureDay>;
type Pending = DirectVisit & { team: boolean; named: boolean };
type QueryDays = Record<string, MeasureDay & { direct?: Pending[] }>;

export interface MeasureWindow extends Tally {
  team: Tally;
  answers: number;
  median: number | null; // ms
  p90: number | null;
}
export interface Measures {
  week: MeasureWindow;   // the last 7 days, today among them
  month: MeasureWindow;  // the last 28 days, today among them
  before: MeasureWindow; // the 28 days before those
}

// JQL's time is in whole seconds, so a `query` and the pageview it causes
// usually share one, and so do a builder address and the page it resolved to:
// order() puts the search or sentence change first and the builder before the
// page. A visitor's events are sorted once they're all in, since groupByUser
// hands them over in batches.
export const MEASURES_JQL = String.raw`${BOT_JQL}
var HUNT = { query: 1, find: 1, split: 1 };
function pathOf(url) {
  var m = /^https?:\/\/[^\/?#]+([^?#]*)/.exec(String(url || ''));
  return (m ? m[1].replace(/\/+$/, '') : '') || '/';
}
function isBuilder(path) { return /^\/[^\/]+\/build$/.test(path); }
function isTeam(path) { return /^\/[^\/]+\/teams\/[^\/]+$/.test(path); }
function isView(e) { return e.n === params.event; }
function order(e) { return HUNT[e.n] ? 0 : e.n === 'open' ? 1 : isBuilder(e.p) ? 2 : 3; }
function dayOf(t) { return new Date(t + params.offset).toISOString().slice(0, 10); }
function tally() { return { landings: 0, hunted: 0, acted: 0, named: 0 }; }
function dayIn(days, day) {
  var d = days[day];
  if (!d) { d = tally(); d.team = tally(); d.ms = []; days[day] = d; }
  return d;
}
function add(into, from) {
  into.landings += from.landings; into.hunted += from.hunted; into.acted += from.acted; into.named += from.named;
}
function sessionsOf(events) {
  var out = [], cur = null, last = 0;
  for (var i = 0; i < events.length; i++) {
    if (!cur || events[i].t - last >= params.sessionMs) { cur = []; out.push(cur); }
    cur.push(events[i]);
    last = events[i].t;
  }
  return out;
}
// A single direct visit may belong to a group split between reduce calls.
// Hold it out until Pulse has all the browsers for the hour.
function setAside(session, days) {
  var first = null, quick = true;
  for (var i = 0; i < session.length; i++) {
    var e = session[i];
    if (isView(e)) {
      if (!first) first = e;
      else if (!first.pattern || first.pattern !== e.pattern) return false;
    } else if (e.n === 'leave') {
      if (e.taps > 0) return false;
      if (e.seconds >= ${QUICK_SECONDS}) quick = false;
    } else if (passive.indexOf(e.n) < 0) return false;
  }
  if (!first) return false;
  if (first.pattern) return true;
  if (!quick || !first.direct) return false;
  var day = dayIn(days, dayOf(first.t));
  if (!day.direct) day.direct = [];
  day.direct.push(first.direct);
  return true;
}
// A builder address the site resolved to a named page is the named page: the
// site's own replaceState, not a pageview of the reader's.
function withoutResolved(session) {
  return session.filter(function (e, i) {
    if (!isView(e) || !isBuilder(e.p)) return true;
    for (var j = i + 1; j < session.length; j++) {
      if (isView(session[j])) return isBuilder(session[j].p) || session[j].t - e.t > params.resolveMs;
    }
    return true;
  });
}
function count(days, session) {
  var kept = withoutResolved(session), landing = null, first = null, named = {};
  for (var i = 0; i < kept.length; i++) {
    var e = kept[i];
    if (isView(e)) {
      if (!isBuilder(e.p)) named[e.p] = 1;
      if (!landing) { landing = e; continue; }
    }
    if (!first && (!isView(e) || (landing && e.p !== landing.p))) first = e;
  }
  if (!landing) return;
  var one = { landings: 1, hunted: first && HUNT[first.n] ? 1 : 0, acted: first ? 1 : 0, named: Object.keys(named).length };
  var day = dayIn(days, dayOf(landing.t));
  add(day, one);
  if (isTeam(landing.p)) add(day.team, one);
}
function main() {
  return Events({ from_date: params.from, to_date: params.to })
    .filter(function (e) { return e.name !== 'focused time' && e.name !== 'ai fetch' && e.properties.$device_id &&
      String(e.properties.$current_url || '').replace(/^https?:\/\//, '').indexOf(params.url) === 0 && !ignored(e); })
    .groupByUser(function (seen, events) {
      seen = seen || [];
      for (var i = 0; i < events.length; i++) {
        var e = events[i], p = e.properties;
        var row = { n: e.name, t: e.time, p: pathOf(p.$current_url), ms: p.ms, taps: p.taps, seconds: p.seconds };
        if (isView(row)) {
          row.pattern = crawlerPattern(p);
          if (!row.pattern && !p.$referring_domain && !p.utm_source && (!p.$referrer || p.$referrer === '$direct') &&
              p.$os && p.$browser && p.$browser_version && p.$screen_width && p.$screen_height) {
            row.direct = { at: e.time, device: p.$device_id, site: params.url, path: row.p, team: isTeam(row.p),
              named: !isBuilder(row.p), os: p.$os, browser: p.$browser, browserVersion: p.$browser_version,
              screenWidth: p.$screen_width, screenHeight: p.$screen_height };
          }
        }
        seen.push(row);
      }
      return seen;
    })
    .reduce(function (accs, users) {
      var days = {};
      for (var a = 0; a < accs.length; a++) {
        for (var key in accs[a]) {
          var into = dayIn(days, key), from = accs[a][key];
          add(into, from); add(into.team, from.team); into.ms = into.ms.concat(from.ms);
          if (from.direct) into.direct = (into.direct || []).concat(from.direct);
        }
      }
      for (var u = 0; u < users.length; u++) {
        var acts = [];
        var visits = sessionsOf(users[u].value.sort(function (x, y) { return x.t - y.t || order(x) - order(y); }));
        for (var v = 0; v < visits.length; v++) {
          if (setAside(visits[v], days)) continue;
          for (var i = 0; i < visits[v].length; i++) {
            var e = visits[v][i];
            if (e.n === 'answer') {
              if (typeof e.ms === 'number') dayIn(days, dayOf(e.t)).ms.push(e.ms);
            } else if (isView(e) || params.acts.indexOf(e.n) >= 0) acts.push(e);
          }
        }
        var sessions = sessionsOf(acts);
        for (var s = 0; s < sessions.length; s++) count(days, sessions[s]);
      }
      return days;
    });
}`;

const tally = (): Tally => ({ landings: 0, hunted: 0, acted: 0, named: 0 });
const add = (into: Tally, from: Tally) => {
  into.landings += from.landings; into.hunted += from.hunted; into.acted += from.acted; into.named += from.named;
};

// A visit held out by setAside had one pageview and no acts. Only the
// totals go into the measures cache.
export function measureDays(answer: QueryDays): MeasureDays {
  const days: MeasureDays = {};
  for (const [date, { direct = [], ...day }] of Object.entries(answer)) {
    const crawls = new Set(groupedCrawls(direct));
    for (const visit of direct) {
      if (crawls.has(visit)) continue;
      const one = { landings: 1, hunted: 0, acted: 0, named: Number(visit.named) };
      add(day, one);
      if (visit.team) add(day.team, one);
    }
    days[date] = day;
  }
  return days;
}

// The value a share `q` of the sorted list sits at, the middle of the two for
// an even list's median.
export function quantile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const at = (sorted.length - 1) * q;
  const lo = sorted[Math.floor(at)]!;
  const hi = sorted[Math.ceil(at)]!;
  return Math.round(lo + (hi - lo) * (at - Math.floor(at)));
}

function windowOf(days: MeasureDays, from: string, to: string): MeasureWindow {
  const total = tally();
  const team = tally();
  const ms: number[] = [];
  for (const [date, day] of Object.entries(days)) {
    if (date < from || date > to) continue;
    add(total, day);
    add(team, day.team);
    ms.push(...day.ms);
  }
  ms.sort((a, b) => a - b);
  return { ...total, team, answers: ms.length, median: quantile(ms, 0.5), p90: quantile(ms, 0.9) };
}

export function measures(days: MeasureDays, today: string): Measures {
  return {
    week: windowOf(days, addDays(today, -6), today),
    month: windowOf(days, addDays(today, -27), today),
    before: windowOf(days, addDays(today, -55), addDays(today, -28)),
  };
}
