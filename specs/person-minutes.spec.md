# Pulse: which sites get the most person-minutes?

Started 2026-12-20. The shared embed, index and blog started reporting focused time that afternoon Eastern. The first week includes views from before collection started. Breathing Index still has page views only.

One browser accounted for 212 of Putting Up Numbers' 521 minutes in view this week. It was there all seven days. It ran queries on 10 of its 16 measured visits. I'd like to know both that somebody uses the site that much and how many other people use it that way.

Add **minutes** beside numbers, visitors and landings. Rank sites by the time visitors spent on them today or over the last seven days. Beside each total, show how many visitors spent at least five minutes there and how much of the total came from one browser. For the week, show how many used the site on at least two days. Open a site to see where those minutes went.

I'd add one timing event before shipping the screen. We can estimate time in view by site today. We can't tell which page got most of PUN's minutes. A tab left in view over lunch can also contribute half an hour.

## What the week says already

I read the same eight UTC dates of Mixpanel's raw export as Numbers, once each, with `realWhere` and millisecond timestamps. The week here is midnight Monday Dec 14 through 12:51 pm Sunday Dec 20, 2026, Eastern. Today is Sunday so far. These are **minutes in view** with the corrections below. Everything after Today is for the seven days.

| Site | Today | 7 days | Visitors with time / all, 7 days | 5m+ | 1m+ on 2+ days | Median | Mean | Biggest visitor's share |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Putting Up Numbers | 15m | 521m | 155/207 | 19 | 4 | 28s | 3m 22s | 41% |
| Streak King | 6m | 209m | 105/117 | 9 | 1 | 39s | 1m 59s | 14% |
| All-time records | 35m | 174m | 46/58 | 10 | 3 | 56s | 3m 47s | 30% |

Three things I'd want to see at a glance:

1. All-time records led today. Two browsers reported time there. One accounted for 30 of the 35 minutes.
2. Streak King got more time this week than All-time records. All-time records had more visitors at both thresholds.
3. On PUN, 19 browsers accounted for 422 minutes, 81% of the total. Four spent a minute on at least two days. Three of those four ran queries on more than one measured visit. That's a reason to look at what they were doing. A quick answer can be a good one too.

### Why somebody leaves three times

`trackLeave` in `DrewHoo.github.io/src/scripts/analytics-common.js` and `watchLeave` in `puttingupnumbers/site/src/analytics.ts` start a clock while the document is visible. Switching apps, switching tabs or closing the page can all hide it. Hiding stops the clock and sends `leave`. `pagehide` covers a missed `visibilitychange`. The second callback for the same hide does nothing. Coming back restarts the clock.

`seconds` is the running total for a `load`. One load this week sent 18, 21 and 24. That's 18 seconds, 3 more and 3 more. A reload gets its own `load`. You can't tell which happened from adjacent lines on a visitor's card. The card leaves `load` out.

- 531 loads sent 853 `leave` events. 129 loads sent more than one. None of the totals went backwards. In 20 pairs of consecutive reports on a load the rounded seconds were the same.
- `timeInView` in `worker/visitors.ts` already takes the last report per load within a visit. Five loads reported in two or more visits with page views. One went from 1,015s at the end of one visit to 1,033s at the end of the next. Only 18s were new.
- 48 reports fell outside visits with page views. One claimed 1,789,977 seconds. That browser had no page view anywhere in the export. Pulse already excludes it.

For the table I ordered reports by event time across the whole export. For each browser, site and load I credited only the increase over the largest earlier total, starting at zero. I kept Pulse's 30-minute visit gap and assigned each visit to its start date. I required a page view on the same site in that visit and capped each site's contribution at 30 minutes per visit.

Numbers already has minutes in view under each day for the site picked. It and Landings give the whole visit to its landing. Nine visits had views on multiple sites. Both screens also restart the calculation at each visit. That's why the table can differ from them. The 30-minute cap limits the damage from a window left open. It also cuts time from visits like one on PUN with 189 taps.

### How much of that time can we put on a page?

All 853 reports had a `load`. None of the 2,358 page views did. A board can change paths several times in one load. `leave` gives us the landing, the path when the tab hid and a view count. It doesn't say when the tab came back or which of two open tabs changed paths.

