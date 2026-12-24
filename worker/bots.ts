import { groupBy, uniq } from 'es-toolkit';

// The export and the 56-day PUN query both use these patterns. A match on
// a pageview is provisional until we've seen the rest of the visit.
export const DREW_DEVICES = [
  '$device:ae22fd94-5828-45fb-98e5-23b169eb81de', '$device:4513f587-5d83-432a-b833-6f10cf4de1c9',
  '$device:b29ebd6b-5a2d-4cb6-b159-9f95d1b8c1f6', '$device:8d931490-3f86-48af-92c3-f3f4f0c75ccf',
  '$device:c6939433-8d2f-407d-9416-a32a7b3f8ea6', '$device:e25cd636-ae66-4d9e-95a4-9ec046ee3959',
];
const DREW_CITY = 'North Haven';
const BOT_ID = /bot|crawler/i;
const BOT_AGENT = /bot|crawl|spider|slurp|headless|externalagent|externalhit|lighthouse|python|curl\/|wget|phantom|puppeteer|playwright|selenium|claude-agent\//i;

type Properties = Record<string, unknown>;

// These events belong in neither the visitor count nor the anonymous crawls.
export function ignored(p: Properties): boolean {
  const id = String(p.distinct_id ?? '');
  return DREW_DEVICES.includes(id) || p.$city === DREW_CITY || p.framed === true ||
    BOT_ID.test(id) || BOT_AGENT.test(String(p.user_agent ?? ''));
}

interface Pattern {
  name: string;
  reason: string;
  os?: string;
  browser?: string;
  screens?: string[];
  versions?: number[];
  countries?: string[];
  direct?: boolean;
  sites?: string[];
  domain?: string;
  agent?: string;
}

const windows = { os: 'Windows', browser: 'Chrome', direct: true };
const pun = 'puttingupnumbers.com/';
const streak = 'drewhoover.com/cfb-streak-king/';

export const patterns: Pattern[] = [
  // Of November's 2,396 direct Macs at this size on PUN, 2,394 used
  // Chrome 146. The screen alone cost 11 readers with taps on Dec 1–22.
  { name: 'Mac Chrome 146', reason: 'Direct at 1440×900. This combination crawled PUN in November.',
    os: 'Mac OS X', browser: 'Chrome', direct: true, sites: [pun], versions: [146], screens: ['1440x900'] },
  { name: 'Windows 1920×1080', reason: 'Windows at 1920×1080 from Singapore or China.',
    os: 'Windows', countries: ['SG', 'CN'], screens: ['1920x1080'] },
  { name: 'Windows Chrome 146', reason: 'Direct at 1920×1080. On Dec 1–22, 55 of 57 matching browsers landed on college football team pages.',
    ...windows, sites: [pun], versions: [146], screens: ['1920x1080'] },
  { name: 'Chrome 1280×1200', reason: 'Direct Windows Chrome at 1280×1200, the same size across thousands of single-page visits.',
    ...windows, sites: [pun, streak, 'drewhoover.com/hostile-territory/'], screens: ['1280x1200'] },
  { name: 'Windows Chrome', reason: 'Direct with Chrome 133–142, 146, 150 or 156 at 1920×1080, 1536×864, 1707×960, 1707×1067, 2048×1152 or 2560×1440.',
    ...windows, sites: [streak], versions: [133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 146, 150, 156],
    screens: ['1920x1080', '1536x864', '1707x960', '1707x1067', '2048x1152', '2560x1440'] },
  { name: 'MicroMessenger', reason: 'Android Chrome 99 reporting a 1600×1200 screen and MicroMessenger 7.0.1.',
    os: 'Android', browser: 'Chrome', direct: true, versions: [99], screens: ['1600x1200'], agent: 'MicroMessenger/7.0.1' },
  { name: 'Windows 2560×1600', reason: 'This Windows screen size appeared on visits that followed the Streak King sitemap in order.',
    os: 'Windows', screens: ['2560x1600'] },
  { name: 'Linux', reason: 'Linux at 1920×1080 or 1280×1280, two sizes used for automated page loads.',
    os: 'Linux', screens: ['1920x1080', '1280x1280'] },
  { name: 'Facebook preview', reason: 'Mozilla from m.facebook.com, consistent with a link check.',
    browser: 'Mozilla', domain: 'm.facebook.com' },
  { name: '800×600', reason: 'The browser reported the default 800×600 screen used by headless browsers.', screens: ['800x600'] },
  { name: 'Square screen', reason: 'The browser reported 1366×1366 or 2000×2000.', screens: ['1366x1366', '2000x2000'] },
];

