import { describe, expect, it } from 'vitest';
import {
  aiFetcherName, aiName, outsideName, pageName, previewsOf, redditLink, siteName, type Series,
} from './shape';
import { BOT_JQL, crawlerPattern, DREW_DEVICES, ignored } from './bots';
import { addDays, localMidnight, localNow } from './time';

const series = (values: Record<string, Record<string, number>>): Series => ({ data: { series: [], values } });

const previews = previewsOf({
  shares: series({
    imessage: { '2026-10-09': 3, '2026-10-11': 2 },
    discord: { '2026-10-10': 4 },
    google: { '2026-10-11': 30 }, // a search crawler, not a share
    'other-bot': { '2026-10-11': 12 },
    slack: { '2026-10-08': 0 },
  }),
  reddit: series({
    // a link post: pasted into the form, submitted four minutes later, then its text fetched
    'https://drewhoover.com/cfb-streak-king/?t=texas&c=home%2Cunranked&scope=active': { '2026-10-10 21:00:00': 2, '2026-10-11 09:00:00': 1 },
    'https://drewhoover.com/cfb-streak-king/?t=texas&amp;c=home%2Cunranked&amp;scope=active': { '2026-10-10 22:00:00': 1 },
    // a markdown link in a comment, its closing paren caught
    'https://drewhoover.com/cfb-streak-king/?dir=L&amp;c=ranked)': { '2026-10-11 08:00:00': 1, '2026-10-10 08:00:00': 0 },
    'undefined': { '2026-10-11 08:00:00': 4 },
  }),
}, '2026-10-11');

describe('the link previews', () => {
  it('lists link previews by chat or social app, without the crawlers', () => {
    expect(previews.shares).toEqual([
      { name: 'iMessage', today: 2, week: 5 },
      { name: 'Discord', today: 0, week: 4 },
    ]);
  });

  it('lists the links Reddit fetched, a fetch within two hours of the last one the same lead', () => {
    expect(previews.redditLinks).toEqual([
      { at: '2026-10-11 09', url: 'https://drewhoover.com/cfb-streak-king/?t=texas&c=home%2Cunranked&scope=active', crawler: 1, text: 0 },
      { at: '2026-10-11 08', url: 'https://drewhoover.com/cfb-streak-king/?dir=L&c=ranked', crawler: 0, text: 1 },
      { at: '2026-10-10 21', url: 'https://drewhoover.com/cfb-streak-king/?t=texas&c=home%2Cunranked&scope=active', crawler: 2, text: 1 },
    ]);
  });
});

describe('pageName', () => {
  it('drops the filter\'s path from a page, and only a whole segment of it', () => {
    expect(pageName('/cfb-streak-king/', 'cfb-streak-king')).toBe('/');
    expect(pageName('/cfb-streak-king/games/week/7/', 'cfb-streak-king')).toBe('/games/week/7/');
    expect(pageName('/hostile-territory/', 'hostile-territory')).toBe('/');
    expect(pageName('/blog/bfme2-apple-silicon/', 'blog')).toBe('/bfme2-apple-silicon/');
    expect(pageName('/blogroll/', 'blog')).toBe('/blogroll/');
    expect(pageName('/intro', 'breathing-index')).toBe('/intro');
    expect(pageName('/cfb-streak-king/', 'all')).toBe('/cfb-streak-king/');
    expect(pageName('undefined', 'blog')).toBe('(no path)');
  });
});

describe('aiName', () => {
  it('names an assistant by its tag or its domain', () => {
    expect(aiName('chatgpt.com')).toBe('ChatGPT');
    expect(aiName('chat.openai.com')).toBe('ChatGPT');
    expect(aiName('perplexity')).toBe('Perplexity');
    expect(aiName('www.perplexity.ai')).toBe('Perplexity');
    expect(aiName('claude.ai')).toBe('Claude');
    expect(aiName('gemini.google.com')).toBe('Gemini');
    expect(aiName('copilot.microsoft.com')).toBe('Copilot');
    expect(aiName('google.com')).toBe('');
    expect(aiName('undefined')).toBe('');
  });

  it('names a fetching assistant as the list of visits names it, and keeps a name it doesn\'t know', () => {
    expect(['chatgpt', 'claude', 'perplexity', 'mistral', 'gemini', 'meta', 'duckduckgo', 'newbot'].map(aiFetcherName))
      .toEqual(['ChatGPT', 'Claude', 'Perplexity', 'Le Chat', 'Gemini', 'Meta AI', 'Duck.ai', 'newbot']);
  });
});

