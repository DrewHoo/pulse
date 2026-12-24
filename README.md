# pulse

Four screens of drewhoover.com's visitors. Numbers counts them. Visitors says
what each one did. Landings says where the week's visits landed and how far
they went. Minutes ranks sites by how long people used them. An alert (below)
sends a notification to Drew's phone when the last hour is busy.

The numbers are the visitors with their pageviews beside them:
this hour, today against yesterday at the same hour, the last seven days, how
many came back (today's visitors seen on an earlier day this week, and the
week's visitors seen on two or more of its days), the top
referrers and pages, the apps Streak King links were shared in (the share
worker's link previews, whose clicks arrive with no referrer and read as
direct), the pageviews AI assistants sent (by `utm_source`, which ChatGPT and
Perplexity add in place of a referrer, else by the referring domain), the
pages an assistant read to answer someone (the share workers' `ai fetch`,
counted from the export's days, so the filter cuts them and they cost no
call; a fetch is a server's, so it adds no visitor and no view), and
Reddit: its referred views, and the Streak King links Reddit fetched this
week, each a lead to look up there (Reddit's crawler fetching a link post's
URL, or an `&amp;`-escaped fetch of a link in a post's or comment's text).

Pulse decides who counts independently of Mixpanel's `VisitorType` property.
`worker/bots.ts` skips Drew's devices, test browsers, framed loads and declared
bots. `worker/visitors.ts` joins the UTC days before it checks each visit.
The screens and the alert use the same rules.

Pulse excludes a visit if every pageview matches the same crawler pattern
and the browser recorded no tap or other reader action. For example, the Mac
rule requires direct Chrome 146 at 1440×900 on Putting Up Numbers. A query
keeps the whole visit. `focused time` reports never extend a visit.

An unfamiliar browser that reads one page counts by default. Pulse checks for
groups of at least ten direct visits to one site in one clock hour with the
same OS, browser, version and screen size. Each needs a different browser ID
and a different path. Each can have only one pageview, no reader action and
either no `leave` or fewer than ten seconds in view. These are estimates.

On Numbers, Crawlers shows estimates from Cloudflare for the user
agents in `worker/crawlers.ts`. It counts requests (including errors), response
MB and 403s over the same seven local dates as Read by AI. It sends nothing to
Mixpanel. `crawlers.yml` runs `scripts/crawlers.mjs` twice an hour with the
deploy token (Zone Analytics Read on puttingupnumbers.com and drewhoover.com,
and KV Edit). Breathing Index is hosted outside Cloudflare and has no counts.
The Worker reads only the totals from its ALERTS namespace. Each New York
date has its own key, so the list is unavailable between midnight and the
first successful refresh. The time on the list is when the query ran.

From 1000px wide the numbers screen is three columns: today's numbers over two
of them, the three numbers or the first list beside them, and the lists three
to a row.
A picker under the header switches the whole screen between sites: Putting
Up Numbers (the default, its own domain, with its pageviews by sport), Streak
King, Hostile Territory, Breathing Index (its own domain), the blog, and
everything; the choice rides in the URL as `?p=<key>`. A filter
matches the page URL from its host on, and the Pages list drops the filter's
own path (`PATHS` in `worker/shape.ts`). It is
a static page on GitHub Pages at `https://drewhoover.com/pulse/` that reads a
Cloudflare Worker at `https://drewhoover.com/pulse/api/stats`; the worker holds
the Mixpanel service account.

The worker counts the numbers from Mixpanel's raw export (`worker/numbers.ts`),
the same cached days the visitors screen reads (below), so a filter costs no
call and switching filters is free. Until 2026-11-17 they were fifteen Query
API calls a refresh for each filter, 54 an hour on Putting Up Numbers' screen
alone. The Query API supplies link previews and Reddit's fetches (two calls
each thirty minutes) and Putting Up Numbers' three numbers (below). The latter
requires JQL access for one query over 56 days every six hours. A failed
refresh of either keeps the last good answer and doesn't ask
again for thirty minutes, and the screen draws without it if it has none.

Mixpanel allows 60 calls an hour; when it answers 429 the worker sends nothing
for ten minutes and serves the last good answer meanwhile, which the page notes
with its age.

The page is not linked from the index site and carries `noindex`. The data is
gated by a bearer token the page sends from its `?k=` query. Open the page once
with `?k=<token>` and add it to the home screen from that address: the
installed app keeps the query, and it has its own storage, so a token saved in
Safari would not carry over.

The page deliberately does not load the index site's analytics embed, because
it reads the site's pageviews and must not add to them.

On Putting Up Numbers the numbers screen counts browsers that ran a `query`
this week and those that ran at least five in total with a query on at least
two visits. It uses the same seven Eastern dates as the daily counts and
splits the week's PUN events at 30 minutes of inactivity. Each visit needs
a pageview. A second visit on the same day counts.

## The visitors screen

Who was here since midnight ET, in the last 24 hours, or over the last seven
days, and what each of them did, latest first. The picker beside the count
switches the three, and the choice rides in the URL as `&span=24h` or
`&span=week`.
`specs/visitors.spec.md` has the rules and the reasons, and
`specs/visitors/*.png` are the screen. The header's two words switch screens,
and the choice rides in the URL as `?v=visitors`.

A **visitor** is a browser, the events that share Mixpanel's `$device_id`. A
**visit** is a visitor's events with no gap of 30 minutes or more, a page view
among them. A visitor is listed when a visit of theirs has a page view in the
span, which is how the numbers screen counts a day's visitors, so the two
screens say the same number. A card is
one visitor: the site, time in view, focused time in parentheses when reported,
how far down the page got, the place,
the device and where the visit came from, then its pages and the filters and
events on them. A tap opens the card (`&d=<id>`) to every page as a link to
the live address, every event name with its values, and the visit's events in
order. The card shows the latest visit's times. Earlier visits show their
own times. Visitors uses the same focused intervals as Minutes. When a tab
views the same path in multiple visits, the closest of those visits gets
the interval. A timing report never extends a visit.
Above the cards, Arrivals counts the span's visits by source and
site, beside the same hours yesterday (`yday`), the 24 hours before
(`prev 24h`) or the week before (`prev wk`), and marks a source or a landing
page as new when the two days before, or the week before, had no arrival like
it. Arrivals counts a browser once per source across all PUN sports. The
expanded paths keep the sport, as in `/nba/build`. Read by AI counts the
pages an assistant fetched to answer someone (the share workers' `ai fetch`)
by assistant and site the same way, and a row opens to the pages, each a link.
A fetch is a server's request, so it is nobody's visit and no card is one.

Crawled by Crawlers compares two lists with the same span earlier. Under
Named crawlers, Cloudflare estimates requests by user agent and site,
including errors and assets. Under Anonymous crawlers, Pulse counts the
Mixpanel visits it excluded by browser pattern and site. Those visits stay
visible even if Cloudflare has no data. Expand a row for up to ten paths
and, for anonymous crawlers, the reason for exclusion. Each path counts
once per visit. The sport paths in `worker/sports.ts` identify separate
sites on drewhoover.com. Blog has its own filter on Numbers.
The list shows 150 cards and a button for
150 more. From 1000px wide the screen is
columns, and the opened visitor reads in a pane beside the list.

The worker shapes all of it (`worker/visitors.ts`, with the names of sites,
pages and sources in `worker/names.ts`) from event names and property names.
Nothing names a site, so a new site, event or property needs no change here.

The events come from Mixpanel's raw export, not the Query API. Mixpanel
lists the export's 60 calls an hour apart from the Query API's, but on
2026-11-17 the two refused as if they were one count, so budget them
together. The export asks for events with a `$device_id` or an `assistant`.
It answers whole UTC days, and a call over four days took 35
seconds where one day takes 3, so the worker asks a day a call: today's is
cached five minutes and a finished day's a day. Both screens read the same
days, so they're 12 calls an hour together, about 8 more a day for the
finished days, and 4 an hour for the link previews: about 16 an hour with
both screens open, of 60. The export also refuses a fourth call in one
second, so the worker asks two days at a time.

The numbers screen's Reddit section reads the week of days for "links people
arrived by": each address a visit from Reddit landed on, with its visitors and
when it first arrived. Reddit's referrer never names a thread, so a landing
address is the nearest thing to a link someone posted, one row a link
whichever posts and comments carry it.

## The landings screen

Where the last seven days' visits landed, and how far they went from there.
`specs/landings.spec.md` has the rules and the reasons, and
`specs/landings/*.png` are the screen. The header's third word opens it, and the
choice rides in the URL as `?v=landings`.

The screen is three lists with the same columns: a row a site, a row a source
and site, and a row a landing page. Each row has its visits, the share that
were a **quick exit** (under 10 seconds, on one page, with no tap), the share
that **stayed** (a second page, or 60 seconds in view, or 3 taps), the median
time in view, and from 1000px wide pages a visit. Quick and stayed are shares
of the visits a `leave` reported on, so the blog, which sends none, has dashes.
The thresholds are `worker/thresholds.ts`.

A number in the top quarter of its column has a warm ground and one in the
bottom quarter a cool one, stronger in the top and bottom tenth (`src/heat.ts`),
so a page with a lot of visits and few that stayed shows without comparing
numbers. A column is one list's rows with 5 or more measured visits, and a tint
says more or less, not good or bad.

A site's row narrows the screen to it (`&site=`), and Landings sorts by visits,
quick exits or stayed (`&sort=`). Pages alike but for one segment read as one
row with a `*` (`/teams/*/quarterbacks`) when there are 4 or more, and a page
with one segment is never starred. A landing row opens to its pages when it's
starred, where its visits came from, the page they saw next, and the events
they sent with how many of those visits stayed.

`worker/landings.ts` counts all of it from the week of days the numbers screen
reads, at `/pulse/api/landings`, so the screen costs no Mixpanel call. The same
counts put three figures under each day of the numbers screen: minutes in view,
the median visit and pages a visit, of the visits that started that day and
landed under the picker's site. A visit counts 30 minutes at most toward the
minutes.

## The alert

A notification on the installed pulse app when the visitors in the last hour
reach a number Drew picks. `specs/alerts.spec.md` has the rules and the reasons,
and `specs/alerts/*.png` are its section of the numbers screen.

A cron trigger runs a **check** every 5 minutes: one export call for the UTC
day, the visitors with a page view in the 60 minutes before it on every site
together, and a rule (`worker/alerts.ts`, `decide`). The check sends when the
count is n or more and no alert has gone at this n, or the count is double the
last alert's, or the count has been under n since and the last alert was an
hour ago or more. With no device subscribed a check asks Mixpanel nothing. With
one it's 12 calls an hour beside the screens' 16 or so.

The notification is a Web Push, which iOS takes from a web app on the home
screen since 16.4, with no Apple developer account. `worker/push.ts` encrypts
and signs it with WebCrypto, and `public/sw.js` shows it where the browser
doesn't show it itself. The title is the count, the lines under it the sites
and sources with the most of those visitors, and a tap opens the visitors
screen.

The Alert section at the foot of the numbers screen turns it on for the
browser it's open in, picks n (10, 25, 50, 100 or 250, for every device), and
sends a test. It also says when the last check ran and what it counted, which
is how to tell the schedule is running. The worker keeps the devices, n and the
last check in a KV namespace bound as `ALERTS`.

## The minutes screen

`?v=minutes` opens today. `&minutes=week` includes the previous six Eastern
dates. Tap a site to see the pages its visitors spent time on. Each PUN sport
gets its own row. On drewhoover.com the sports sites have separate rows and
the rest share one, with full paths. Today's total and the seven days including
today follow the selected clock. Daily average and peak cover the preceding
seven complete Eastern dates, excluding dates before focused time had a full
day of reporting. A visitor is a browser. The 5m+ column counts browsers with
five minutes across the site's pages. The 2+ days column counts browsers with
a minute on each of at least two dates.

`&clock=visible` selects Time in view. This includes visits from before
Dec 20 where the site sent `leave`. The worker counts increases per load,
caps each site's time at 30 minutes per visit and uses the visit's start
date. A visible tab can be idle. Only Focused time has a page breakdown.

`worker/minutes.ts` matches `focused time` to a page view by browser, load,
site and path. It counts overlapping intervals once and splits at midnight.
`/pulse/api/minutes` reads Landings' cached days plus one earlier day. Both periods
and all the page details come back together.

Keep `site/src/focusedTime.ts` in PUN and `src/scripts/focusedTime.ts` in
DrewHoo.github.io identical. Run `pnpm run gen:embed` in the latter after a
change. Moving the mouse or selecting text renews the 30 seconds locally.
The clock sends the load, path, start and duration. Older `leave` reports
still supply minutes in view elsewhere. See `specs/person-minutes.spec.md`
for the comparison and the limits of each measure.

## The three numbers

Settled 2026-11-04, for `specs/strategy.spec.md` in Putting Up Numbers. A
changed definition resets the before, so a change here is a new number with a
new name. `worker/measures.ts` computes them, real users only.

A **session** is one visitor's events on puttingupnumbers.com with no gap of 30
minutes or more. Its day is the New York day of its landing.

A **landing** is a session's first pageview. A builder address (`/<sport>/build/`)
followed by a pageview at another path within 2 seconds is the site resolving
the address to a named page, so the landing is the named page.

An **act** is a `query`, a `find`, a `split`, an `open`, or a pageview at a path
other than the landing's. A window pick, a reload and an opened row's own
address aren't acts. JQL's time is in whole seconds, and a tie goes to the
`query`, `find` or `split`.

- **Hunting** is the landings whose first act was a `query`, `find` or `split`,
  over all landings. A landing with no act counts in the landings. Lower is
  better. The foot of the list says how many landings acted at all.
- **Instant** is the median `ms` of the `answer` events. The site sends `answer`
  after a `query`: the time from the pick to the frame after its page commits.
  A `query` that leaves the same page up, one a later `query` replaced, one a
  link overtook, and one in a hidden tab send none. `answer` starts with the
  site's deploy of 2026-11-04, so Instant has no before.
- **Depth** is the named pages a session, the mean over all sessions. A named
  page is a path outside the builder, counted once a session however the reader
  got there, the landing included.

Each number reads three windows: the last 7 days and the last 28, today among
them, and the 28 days before those. The team pages rows are the sessions that
landed on `/<sport>/teams/<team>/` itself, not its position pages or splits.
Instant has no such row.

## Setup

1. Mixpanel → Organization settings → Service Accounts → create one with
   access to the "personal website" project. Its username and secret become
   the `MIXPANEL_SERVICE_ACCOUNT` secret as `<username>:<secret>`.
2. Secrets, set once per worker and never committed:

   ```bash
   openssl rand -base64 32 | tr '+/' '-_' | tr -d '=' | pnpm exec wrangler secret put PULSE_TOKEN -c worker/wrangler.jsonc
   pnpm exec wrangler secret put MIXPANEL_SERVICE_ACCOUNT -c worker/wrangler.jsonc
   ```

3. `pnpm run deploy:worker` from a wrangler-logged-in machine, or add the
   `CLOUDFLARE_API_TOKEN` repo secret and let `deploy.yml` do it on push.
4. Project id, timezone, the pageview event and the two Mixpanel hosts (the
   Query API's and the export's) are `vars` in `worker/wrangler.jsonc`.
5. The alert needs a push key pair, set once. A second pair orphans every
   subscription.

   ```bash
   node scripts/gen-vapid.mjs | pnpm exec wrangler secret put VAPID_JWK -c worker/wrangler.jsonc
   ```

   Its `ALERTS` namespace has no id in `worker/wrangler.jsonc`, so the first
   deploy creates it, and a deploy from CI needs a token that can edit Workers
   KV. Then open the installed app on the phone, and tap "notify me here" and
   "send a test" at the foot of the numbers screen. `/pulse/api/health` says
   `alerts: true` once the namespace and the secret are both there.

## Dev

Two ways to run the page locally, both at `http://localhost:5173/pulse/`, and
neither needs `?k=`: Vite's proxy sends the worker's token itself
(`vite.config.ts`).

- `pnpm run dev:live` serves the page against the deployed worker at
  drewhoover.com, with the token from `.env`'s `PULSE_URL`. It reads the live
  worker's cache, so it spends no Mixpanel calls of its own, and it's the way
  to try a page change on real data before pushing it. A change to the worker
  isn't in it until `pnpm run deploy:worker`.
- `pnpm run dev` serves the page against a worker running beside it
  (`pnpm run dev:worker`), with secrets and the token from `worker/.dev.vars`
  (gitignored, beside the wrangler config). A dev worker on the real project
  spends the live app's hourly limit, and an afternoon of it emptied the hour
  on 2026-11-17; point `MIXPANEL_API` and `MIXPANEL_EXPORT` at a mock there, or
  replay a saved export.

A dev worker runs no cron by itself. `pnpm exec wrangler dev -c worker/wrangler.jsonc --port 8787 --test-scheduled`
runs a check at `http://localhost:8787/__scheduled`, with a `VAPID_JWK` line in
`worker/.dev.vars`. The page draws a state of the Alert section a desktop tab
can't be in with `?push=on`, `off`, `denied`, `install` or `unsupported`, in dev
only.

`pnpm test` covers the shaping of Mixpanel's answers, the alert's rule and the
push's encryption, and `pnpm run typecheck` covers the page, the Vite config and
the worker.