// Keep only the pattern in the day cache. No raw user agent goes to the page.
export function crawlerPattern(p: Properties): string | undefined {
  const screen = `${p.$screen_width}x${p.$screen_height}`;
  const url = String(p.$current_url ?? '').replace(/^https?:\/\//, '');
  return patterns.find(r =>
    (!r.os || r.os === p.$os) && (!r.browser || r.browser === p.$browser) &&
    (!r.screens || r.screens.includes(screen)) &&
    (!r.versions || r.versions.includes(Number(p.$browser_version))) &&
    (!r.countries || r.countries.includes(String(p.mp_country_code))) &&
    (!r.direct || (!p.$referring_domain && !p.utm_source)) &&
    (!r.sites || r.sites.some(site => url.startsWith(site))) &&
    (!r.domain || r.domain === p.$referring_domain) &&
    (!r.agent || String(p.user_agent ?? '').includes(r.agent))
  )?.name;
}

// These events fire without a reader doing anything. Treat an unfamiliar
// event as evidence for the reader until we've checked how the site sends it.
export const PASSIVE = ['readnext shown', 'definition', 'Post viewed', 'Chart viewed', 'Board viewed', 'front'];

// In the Dec 1–22 replay the largest unfamiliar group had four browsers.
// Use clock hours so opening a longer span doesn't change the decision.
export const MIN_CRAWL = 10;
export interface DirectVisit {
  at: number;
  device: string;
  path: string;
  site: string;
  os: string;
  browser: string;
  browserVersion: number;
  screenWidth: number;
  screenHeight: number;
}

export function groupedCrawls<T extends DirectVisit>(visits: T[]): T[] {
  const groups = groupBy(visits, v => JSON.stringify([Math.floor(v.at / 3_600_000), v.site,
    v.os, v.browser, v.browserVersion, v.screenWidth, v.screenHeight]));
  return Object.values(groups).filter(group => group.length >= MIN_CRAWL &&
    uniq(group.map(v => v.device)).length === group.length &&
    uniq(group.map(v => v.path)).length === group.length).flat();
}

// JQL runs in Mixpanel's JS runtime. Send the same lists as the worker uses.
export const BOT_JQL = String.raw`
var patterns = ${JSON.stringify(patterns)}, passive = ${JSON.stringify(PASSIVE)};
function ignored(e) {
  var p = e.properties, id = String(e.distinct_id || '');
  return ${JSON.stringify(DREW_DEVICES)}.indexOf(id) >= 0 || p.$city === ${JSON.stringify(DREW_CITY)} ||
    p.framed === true || ${BOT_ID}.test(id) || ${BOT_AGENT}.test(String(p.user_agent || ''));
}
function crawlerPattern(p) {
  var screen = p.$screen_width + 'x' + p.$screen_height;
  var url = String(p.$current_url || '').replace(/^https?:\/\//, '');
  for (var i = 0; i < patterns.length; i++) {
    var r = patterns[i];
    if ((!r.os || r.os === p.$os) && (!r.browser || r.browser === p.$browser) &&
        (!r.screens || r.screens.indexOf(screen) >= 0) &&
        (!r.versions || r.versions.indexOf(Number(p.$browser_version)) >= 0) &&
        (!r.countries || r.countries.indexOf(p.mp_country_code) >= 0) &&
        (!r.direct || (!p.$referring_domain && !p.utm_source)) &&
        (!r.sites || r.sites.some(function (site) { return url.indexOf(site) === 0; })) &&
        (!r.domain || r.domain === p.$referring_domain) &&
        (!r.agent || String(p.user_agent || '').indexOf(r.agent) >= 0)) return r.name;
  }
}
`;
