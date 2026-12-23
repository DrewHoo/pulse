// Only the aggregate counts go to Pulse. The deploy token stays in Actions.
import { fetchCrawlers } from '../worker/crawlers.ts';
import { localMidnight, localNow } from '../worker/time.ts';

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error('Missing Cloudflare token');
const at = new Date();
const tz = 'America/New_York';
const data = await fetchCrawlers(token, at, localMidnight(tz, at, 6), localMidnight(tz, at));
const account = 'fd9fcbf01baddb4ca6e01675d74445db';
const namespace = '0cb98ad5080946df93b8c76c8298938a'; // pulse-api's ALERTS binding
const key = `crawlers-${localNow(tz, at).date}`;
const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${namespace}/values/${key}?expiration_ttl=86400`, {
  method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
  body: JSON.stringify(data),
});
if (!response.ok || !(await response.json()).success) throw new Error(`KV write failed: ${response.status}`);
console.log(`Updated ${key} for ${data.rows.length} crawlers`);
