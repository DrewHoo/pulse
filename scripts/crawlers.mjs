// Only the aggregate counts go to Pulse. The deploy token stays in Actions.
import { agents, crawlerRows } from '../worker/crawlers.ts';
import { sports } from '../worker/sports.ts';
import { localMidnight, localNow } from '../worker/time.ts';

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error('Missing Cloudflare token');
const at = new Date();
const tz = 'America/New_York';
const day = 86_400_000;
const windows = {
  today: [localMidnight(tz, at), day],
  '24h': [at.getTime() - day, day],
  week: [localMidnight(tz, at, 6), 7 * day],
};
const data = { at: at.toISOString(), today: [], '24h': [], week: [] };
const prefixes = [...sports, 'blog'];
const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';

async function query(zone, fields) {
  const query = `{viewer {zones(filter:{zoneTag:"${zone}"}) {${fields.join('\n')}}}}`;
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }), signal: AbortSignal.timeout(30000),
  });
  const result = await response.json();
  const groups = result.data?.viewer?.zones?.[0];
  if (!response.ok || result.errors?.length || !groups) throw new Error(`Cloudflare analytics failed: ${response.status} ${result.errors?.[0]?.extensions?.code ?? ''}`);
  return groups;
}

async function collect(site) {
  const pun = site === 'puttingupnumbers';
  const zone = pun ? '28621fd76535402fe542e5e8a1e1c547' : 'c13c973f7a8ed2dc1014f1df3ba8eaa1';
  const host = pun ? 'puttingupnumbers.com' : 'drewhoover.com';
  const path = pun ? '' : site === host
    ? `AND:[${prefixes.map(p => `{clientRequestPath_notlike:"/${p}/%",clientRequestPath_neq:"/${p}"}`).join(',')}]`
    : `AND:[{OR:[{clientRequestPath:"/${site}"},{clientRequestPath_like:"/${site}/%"}]}]`;
  const filter = (from, to, names) => `requestSource:"eyeball",clientRequestHTTPHost:"${host}",
    datetime_geq:"${iso(from)}",datetime_lt:"${iso(to)}",${path}
    OR:[${names.map(a => `{userAgent_like:"%${a}%"}`).join(',')}]`;
  const fields = [];
  for (const [span, [from, back]] of Object.entries(windows)) {
    for (const shift of [0, back]) {
      fields.push(`${shift ? 'prev' : 'now'}${span}:httpRequestsAdaptiveGroups(limit:5000,
        filter:{${filter(from - shift, at.getTime() - shift, agents)}}) {
        count dimensions { userAgent edgeResponseStatus } sum { edgeResponseBytes }
      }`);
    }
  }
  const totals = await query(zone, fields);
  if (Object.values(totals).some(rows => rows.length >= 5000)) throw new Error(`Incomplete totals for ${site}`);
  // Ask separately for the most requested paths. A long tail of one-off
  // URLs can exceed Cloudflare's group limit and mustn't truncate the counts.
  const paths = [];
  for (const [span, [from]] of Object.entries(windows)) {
    const rows = crawlerRows(site, totals[`now${span}`], totals[`prev${span}`]);
    data[span].push(...rows);
    for (const row of rows) paths.push({ row, from });
  }
  for (let i = 0; i < paths.length; i += 8) {
    const batch = paths.slice(i, i + 8);
    const result = await query(zone, batch.map(({ row, from }, n) => `p${n}:httpRequestsAdaptiveGroups(
      limit:10,orderBy:[count_DESC],filter:{${filter(from, at, [row.agent])}}) {count dimensions { clientRequestPath }}`));
    batch.forEach(({ row }, n) => {
      row.paths = result[`p${n}`].map(({ dimensions, count }) => ({ path: dimensions.clientRequestPath, count }));
    });
  }
}

const sites = ['puttingupnumbers', 'drewhoover.com', ...prefixes];
for (let i = 0; i < sites.length; i += 2) await Promise.all(sites.slice(i, i + 2).map(collect));
for (const span of Object.keys(windows)) data[span].sort((a, b) => b.count - a.count || a.agent.localeCompare(b.agent) || a.site.localeCompare(b.site));
const account = 'fd9fcbf01baddb4ca6e01675d74445db';
const namespace = '0cb98ad5080946df93b8c76c8298938a'; // pulse-api's ALERTS binding
const key = `crawls-${localNow(tz, at).date}`;
const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${namespace}/values/${key}?expiration_ttl=86400`, {
  method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
  body: JSON.stringify(data),
});
if (!response.ok || !(await response.json()).success) throw new Error(`KV write failed: ${response.status}`);
console.log(`Updated ${key} for ${data.week.length} crawler and site pairs`);
