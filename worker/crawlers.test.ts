import { expect, it } from 'vitest';
import { crawlerRows } from './crawlers';

it('groups versions across local midnight, including 403s and excluding assistant reads', () => {
  const group = (userAgent: string, hour: number, edgeResponseStatus = 200) => ({
    dimensions: { userAgent, datetimeHour: `2026-12-23T0${hour}:00:00Z`, edgeResponseStatus },
    count: 2, sum: { edgeResponseBytes: 700 },
  });
  expect(crawlerRows([
    group('ClaudeBot/1', 4), group('ClaudeBot/2', 5, 403), group('Claude-User', 6),
    group('ChatGPT-User', 6), group('Claude-SearchBot', 7),
  ], Date.parse('2026-12-23T05:00:00Z'))).toEqual([
    { name: 'ClaudeBot', week: 4, today: 2, forbidden: 2, bytes: 1400 },
    { name: 'Claude-SearchBot', week: 2, today: 2, forbidden: 0, bytes: 700 },
  ]);
});
