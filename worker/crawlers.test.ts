import { expect, it } from 'vitest';
import { crawlerRows, crawlerTotals } from './crawlers';

it('groups versions and comparisons by crawler, including 403s and excluding assistant reads', () => {
  const group = (userAgent: string, edgeResponseStatus = 200) => ({
    dimensions: { userAgent, edgeResponseStatus },
    count: 2, sum: { edgeResponseBytes: 700 },
  });
  const week = crawlerRows('puttingupnumbers', [
    group('ClaudeBot/1'), group('ClaudeBot/2', 403), group('Claude-User'),
    group('ChatGPT-User'), group('Claude-SearchBot'),
  ], [group('ClaudeBot/1')]);
  expect(week).toMatchObject([
    { agent: 'ClaudeBot', count: 4, earlier: 2, forbidden: 2, bytes: 1400 },
    { agent: 'Claude-SearchBot', count: 2, earlier: 0, forbidden: 0, bytes: 700 },
  ]);
  const blog = crawlerRows('blog', [group('ClaudeBot')], []);
  const data = { at: '', today: blog, '24h': [], week: [...week, ...blog] };
  expect(crawlerTotals(data, 'all').rows[0]).toEqual({ name: 'ClaudeBot', week: 6, today: 2, forbidden: 2, bytes: 2100 });
  expect(crawlerTotals(data, 'blog').rows).toEqual([{ name: 'ClaudeBot', week: 2, today: 2, forbidden: 0, bytes: 700 }]);
});
