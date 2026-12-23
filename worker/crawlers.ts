import { localMidnight } from './time';
import type { ShareRow } from './shape';

// Keep user-triggered fetchers in Read by AI. These names match the user
// agents Cloudflare exposes on plans without verified bot detection IDs.
const agents = [
  'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot',
  'meta-externalagent', 'Bytespider', 'CCBot', 'Amazonbot', 'Googlebot', 'bingbot',
];

interface Group {
  count: number;
  dimensions: { userAgent: string; datetimeHour: string; edgeResponseStatus: number };
  sum: { edgeResponseBytes: number };
}

export interface Crawlers {
  at: string;
  rows: (ShareRow & { bytes: number; forbidden: number })[];
}

export function crawlerRows(groups: Group[], midnight: number): Crawlers['rows'] {
  const rows = new Map<string, Crawlers['rows'][number]>();
  for (const { count, dimensions, sum } of groups) {
    const name = agents.find(agent => dimensions.userAgent.includes(agent));
    if (!name) continue;
    const row = rows.get(name) ?? { name, today: 0, week: 0, bytes: 0, forbidden: 0 };
    row.week += count;
    if (Date.parse(dimensions.datetimeHour) >= midnight) row.today += count;
    if (dimensions.edgeResponseStatus === 403) row.forbidden += count;
    row.bytes += sum.edgeResponseBytes;
    rows.set(name, row);
  }
  return [...rows.values()].sort((a, b) => b.week - a.week || a.name.localeCompare(b.name));
}

export async function fetchCrawlers(token: string, tz: string, at: Date): Promise<Crawlers> {
  const query = `{
    viewer { zones(filter: {zoneTag: "28621fd76535402fe542e5e8a1e1c547"}) {
      httpRequestsAdaptiveGroups(limit: 5000, filter: {
        requestSource: "eyeball", clientRequestHTTPHost: "puttingupnumbers.com",
        datetime_geq: "${new Date(localMidnight(tz, at, 6)).toISOString().slice(0, 19)}Z",
        datetime_lt: "${at.toISOString().slice(0, 19)}Z",
        OR: [${agents.map(agent => `{userAgent_like: "%${agent}%"}`).join(',')}]
      }) {
        count dimensions { userAgent datetimeHour edgeResponseStatus }
        sum { edgeResponseBytes }
      }
    } }
  }`;
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Cloudflare analytics: ${response.status}`);
  const result = await response.json() as {
    data?: { viewer: { zones: { httpRequestsAdaptiveGroups: Group[] }[] } };
    errors?: unknown[];
  };
  const groups = result.data?.viewer.zones[0]?.httpRequestsAdaptiveGroups;
  if (result.errors?.length || !groups || groups.length >= 5000) throw new Error('Incomplete Cloudflare analytics');
  return { at: at.toISOString(), rows: crawlerRows(groups, localMidnight(tz, at)) };
}