describe('redditLink', () => {
  it('unescapes &amp; and trims what a sentence leaves on the end', () => {
    expect(redditLink('https://x.test/?a=1&amp;b=2)')).toBe('https://x.test/?a=1&b=2');
    expect(redditLink('https://x.test/?c=home%2Cleadhalf%3A1),')).toBe('https://x.test/?c=home%2Cleadhalf%3A1');
  });
});

describe('outsideName', () => {
  it('drops scheme, www and trailing slash, keeps the path', () => {
    expect(outsideName('https://www.reddit.com/')).toBe('reddit.com');
    expect(outsideName('https://old.reddit.com/r/rolltide/comments/1x1km4m/thread/')).toBe('old.reddit.com/r/rolltide/comments/1x1km4m/thread');
    expect(outsideName('android-app://com.reddit.frontpage/')).toBe('com.reddit.frontpage');
    expect(outsideName('not a url')).toBe('not a url');
  });
});

describe('time', () => {
  it('reads the clock in the project timezone', () => {
    expect(localNow('America/New_York', new Date('2026-10-11T03:30:00Z'))).toEqual({
      date: '2026-10-10', hour: 23, minute: 30, tz: 'America/New_York',
    });
    expect(localNow('America/New_York', new Date('2026-10-11T04:05:00Z')).hour).toBe(0);
  });
  it('finds the last midnight in the project timezone, on the days the clocks change too', () => {
    const midnight = (at: string) => new Date(localMidnight('America/New_York', new Date(at))).toISOString();
    expect(midnight('2026-11-17T14:40:00Z')).toBe('2026-11-17T05:00:00.000Z'); // EST
    expect(midnight('2026-11-17T03:00:00Z')).toBe('2026-11-16T05:00:00.000Z'); // 10 pm the day before
    expect(midnight('2026-10-11T15:00:00Z')).toBe('2026-10-11T04:00:00.000Z'); // EDT
    expect(midnight('2026-03-08T15:00:00Z')).toBe('2026-03-08T05:00:00.000Z'); // clocks went forward at 2 am
    expect(midnight('2026-11-01T15:00:00Z')).toBe('2026-11-01T04:00:00.000Z'); // clocks went back at 2 am
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-10-11', -6)).toBe('2026-10-05');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});

describe('who counts', () => {
  const jql = new Function(`${BOT_JQL}; return { ignored, crawlerPattern };`)();
  const real = (e: { distinct_id: string; properties: Record<string, unknown> }) => {
    const p = { ...e.properties, distinct_id: e.distinct_id };
    expect(jql.ignored(e)).toBe(ignored(p));
    expect(jql.crawlerPattern(p)).toBe(crawlerPattern(p));
    return !ignored(p) && !crawlerPattern(p);
  };
  const reader = { $os: 'iOS', $screen_width: 390, $screen_height: 844, $city: 'Chicago', user_agent: 'Mozilla/5.0 (iPhone)' };
  const ev = (properties: Record<string, unknown>, distinct_id = '$device:reader') => ({ distinct_id, properties });

  it('keeps a reader', () => {
    expect(real(ev(reader))).toBe(true);
    expect(real(ev({ ...reader, $os: 'Mac OS X', $screen_width: 1512, $screen_height: 982 }))).toBe(true);
  });

  it("drops Drew's devices and the agent test browsers", () => {
    expect(real(ev(reader, DREW_DEVICES[0]!))).toBe(false);
    expect(real(ev({ ...reader, $city: 'North Haven' }))).toBe(false);
  });

  it('drops declared bots and narrows the Mac rule to direct Chrome 146 on PUN', () => {
    expect(real(ev(reader, 'crawl:bingbot'))).toBe(false);
    expect(real(ev({ ...reader, user_agent: 'Mozilla/5.0 HeadlessChrome/146' }))).toBe(false);
    expect(real(ev({ ...reader, user_agent: 'Mozilla/5.0 Claude-Agent/1.0' }))).toBe(false);
    expect(real(ev({ ...reader, user_agent: 'Mozilla/5.0 Claude/1.0' }))).toBe(true);
    expect(real(ev({ ...reader, framed: true }))).toBe(false);
    expect(real(ev({ ...reader, $screen_width: 800, $screen_height: 600 }))).toBe(false);
    expect(real(ev({ ...reader, $os: 'Linux', $screen_width: 1920, $screen_height: 1080, $city: undefined }))).toBe(false);
    const mac = { ...reader, $os: 'Mac OS X', $screen_width: 1440, $screen_height: 900, $browser: 'Chrome',
      $browser_version: 146, $current_url: 'https://puttingupnumbers.com/nba/' };
    expect(real(ev(mac))).toBe(false);
    expect(real(ev({ ...mac, $browser_version: 159 }))).toBe(true);
    expect(real(ev({ ...mac, $browser: 'Safari' }))).toBe(true);
    expect(real(ev({ ...mac, $referring_domain: 'www.google.com' }))).toBe(true);
    expect(real(ev({ ...mac, $current_url: 'https://drewhoover.com/blog/' }))).toBe(true);
  });

  it('drops the scrapers that passed until 2026-12-05, and keeps the readers beside them', () => {
    const win = { ...reader, $os: 'Windows', $browser: 'Chrome' };
    expect(real(ev({ ...win, $screen_width: 2560, $screen_height: 1600, $city: 'Tlaxcala City', mp_country_code: 'MX' }))).toBe(false);
    expect(real(ev({ ...win, $screen_width: 1920, $screen_height: 1080, $city: undefined, mp_country_code: 'SG' }))).toBe(false);
    expect(real(ev({ ...win, $screen_width: 1920, $screen_height: 1080, $city: 'Nanchang', mp_country_code: 'CN' }))).toBe(false);
    expect(real(ev({ ...reader, $os: 'Linux', $screen_width: 1920, $screen_height: 1080, $city: 'Memphis' }))).toBe(false);
    expect(real(ev({ ...reader, $os: 'Linux', $screen_width: 1280, $screen_height: 1280, $city: 'The Dalles' }))).toBe(false);
    expect(real(ev({ ...reader, $os: 'Mac OS X', $screen_width: 1366, $screen_height: 1366 }))).toBe(false);
    expect(real(ev({ ...reader, $browser: 'Mozilla', $referring_domain: 'm.facebook.com' }))).toBe(false);
    // the same screens with a reader's country or system stay in
    expect(real(ev({ ...win, $screen_width: 1920, $screen_height: 1080, mp_country_code: 'US' }))).toBe(true);
    expect(real(ev({ ...reader, $os: 'Mac OS X', $screen_width: 2560, $screen_height: 1600 }))).toBe(true);
    expect(real(ev({ ...reader, $referring_domain: 'm.facebook.com' }))).toBe(true);
  });

  it('drops the direct Windows Chrome crawls only on their respective sites', () => {
    const pun = { $os: 'Windows', $browser: 'Chrome', $screen_width: 1280, $screen_height: 1200, $current_url: 'https://puttingupnumbers.com/nba/' };
    const sk = { ...pun, $screen_width: 1920, $screen_height: 1080, $browser_version: 146, $current_url: 'https://drewhoover.com/cfb-streak-king/build/' };
    for (const page of [pun, sk]) {
      expect(real(ev(page))).toBe(false);
      expect(real(ev({ ...page, $referring_domain: 'www.google.com' }))).toBe(true);
      expect(real(ev({ ...page, $current_url: 'https://drewhoover.com/blog/' }))).toBe(true);
      expect(real(ev({ ...page, $browser: 'Firefox' }))).toBe(true);
    }
    expect(real(ev({ ...sk, $browser_version: 159 }))).toBe(true);
  });

  it('checks the browser, version, site and source on December’s new screens', () => {
    const win = { $os: 'Windows', $browser: 'Chrome', $browser_version: 146, $current_url: 'https://drewhoover.com/cfb-streak-king/game/' };
    for (const [w, h] of [[1536, 864], [1707, 960], [1707, 1067], [2048, 1152], [2560, 1440]]) {
      const page = { ...win, $screen_width: w, $screen_height: h };
      expect(real(ev(page))).toBe(false);
      expect(real(ev({ ...page, $browser_version: 159 }))).toBe(true);
      expect(real(ev({ ...page, utm_source: 'reddit' }))).toBe(true);
    }
    const pun = { ...win, $current_url: 'https://puttingupnumbers.com/cfb/', $screen_width: 1920, $screen_height: 1080 };
    expect(real(ev(pun))).toBe(false);
    expect(real(ev({ ...pun, $browser_version: 156 }))).toBe(true);
    expect(real(ev({ ...win, $screen_width: 1280, $screen_height: 1200, $current_url: 'https://drewhoover.com/hostile-territory/' }))).toBe(false);
    const android = { $os: 'Android', $browser: 'Chrome', $browser_version: 99, $screen_width: 1600, $screen_height: 1200 };
    expect(real(ev(android))).toBe(true);
    expect(real(ev({ ...android, user_agent: 'Chrome/99 MicroMessenger/7.0.1' }))).toBe(false);
  });
});

describe('Putting Up Numbers', () => {
  it('names each filter by its site', () => {
    expect(siteName('puttingupnumbers')).toBe('puttingupnumbers.com');
    expect(siteName('breathing-index')).toBe('breathingindex.com');
    expect(siteName('cfb-streak-king')).toBe('drewhoover.com');
    expect(siteName('all')).toBe('drewhoover.com');
  });
});
