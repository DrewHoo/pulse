import type { PathKey, ShareRow } from './shape';
import type { Span } from './spans';

// Keep user-triggered fetchers in Read by AI. Cloudflare groups requests by
// user agent on plans without verified bot detection IDs.
export const agents = [
  'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot',
  'meta-externalagent', 'Bytespider', 'CCBot', 'Amazonbot', 'Googlebot', 'bingbot',
];

export interface Crawl {
  agent: string;
  site: string;
  count: number;
  earlier: number;
  bytes: number;
  forbidden: number;
  paths: { path: string; count: number }[];
}

export type CrawlCounts = { at: string } & Record<Span, Crawl[]>;
export interface Crawlers {
  at: string;
  rows: (ShareRow & { bytes: number; forbidden: number })[];
}

interface Group {
  count: number;
  dimensions: { userAgent: string; edgeResponseStatus: number };
  sum: { edgeResponseBytes: number };
}

export function crawlerRows(site: string, current: Group[], earlier: Group[]): Crawl[] {
  const rows = new Map<string, Crawl>();
  for (const { count, dimensions, sum } of current) {
    const agent = agents.find(a => dimensions.userAgent.includes(a));
    if (!agent) continue;
    const row = rows.get(agent) ?? { agent, site, count: 0, earlier: 0, bytes: 0, forbidden: 0, paths: [] };
    row.count += count;
    if (dimensions.edgeResponseStatus === 403) row.forbidden += count;
    row.bytes += sum.edgeResponseBytes;
    rows.set(agent, row);
  }
  for (const { count, dimensions } of earlier) {
    const row = rows.get(agents.find(a => dimensions.userAgent.includes(a)) ?? '');
    if (row) row.earlier += count;
  }
  return [...rows.values()];
}

export function crawlerTotals(data: CrawlCounts, key: PathKey): Crawlers {
  const rows = new Map<string, Crawlers['rows'][number]>();
  for (const span of ['today', 'week'] as const) {
    for (const r of data[span]) {
      if (key !== 'all' && key !== r.site) continue;
      const row = rows.get(r.agent) ?? { name: r.agent, today: 0, week: 0, bytes: 0, forbidden: 0 };
      row[span] += r.count;
      if (span === 'week') {
        row.bytes += r.bytes;
        row.forbidden += r.forbidden;
      }
      rows.set(r.agent, row);
    }
  }
  return { at: data.at, rows: [...rows.values()].sort((a, b) => b.week - a.week || a.name.localeCompare(b.name)) };
}
