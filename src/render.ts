import { LIST_ROWS, PATHS, type PathKey } from '../worker/shape';
import type { Measures, MeasureWindow, RedditRow, Row, ShareRow, SourceLanding, Stats, Tally } from './stats';

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const fmt = (n: number) => n.toLocaleString('en-US');

const pct = (now: number, then: number) => {
  if (then === 0) return now === 0 ? '' : 'new';
  const p = Math.round(((now - then) / then) * 100);
  return p > 0 ? `+${p}%` : p < 0 ? `−${-p}%` : '0%';
};

const clock = (h: number, m: number) =>
  `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`;

const hourLabel = (h: number) => (h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`);

// "45s", "1m 26s", "2h 5m": time in view.
export function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return seconds % 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds / 60}m`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

export function durationMs(ms: number): string {
  return ms > 0 && ms < 1000 ? '&lt;1s' : duration(Math.round(ms / 1000));
}

export function ago(fetchedAt: string, now: Date = new Date()): string {
  const s = Math.max(0, Math.round((now.getTime() - new Date(fetchedAt).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

// Visitors by hour: yesterday as ghost bars behind today's solid ones, the
// current hour in the accent color. Both scale to the larger day's peak. The
// SVG stretches to the width, so its labels are HTML, which keeps them their
// size at any width.
function bars(s: Stats): string {
  const W = 24, H = 48, gap = 1.5;
  const yesterdayHours = s.hours.yesterdayVisitors;
  const todayHours = s.hours.todayVisitors;
  const peak = Math.max(1, ...yesterdayHours, ...todayHours.map((n) => n ?? 0));
  const y = (n: number) => H - (n / peak) * H;
  const rects = Array.from({ length: 24 }, (_, h) => {
    const x = h * W + gap;
    const ghost = yesterdayHours[h] ?? 0;
    const today = todayHours[h] ?? null;
    const g = `<rect class="ghost" x="${x}" y="${y(ghost)}" width="${W - gap * 2}" height="${H - y(ghost)}"/>`;
    const t = today === null ? '' :
      `<rect class="${h === s.hour ? 'now' : 'today'}" x="${x}" y="${y(today)}" width="${W - gap * 2}" height="${Math.max(today > 0 ? 1 : 0, H - y(today))}"/>`;
    return g + t;
  }).join('');
  const ticks = [0, 6, 12, 18].map((h) => `<span style="left:${(h / 24) * 100}%">${hourLabel(h)}</span>`).join('');
  return `<div class="hours">
    <svg class="bars" viewBox="0 0 ${24 * W} ${H}" preserveAspectRatio="none" aria-label="visitors by hour, today over yesterday">${rects}</svg>
    <span class="peak">${fmt(peak)}</span>
    <div class="ticks">${ticks}</div>
  </div>`;
}

// Under each day's bar: minutes in view, the median visit and pages a visit,
// of the visits that started that day (worker/landings.ts, Counts). The page
// and the worker deploy apart, so an answer from a worker older than the page
// has days without them, and the days then draw as they did.
function days(s: Stats): string {
  const peak = Math.max(1, ...s.days.map((d) => d.visitors));
  const letter = (date: string) => 'SMTWTFS'[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const timed = s.days.every((d) => (d as Partial<typeof d>).visits !== undefined);
  const time = (d: Stats['days'][number]) => `
      <em title="minutes in view, ${fmt(d.visits)} visits">${d.median === null ? '–' : `${fmt(Math.round(d.seconds / 60))}m`}</em>
      <em title="the median visit">${d.median === null ? '–' : duration(d.median)}</em>
      <em title="pages a visit">${d.visits === 0 ? '–' : d.pagesAVisit.toFixed(1)}</em>`;
  return `<div class="days${timed ? ' timed' : ''}">${s.days.map((d, i) => `
    <div class="day${i === s.days.length - 1 ? ' is-today' : ''}">
      <b>${fmt(d.visitors)}</b>
      <i style="height:${Math.round((d.visitors / peak) * 100)}%" title="${fmt(d.n)} views"></i>
      <span>${letter(d.date)}</span>${timed ? time(d) : ''}
    </div>`).join('')}</div>
  ${timed ? '<p class="foot recur">Under each day: minutes in view, the median visit and pages a visit, of the visits that started that day.</p>' : ''}`;
}

// Today's visitors lead each row, then today's views and the week's views
// (visitors don't sum across days, so the week stays in views).
function list(title: string, rows: Row[], empty = 'nothing this week', foot = ''): string {
  const peak = Math.max(1, ...rows.map((r) => r.visitors));
  const body = rows.length === 0 ? `<div class="empty">${esc(empty)}</div>` : rows.map((r) => `
    <div class="row" title="${esc(r.name)}">
      <span class="name"><i class="bar" style="width:${Math.round((r.visitors / peak) * 100)}%"></i>${esc(r.name)}</span>
      <span class="n">${fmt(r.visitors)}</span>
      <span class="v">${fmt(r.today)}</span>
      <span class="w">${fmt(r.week)}</span>
    </div>`).join('');
  return `<section class="list">
    <header><h2>${title}</h2><span class="n">vis</span><span class="v">views</span><span class="w">7d views</span></header>
    ${body}
    ${foot ? `<p class="foot">${esc(foot)}</p>` : ''}
  </section>`;
}

// Link previews: one row per app a Streak King link was pasted into. No
// visitors column, since a preview is a bot's fetch, not a person.
function shares(rows: ShareRow[] | null): string {
  const peak = Math.max(1, ...(rows ?? []).map((r) => r.week));
  const body = rows === null ? `<div class="empty">${NO_ANSWER}</div>`
    : rows.length === 0 ? `<div class="empty">no links shared this week</div>` : rows.map((r) => `
    <div class="row">
      <span class="name"><i class="bar" style="width:${Math.round((r.week / peak) * 100)}%"></i>${esc(r.name)}</span>
      <span class="n">${fmt(r.today)}</span>
      <span class="v"></span>
      <span class="w">${fmt(r.week)}</span>
    </div>`).join('');
  return `<section class="list">
    <header><h2>Shared in</h2><span class="n">today</span><span class="v"></span><span class="w">7d</span></header>
    ${body}
    <p class="foot">Streak King link previews by app. Their clicks arrive as (direct).</p>
  </section>`;
}

// Pages an assistant fetched to answer someone (the share workers' `ai fetch`),
// under the AI assistants list: that one counts the visits an assistant sent,
// this one the pages it read, most of which no visit follows. No visitors
// column, as with a link preview: a fetch is a server's, not a person's.
function aiReads(rows: ShareRow[]): string {
  const peak = Math.max(1, ...rows.map((r) => r.week));
  const body = rows.length === 0 ? `<div class="empty">no pages read this week</div>` : rows.map((r) => `
    <div class="row">
      <span class="name"><i class="bar" style="width:${Math.round((r.week / peak) * 100)}%"></i>${esc(r.name)}</span>
      <span class="n">${fmt(r.today)}</span>
      <span class="v"></span>
      <span class="w">${fmt(r.week)}</span>
    </div>`).join('');
  return `<section class="list">
    <header><h2>Read by AI</h2><span class="n">today</span><span class="v"></span><span class="w">7d</span></header>
    ${body}
    <p class="foot">Pages an assistant fetched to answer someone. A visit follows only if they tap the citation.</p>
  </section>`;
}

function crawlers(data: Stats['crawlers'], all: boolean): string {
  if (data === undefined) return '';
  const rows = data?.rows ?? [];
  const peak = Math.max(1, ...rows.map(r => r.week));
  const body = rows.map(r => `
    <div class="row">
      <span class="name"><i class="bar" style="width:${Math.round(r.week / peak * 100)}%"></i>${esc(r.name)}</span>
      <span class="n">${fmt(r.today)}</span>
      <span class="w">${fmt(r.week)}</span>
      <span class="v">${r.bytes > 0 && r.bytes < 500000 ? '&lt;1' : fmt(Math.round(r.bytes / 1e6))}</span>
    </div>`).join('');
  const denied = rows.filter(r => r.forbidden).map(r => `${esc(r.name)}: ${fmt(r.forbidden)}`).join(', ');
  return `<section class="list crawlers">
    <header><h2>Crawlers</h2><span class="n">today</span><span class="w">7d</span><span class="v">MB 7d</span></header>
    ${body || `<div class="empty">${data ? 'no crawler requests this week' : 'Cloudflare unavailable'}</div>`}
    ${data ? `<p class="foot">Cloudflare estimates by user agent, including errors. MB is megabytes sent over 7 days.${all ? ' Excludes Breathing Index.' : ''} Updated ${esc(new Date(data.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}.</p>` : ''}
    ${denied ? `<p class="foot">403 Forbidden this week: ${denied}.</p>` : ''}
  </section>`;
}

// The link previews come from the Query API apart from the rest of the screen.
const NO_ANSWER = "Mixpanel didn't answer; trying again in half an hour";

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// "2026-10-17 21" as "Sat 9p", or "9p" when it is today.
function when(at: string, today: string): string {
  const [date = '', hh = '0'] = at.split(' ');
  const h = Number(hh);
  const hour = h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`;
  if (date === today) return hour;
  return `${DAY[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${hour}`;
}

// A Streak King URL as its view: the path under the site and the query, with
// the commas and colons the board writes percent-encoded read back.
function viewName(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return url; }
  const path = u.pathname.replace(/^\/cfb-streak-king/, '') || '/';
  return decodeURIComponent(`${path}${u.search}`.replace(/\+/g, ' '));
}

// "Sat 8p", or "8p" when it is today, in the phone's own timezone.
export function whenAt(at: number, now: Date = new Date()): string {
  const then = new Date(at);
  const hour = hourLabel(then.getHours());
  return then.toDateString() === now.toDateString() ? hour : `${DAY[then.getDay()]} ${hour}`;
}

// The pages Reddit's visitors landed on this week. Reddit's referrer never
// names a thread, so a landing address is the nearest thing to a link someone
// posted: one row a link, whichever posts and comments carry it.
function redditLandings(landings: SourceLanding[] | undefined): string {
  if (!landings) return ''; // an answer kept from before the list existed
  const rows = landings.slice(0, LIST_ROWS).map((l) => `
    <div class="row landed">
      <span class="name"><a href="${esc(l.href)}" target="_blank" rel="noopener noreferrer"><span class="site">${esc(l.site)}</span> ${esc(l.page)}${l.query ? `<q>?${esc(l.query)}</q>` : ''}</a>${l.isNew ? ' <mark>new</mark>' : ''}</span>
      <span class="n">${fmt(l.visitors)}</span>
      <span class="w">${esc(whenAt(l.first))}</span>
    </div>`).join('');
  return `
    <h3 class="cols"><span>links people arrived by, 7 days</span><span class="n">vis</span><span class="w">first</span></h3>
    ${rows || `<div class="empty">nobody arrived by a Reddit link this week</div>`}
    <p class="foot">Each page a visit from Reddit landed on. One row a link, whichever posts and comments carry it, and a link nobody clicked isn't here.</p>`;
}

const isSite = (url: string) => { try { return new URL(url).hostname === 'drewhoover.com'; } catch { return false; } };

// Leads to look up on Reddit: each link Reddit fetched, with how it fetched
// it. The reddit-referred views above them are the dependable line.
function reddit(s: Stats): string {
  const r = s.reddit ?? { views: { name: 'reddit', today: 0, visitors: 0, week: 0 }, links: [] };
  const kind = (l: RedditRow) => [l.crawler ? 'link post' : '', l.text ? 'in text' : ''].filter(Boolean).join(' + ');
  const body = r.links === null ? `<div class="empty">${NO_ANSWER}</div>`
    : r.links.length === 0 ? `<div class="empty">no Reddit fetches this week</div>` : r.links.map((l) => `
    <div class="row lead" title="${esc(l.url)}">
      <span class="name">${isSite(l.url)
        ? `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(viewName(l.url))}</a>`
        : esc(viewName(l.url))}</span>
      <span class="k">${esc(kind(l))}</span>
      <span class="w">${esc(when(l.at, s.date))}</span>
    </div>`).join('');
  return `<section class="list">
    <header><h2>Reddit</h2><span class="n">vis</span><span class="v">views</span><span class="w">7d views</span></header>
    <div class="row">
      <span class="name">referred</span>
      <span class="n">${fmt(r.views.visitors)}</span>
      <span class="v">${fmt(r.views.today)}</span>
      <span class="w">${fmt(r.views.week)}</span>
    </div>
    ${redditLandings(s.redditLandings)}
    <h3>links Reddit fetched</h3>
    ${body}
    <p class="foot">A link post's URL is fetched by Reddit's crawler (a draft can be too); a link in a post's or comment's text, &amp;amp;-escaped. Leads, not a count: look them up on Reddit.</p>
  </section>`;
}

const share = (t: Tally) => (t.landings === 0 ? '–' : `${((t.hunted / t.landings) * 100).toFixed(1)}%`);
const depth = (t: Tally) => (t.landings === 0 ? '–' : (t.named / t.landings).toFixed(2));
const ms = (n: number | null) => (n === null ? '–' : `${fmt(n)}ms`);

// Putting Up Numbers' three numbers, the README's definitions: the week, the
// month and the month before it, so a change reads against its before.
export function measuresList(m: Measures): string {
  const row = (name: string, read: (w: MeasureWindow) => string, sub = false) => `
    <div class="row${sub ? ' sub' : ''}">
      <span class="name">${esc(name)}</span>
      <span class="n">${esc(read(m.week))}</span>
      <span class="n">${esc(read(m.month))}</span>
      <span class="n">${esc(read(m.before))}</span>
    </div>`;
  return `<section class="list measures">
    <header><h2>Three numbers</h2><span class="n">7d</span><span class="n">28d</span><span class="n">28d before</span></header>
    ${row('Hunting', share)}
    ${row('team pages', (w) => share(w.team), true)}
    ${row('Instant', (w) => ms(w.median))}
    ${row('Depth', depth)}
    ${row('team pages', (w) => depth(w.team), true)}
    <p class="foot">Hunting: ${fmt(m.month.hunted)} of ${fmt(m.month.landings)} landings in 28 days (${fmt(m.month.team.landings)} on team pages) opened on a search or a sentence change; ${fmt(m.month.acted)} did anything. Instant: ${m.month.answers ? `the median of ${fmt(m.month.answers)} answers, 90th percentile ${ms(m.month.p90)}` : 'no answers yet'}. Depth: named pages a session.</p>
  </section>`;
}

const SCREENS = ['numbers', 'visitors', 'landings', 'minutes'] as const;
export type Screen = (typeof SCREENS)[number];
export const isScreen = (s: string | null): s is Screen => SCREENS.some((name) => name === s);

// The top of every screen: the screens' names, and when the answer was
// fetched, which is the refresh button. `asOf` is HTML. main.ts puts the
// fetching icon (fetching.ts) in the empty span after each paint.
export function topBar(screen: Screen, asOf = 'pulse'): string {
  return `
  <header class="top">
    <nav class="screens" aria-label="screens">${SCREENS.map((name) =>
      `<button type="button" data-screen="${name}" class="${name === screen ? 'on' : ''}" aria-pressed="${name === screen}">${name}</button>`,
    ).join('')}</nav>
    <button type="button" class="asof" id="refresh" aria-label="refresh">${asOf}<span id="fetching"></span></button>
  </header>`;
}

// The path filter, a row of buttons under the header; main.ts wires the clicks.
function picker(current: PathKey | undefined): string {
  if (!current) return '';
  return `<nav class="paths" aria-label="pages">${PATHS.map((p) =>
    `<button type="button" data-path="${p.key}" class="${p.key === current ? 'on' : ''}" aria-pressed="${p.key === current}">${esc(p.label)}</button>`,
  ).join('')}</nav>`;
}

// `alert` is the alert's section (alerts.ts), which main.ts draws from its own answer.
export function render(s: Stats, note = '', path: PathKey = s.path, alert = ''): string {
  const t = s.totals;
  // the worker served a kept copy because Mixpanel refused or failed
  if (!note && s.staleSince) note = `Mixpanel didn't answer (likely its hourly limit): numbers from ${ago(s.staleSince)}`;
  const vsYday = pct(t.todayVisitorHours, t.yesterdayVisitorHoursToHour);
  const back = s.returning;
  return `
  ${topBar('numbers', `as of ${clock(s.hour, s.minute)} · <span id="ago">${ago(s.fetchedAt)}</span>`)}
  ${picker(path)}
  ${note ? `<p class="note">${esc(note)}</p>` : ''}
  <div class="numbers">
  <section class="today">
  <div class="hero">
    <div class="stat big"><b>${fmt(t.thisHourVisitors)}</b><span>visitors this hour <em>${s.minute}m in · ${fmt(t.thisHour)} views</em></span></div>
    <div class="stat"><b>${fmt(t.lastHourVisitors)}</b><span>last hour <em>${fmt(t.lastHour)} views</em></span></div>
    <div class="stat"><b>${back ? fmt(back.today) : '–'}</b><span>returning <em>today</em></span></div>
  </div>
  ${bars(s)}
  <div class="strip">
    <div class="stat"><b>${fmt(t.todayVisitors)}</b><span>today <em>${fmt(t.today)} views</em></span></div>
    <div class="stat"><b class="${vsYday.startsWith('−') ? 'down' : 'up'}">${esc(vsYday || '±0')}</b><span>vs yday so far</span></div>
    <div class="stat"><b>${fmt(t.yesterdayVisitors)}</b><span>yday <em>${fmt(t.yesterday)} views</em></span></div>
    <div class="stat"><b>${back ? fmt(back.weekVisitors) : fmt(t.weekVisitorsPerDay)}</b><span>${back ? '7 days' : 'per day, 7d'} <em>${fmt(t.week)} views</em></span></div>
  </div>
  ${days(s)}
  <p class="foot recur">Real users only: no bots, none of Drew's devices.</p>
  ${back ? `<p class="foot recur">${fmt(back.week)} of the week's ${fmt(back.weekVisitors)} visitors came on two or more days; ${fmt(back.today)} of today's ${fmt(t.todayVisitors)} had been here earlier in the week.</p>` : ''}
  ${s.queries ? `<p class="foot recur">This week, ${fmt(s.queries.visitors)} ran a query. ${fmt(s.queries.repeat)} ran at least 5 across two or more visits.</p>` : ''}
  </section>
  ${s.measures ? measuresList(s.measures) : ''}
  <div class="lists">
    ${list('Referrers', s.referrers)}
    ${list('AI assistants', s.ai ?? [], 'no AI referrals this week', 'By utm_source, else referrer. ChatGPT and Perplexity tag their links and send no referrer.')}
    ${s.aiReads ? aiReads(s.aiReads) : ''}
    ${path === 'breathing-index' ? '<p class="foot">Breathing Index runs outside Cloudflare. Crawler counts are unavailable.</p>' : crawlers(s.crawlers, path === 'all')}
    ${path === 'puttingupnumbers' ? list('Sports', s.sports ?? [], 'nothing this week') : ''}
    ${list('Pages', s.pages)}
    ${shares(s.shares)}
    ${reddit(s)}
    ${alert}
  </div>
  </div>`;
}

// A screen with no answer to draw: loading, no token, or a failure. `path` is
// the numbers screen's filter, so its picker still shows.
export function renderMessage(screen: Screen, title: string, body: string, path?: PathKey): string {
  return `
  ${topBar(screen)}
  ${screen === 'numbers' ? picker(path) : ''}
  <section class="message"><h2>${esc(title)}</h2><p>${esc(body)}</p></section>`;
}
