import { ago, duration, esc, topBar } from './render';
import type { Minutes, PageTime, SiteTime } from './stats';
import { addDays } from '../worker/time';

export interface MinutesView { period: 'today' | 'week'; site: string | null; visible?: boolean }

const count = (n: number) => n.toLocaleString('en-US');
const total = (ms: number) => ms >= 60_000 ? `${count(Math.round(ms / 60_000))}m` : perVisitor(ms);
function perVisitor(ms: number | null): string {
  if (ms === null) return '–';
  if (ms > 0 && ms < 1000) return '&lt;1s';
  return duration(Math.round(ms / 1000));
}

function days(site: SiteTime, dates: string[]) {
  const high = Math.max(1, ...site.days.map((ms) => ms ?? 0));
  return `<div class="minute-days">${site.days.map((ms, i) => {
    const name = new Date(`${dates[i]}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    return `<div title="${dates[i]}"><b>${ms === null ? '–' : total(ms)}</b>
      <span><i style="height:${100 * (ms ?? 0) / high}%"></i></span>${i === 6 ? 'so far' : name}</div>`;
  }).join('')}</div>`;
}

function pageRow(p: PageTime) {
  return `<div class="minute-page">
    <a href="${esc(p.href)}" target="_blank" rel="noopener noreferrer">${esc(p.page)}</a>
    <b>${total(p.ms)}</b><span>${total(p.fiveMs)} · ${count(p.fiveVisitors)} ${p.fiveVisitors === 1 ? 'visitor' : 'visitors'}</span>
  </div>`;
}

function devices(s: SiteTime) {
  // A saved answer from before the device breakdown still has usable totals.
  if (!s.devices) return '';
  const groups = Object.entries(s.devices).filter(([name, d]) => name !== 'Unknown' || d.visitors);
  const row = (label: string, key: keyof SiteTime['devices']['Mobile']) => {
    const format = key === 'ms' || key === 'fiveMs' ? total : count;
    return `<tr><th scope="row">${label}</th>${groups.map(([, d]) => {
      const missing = !d.measured && key !== 'visitors' && key !== 'measured';
      const share = s[key] && !missing ? `<small>${Math.round(d[key] * 100 / s[key])}%</small>` : '';
      return `<td>${missing ? '–' : format(d[key])}${share}</td>`;
    }).join('')}</tr>`;
  };
  return `<table class="minute-devices" aria-label="Visitors and minutes by device">
    <thead><tr><th>Device</th>${groups.map(([name]) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
    <tbody>${row('Visitors', 'visitors')}${row('Visitors with recorded time', 'measured')}${row('Total minutes', 'ms')}
    ${row('5m+ visitors', 'fiveVisitors')}${row('Minutes from 5m+ visitors', 'fiveMs')}
    ${s.days.length === 7 ? row('Visitors active on 2+ days', 'twoDays') : ''}</tbody>
  </table><p class="foot">Percentages show each device’s share of the row. Mobile includes tablets.</p>`;
}

const coverage = (s: SiteTime) => `Time recorded for ${count(s.measured)} of ${count(s.visitors)} ${s.visitors === 1 ? 'visitor' : 'visitors'}`;

function detail(s: SiteTime, dates: string[], wide: boolean) {
  const rest = s.pages.slice(3);
  return `<section class="minute-detail">
    ${wide ? `<h2>${esc(s.site)} <b>${s.measured ? total(s.ms) : '–'}</b></h2>` : ''}
    ${wide && s.measured ? `<p class="lede">${coverage(s)}</p>` : ''}
    ${!s.measured ? `<p class="empty">Page views only. No time reported.</p>${devices(s)}` : `
    <div class="minute-summary">
      <span>Median <b>${perVisitor(s.medianMs)}</b></span>
      <span>Mean <b>${perVisitor(s.meanMs)}</b></span>
      <span>From 5m+ visitors <b>${total(s.fiveMs)}</b></span>
    </div>
    ${s.days.length === 7 ? days(s, dates) : ''}
    ${devices(s)}
    ${s.pages.length ? `
    <div class="minute-page captions"><span>Pages</span><span>Time</span><span>From 5m+ visitors</span></div>
    ${s.pages.slice(0, 3).map(pageRow).join('')}
    ${rest.length ? `<details data-key="pages ${esc(s.site)}"><summary class="more">Show ${count(rest.length)} more</summary>${rest.map(pageRow).join('')}</details>` : ''}
    <p class="foot">Median and mean include only visitors with recorded time. The last column counts time on this page from visitors who spent at least five minutes anywhere on ${esc(s.site)}.</p>` :
      '<p class="foot">Time in view covers the whole visit. Only focused time can break it down by page.</p>'}`}
  </section>`;
}

function headlines(data: Minutes, visible: boolean) {
  const { today, week, completed } = visible ? data.visible : data;
  const sum = (sites: SiteTime[]) => sites.reduce((n, s) => n + s.ms, 0);
  const full = (completed ?? []).map((ms, i) => ({ ms, date: addDays(data.dates[0]!, i - 1) }))
    .filter(d => visible || d.date > '2026-12-20');
  const peak = full.reduce<typeof full[number] | undefined>((best, d) => !best || d.ms > best.ms ? d : best, undefined);
  const average = full.reduce((n, d) => n + d.ms, 0) / full.length;
  const day = peak && new Date(`${peak.date}T12:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `<section class="strip minute-totals" aria-label="Minutes across all sites">
    <div class="stat"><b>${total(sum(today))}</b><span>today<em>all sites</em></span></div>
    <div class="stat"><b>${total(sum(week))}</b><span>7 days<em>incl. today</em></span></div>
    <div class="stat"><b>${full.length ? total(average) : '–'}</b><span>daily avg<em>${full.length} full ${full.length === 1 ? 'day' : 'days'}</em></span></div>
    <div class="stat"><b>${peak ? total(peak.ms) : '–'}</b><span>peak day<em>${day ?? ''}</em></span></div>
  </section>`;
}

export function renderMinutes(data: Minutes, view: MinutesView, wide: boolean, failure = ''): string {
  const week = view.period === 'week';
  const visible = !!(view.visible && data.visible);
  const sites = (visible ? data.visible : data)[view.period];
  const open = sites.find((s) => s.site === view.site) ?? (wide ? sites[0] : undefined);
  const high = sites[0]?.ms || 1;
  const note = failure || (data.staleSince ? `Mixpanel didn't answer. Using data from ${ago(data.staleSince)}.` : '');
  const asOf = new Date(data.fetchedAt).toLocaleString('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  const row = (s: SiteTime) => {
    const selected = s === open;
    const share = s.ms ? ` · top visitor ${Math.round(100 * s.topMs / s.ms)}%` : '';
    const split = s.ms && s.devices ? Object.entries(s.devices)
      .filter(([name, d]) => name !== 'Unknown' || d.ms)
      .map(([name, d]) => `${name} ${d.measured ? total(d.ms) : '–'}`).join(' · ') : '';
    return `<button type="button" class="minute-site${selected ? ' selected' : ''}" data-timed="${esc(s.site)}" aria-expanded="${selected}">
      <span class="minute-grid">
        <span class="minute-name">${esc(s.site)}</span>
        <b>${s.measured ? total(s.ms) : '–'}</b>
        <span>${s.measured ? count(s.fiveVisitors) : '–'}</span>
        ${week ? `<span>${s.measured ? count(s.twoDays) : '–'}</span>` : ''}
        <span class="avg">${perVisitor(s.medianMs)}</span><span class="avg">${perVisitor(s.meanMs)}</span>
      </span>
      <span class="minute-meta"><span class="coverage">${coverage(s)}${share}</span>
      ${split ? `<span class="minute-split">${split}</span>` : ''}</span>
      <i style="width:${100 * s.ms / high}%"></i>
    </button>${selected && !wide ? detail(s, data.dates, wide) : ''}`;
  };
  const period = (key: MinutesView['period'], title: string) =>
    `<button type="button" data-period="${key}" aria-pressed="${view.period === key}" class="${view.period === key ? 'on' : ''}">${title}</button>`;
  const partial = data.dates[0]! <= '2026-12-20';
  return `${topBar('minutes', `<span id="ago">${ago(data.fetchedAt)}</span>`)}
    ${note ? `<p class="note">${esc(note)}</p>` : ''}
    <div class="minute-heading"><h1>Person-minutes</h1>
      <div class="paths">${period('today', 'Today')}${period('week', '7 days')}</div>
    </div>
    ${data.visible ? `<div class="minute-clocks"><div class="paths">
      <button type="button" data-clock="focused" aria-pressed="${!visible}" class="${visible ? '' : 'on'}">Focused time</button>
      <button type="button" data-clock="visible" aria-pressed="${visible}" class="${visible ? 'on' : ''}">Time in view</button>
    </div><span>${esc(asOf)} ET</span></div>` : `<p class="lede">${esc(asOf)} ET</p>`}
    ${headlines(data, visible)}
    <p class="lede">${visible ? 'Includes idle time. Up to 30 minutes per site per visit, counted on the day the visit started.' : 'Focused time pauses after 30s without input.'}</p>
    ${partial && !visible ? '<p class="lede">Partial data. Focused time started Dec 20. Daily average and peak use full days since then.</p>' : ''}
    <div class="minutes${week ? ' weekly' : ''}">
      <section>
        <div class="minute-grid captions"><span>Sites</span><span>Minutes</span><span>5m+</span>${week ? '<span>2+ days</span>' : ''}
          <span class="avg">Median</span><span class="avg">Mean</span></div>
        ${sites.length ? sites.map(row).join('') : '<p class="empty">No page views or focused time yet.</p>'}
        <p class="foot">5m+ counts visitors with five minutes or more on the site.${week ? ' 2+ days counts visitors with at least a minute on each of two or more days.' : ''} A visitor is one browser. A dash means no time reported.</p>
      </section>
      ${wide && open ? detail(open, data.dates, wide) : ''}
    </div>`;
}