I tried attributing a site's time only when all its page views in the visit, including the passing ones, and every reported landing and end path agreed. On PUN that covered 127 of 187 measured visits but only **111 of 521 minutes**. On Streak King it covered 69 of 209 minutes. On All-time records it covered all 174. Giving the rest to the last page would make a page somebody glanced at on the way out look like the reason they stayed.

The blog and the index use `DrewHoo.github.io/src/scripts/analytics.js`, which starts page views alone. `Post read` reports elapsed time when the end of an article has been seen and at least 15 seconds have passed. It can include time away and misses everything after it fires. `breathing-index/src/ui/analytics.ts` also sends no `leave`. Missing time is unknown. The visitors screen's `~` estimate from the first event to the last can't fill it in.

## What a minute means

[Google Analytics](https://support.google.com/analytics/answer/11109416?hl=en) measures time with the page in focus. [Parse.ly](https://docs.parse.ly/engaged-time/) also looks for recent interaction on a text page. Its default is five seconds. [Amplitude](https://amplitude.com/docs/analytics/charts/stickiness/stickiness-interpret) counts the distinct days somebody does something in a week. I'd borrow the first two for time and the third for repeated use.

One person-minute is 60 seconds of measured use by one visitor. Two visitors using a site for 30 seconds each also make one person-minute. A visitor is still a browser, Mixpanel's `$device_id`. One person using a phone and a laptop can count twice. Keep `realWhere`. A script can still behave like a reader.

1. Count only while the page is visible and the window has focus. Give the first foreground view of a document 30 seconds to read. A real tap, keypress, wheel or touch gesture, pointer movement or text selection while it's in focus renews the 30 seconds from that instant. Drew often reads by highlighting text or moving the mouse (Dec 20). Keep those signals local. Count the union of those periods. A filter changing the URL, an in-page redirect or a timer earns no extra time.
2. Stop immediately on hide or blur. Coming back can use any time left before the deadline. After that it takes input to restart. Never fill a gap between events. A ten-minute unattended tab gets at most 30 seconds. Someone reading a long table without moving can lose time too. Thirty seconds is a guess at how long a reader might study a board between gestures.
3. Keep counting while somebody keeps using the site, including past 30 minutes. The old cap would cut off the very visits we're looking for. Keep the existing screens' definitions and label this one “focused time · pauses after 30s without input.”
4. Count each instant once per browser. For overlapping reports from the same browser give the overlap to the page whose interval started later. Break exact ties consistently by site, path and load. Two browsers can both earn the same minute. We can't match browsers across domains with different IDs.
5. Split the result at New York midnights. Today starts at the last midnight. **7 days** starts at midnight six dates ago and includes today so far. Use `localMidnight` in `worker/time.ts` for the boundaries. A minute straddling midnight belongs partly to each day.

## The fourth screen

Drew, Dec 20: keep the visits before Dec 20 available. Time in view uses the older reports across the whole selected period. The device comparison and the two thresholds use that clock too. Count increases in `leave.seconds` for each browser and load in order, including increases we discard because the visit had no matching site view. Credit the site on the report up to 30 minutes per site per visit. Count the visit on its start date. Keep the page list exclusive to Focused time. Both clocks use the same export and switching makes no request.

Drew, Dec 20: Most visitors are on mobile. Are the people who spend five minutes on a site mostly on desktop? That affects which layout we design for. Show mobile and desktop minutes beside the site. Open it to compare each device's share of visitors, measured visitors, time, 5m+ visitors, their time and visitors on 2+ days. Compare the first two rows before drawing conclusions from the rest. Coverage can differ by device.

Use the device and OS Mixpanel already sends on page views. Count recognized phones and tablets as mobile. An iPad that always identifies as a Mac can count as desktop. Keep unrecognized devices separate. Each browser belongs to one group across the export. An explicit mobile signal wins over a desktop OS. A dash means we got no time for that group.

One possible phone layout, with made-up times:

```
numbers    visitors    landings    minutes
today    [7 days]                 as of 12:51p ET

Sites                 minutes    5m+    2+ days
▾ PUN NHL               320m      13          4
  142 of 207 measured · top visitor 36%
  13 visitors spent 5m+ here. Together: 240m.
  Per visitor    median 26s · mean 2m 15s
  Mon   Tue   Wed   Thu   Fri   Sat   Sun so far
  40m   32m   58m   51m   64m   61m   14m
  Pages                 time    from 5m+ visitors
  /build                 68m    61m · 5 visitors
  /teams/bruins          29m    12m · 2 visitors
  /                      21m     8m · 1 visitor
  show all pages
▸ streak king           154m       6          1
  97 of 117 measured · top visitor 18%
▸ all-time records      126m       8          3
  41 of 58 measured · top visitor 24%
```

- **Today opens first.** Switching to 7 days reorders the sites by the week's total. Only the week shows `2+ days` and the seven daily figures. The selected period applies to every figure and page. Sort by unrounded time, then name. Put sites with page views and no timing reports last with dashes. Show a real zero as zero. Keep positive times under a minute in seconds.
- **Each PUN sport ranks separately.** Drew wants to spot hockey picking up or a new CFB power user (Dec 20). Count time and apply both thresholds separately for each sport. Keep the PUN home separate. The historical example above combines sports. Use the same site and page names as Visitors, including new projects outside the Numbers picker.
- **5m+** counts browsers with at least 300 seconds on this site in the selected period, across visits and pages. The minutes beside the count when opened include their first five. On PUN the old clock gave us 44 visitors at one minute, 19 at five and 9 at ten. I'd start at five because those 19 accounted for four fifths of the time. Keep everybody's time in the ranking.
- **2+ days** counts browsers with at least 60 seconds on this site on each of at least two Eastern dates. Show the full rule under the column or in the key. It's independent of 5m+. A reader spending two minutes each morning for two days qualifies. One visit over midnight can qualify too. This measures days of use. A later visit with another query is stronger evidence that somebody came back for the tool.
- **Measured** is the number of distinct browsers with a valid report on the site in the period. The denominator includes every browser with a site page view in the period plus any measured browser still using an earlier page. Count each once. A report can cover only part of a visitor's time. Show the biggest visitor's share of the site's total whenever the total is positive.
- **Median and mean** each use one total per measured browser on this site in this period. Sort the totals for the middle one, averaging the middle two for an even count. The mean is site time divided by measured browsers. The median tells us what's typical. The mean moves when one person spends hours here. Show both with the sample size in the opened site. Compute the week from browser totals across all seven dates. Adding daily visitor counts would count the people who came back multiple times.
- **Pages** rank by time actually on that path. Strip query, fragment and trailing slash except `/`. Link to the page. Show the first three and let a tap reveal the rest. The second column of time and the count beside it use the site's 5m+ visitors who spent positive time on that page. Somebody who spent two minutes each on three pages contributes to all three. The page times add to the site time before rounding. Visitor counts needn't add up.
- **On desktop** show both per-visitor figures in the list and the open site's detail alongside it from 1000px. On a phone open it underneath. Keep the site open through refresh. The header needs room for the fourth word and the refresh control on all screens. Keep the period independent of Visitors' `24 hrs` and the site independent of Landings' filter.

I'd look first at a page that several of the site's 5m+ visitors spent time on. Then I'd check Visitors for what they did there. On PUN, did they keep trying to get the same answer, or did one answer lead to another question? Time alone can't tell us which happened.

## What the sites need to send

Pulse needs the path and the start and end of each stretch of measured time. It needs to be able to match that stretch to a real page view and to recover most of a long read if the last message is lost.

One way to do it:

1. Make `load` once per document before the first page view. Put it on each page view and use the same value on `leave` and the new timing event. Pass it per event. A persistent Mixpanel property would let another tab overwrite it. Keep the existing running `leave` totals intact.
2. Send a timing event with `load`, the site, the path that earned the time, UTC start in milliseconds and elapsed milliseconds. Use a monotonic clock for elapsed time. Close the interval on a path change, blur, hide, `pagehide` or the idle deadline, whichever comes first. Keep the old path until its interval is closed. A query-only change keeps the clock running. Handle history navigation and restoration from the back/forward cache. A late timer can only report through the deadline.
3. During continuous use send the time so far every 60 seconds and start the next interval there. Split a late report at that same boundary. Send only new time. Stop the timer while idle. Use the existing beacon transport on hide. A second callback for a closed interval adds nothing. Losing the last message loses that interval. It doesn't erase earlier reports. None of this needs the key somebody pressed, the contents of a field, pointer positions or a new persistent ID.
4. Start with PUN's `site/src/analytics.ts` and the shared `DrewHoo.github.io` scripts. Regenerate the embed (`pnpm run gen:embed`) for Streak King, All-time records, Hostile Territory and the other projects. Wire the same clock into the index and blog. Preserve the sites' opt-outs and automation checks. Leave Breathing Index unmeasured pending a separate check against its privacy promises. Pulse itself stays untracked.

The event format is illustrative. The test is whether we can tell which page got which seconds, including the last page, with a bounded loss when a tab disappears. A per-second network request would be far too expensive.

## How Pulse reads it

1. Teach the worker about timing reports **before** any site starts sending them. Keep them in the shared day data. Exclude them from the event stream that builds visits, cards, arrivals, Landings, Numbers and the alert. Otherwise periodic reports can join two visits across a 30-minute gap or make a one-page visit look busy. The three numbers' JQL already selects specific event names.
2. Require a matching page view by browser, site, load and normalized path in the days already read. Use the path the report names even if Mixpanel's current URL has changed. Discard malformed, negative, implausibly long or unmatched intervals. For the example sender, no interval can exceed 60 seconds. Remove duplicates and resolve overlaps before splitting by date. Clip to the requested dates and the answer time. A tab whose only page view predates the available export loses its time. Count unmatched reports during rollout to see what this costs.
3. One authenticated GET like `/pulse/api/landings` calls `eventsByDay(ctx, env, exportDays(at, WEEK_HOURS))` once. Build both periods, the daily times and the page breakdowns from that one snapshot. Return aggregates, the period boundaries, `fetchedAt` and `staleSince`. Keep the browser IDs in the worker. Reuse `x-pulse-cache`, the last good copy and the existing 429 backoff. A missing day with no copy fails the refresh. It can't read as a zero.
4. Reuse the UTC day keys and `realWhere`. With Numbers or Landings warm at the same edge, this takes zero more Mixpanel calls. Cold, it's one per UTC date, usually eight, at most two at once. Today's UTC date expires after five minutes and finished days after a day. Eviction, another edge or simultaneous cold requests can fetch a day again. There's no previous-week comparison to fetch. The extra events increase export size and Mixpanel ingestion.
5. Keep one versioned last answer for this screen in `src/main.ts`. Poll only the displayed screen, every five minutes. Changing periods, opening sites and showing pages are local. Preserve the as-of date on a saved answer across midnight. Show the age of stale data. Keep Pulse's existing authentication and `noindex`. There's no public page or share card.

## How we'll know it works

- **Clock.** With a fake clock, focus A at 0s, scroll at 20s, go to B at 35s, hide at 45s and fire `pagehide` too. A gets 35s and B gets 10s. Come back at 90s, tap at 100s and leave it alone until 200s. B gets 30 more. Test a background load, query changes, a blocked tracker, a lost final send and a long active read.
- **Counting.** Replay `[0,40)` on A twice and `[30,50)` on B for the same browser. The site gets 50s, A gets 30s and B gets 20s. A different browser on B for 10s makes one person-minute. Reverse arrival order and get the same answer. Check midnight, both clock changes, an orphan report, an old `leave` alongside a new report and two sites on the same origin.
- **Visitors.** Give three browsers 6m, 1m and 30s. Split the first one's time across two dates, 2m on A and 4m on B. A fourth has only a page view. Expect 7m 30s, 3 of 4 measured, median 1m, mean 2m 30s, one at 5m+, one on two days and 80% from one visitor. Both pages show time from the 5m+ visitor. Test the exact thresholds and one millisecond below each.
- **Cost and regressions.** In `worker/index.test.ts` warm the days through Landings, then ask for minutes. Expect no additional export or Query API call. Expire today and expect one. Replay the same traffic with and without timing events and compare the old screens and alert. Verify period and detail changes make no request. Check refresh, stale and empty states at 390px and 1440px.
- **Before release.** Run the two clocks side by side on the same loads. Compare coverage, total minutes, the 5m+ count, one visitor's share, unmatched reports and event volume by site. Inspect a long single-page read and a visit with many queries. Check that focus and idle explain the time we lose. Revisit the 30s and 5m choices with that evidence. Record the first reliable date per site. Mark incomplete weeks and days before collection began. Never backfill focused time from `leave`.

The cheaper first cut is the calculation behind the table, labeled “minutes in view,” with a separate line for time we can't assign to a page. It would answer which site led today with no tracking changes. It would leave 410 of PUN's 521 minutes off the individual pages this week.
