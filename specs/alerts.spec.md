# Pulse: an alert when the last hour is busy

Started 2026-11-21. Status: written and built the same day (Drew: "Make a spec for it and then implement the spec"), each decision at its lean. "What the build changed" at the end lists where the code differs from what was written first, and "Not yet checked" lists what only the deployed worker and Drew's phone can show.

Pulse says how many visitors came when Drew opens it. It can't tell him to open it. A link posted somewhere sends its visitors in an hour or two, and Drew finds out the next morning.

This spec adds an alert: a notification on Drew's phone when the visitors in the last hour reach a number he picks. The worker checks on a schedule and sends a Web Push to the installed pulse app. It needs nobody else's app and no Apple developer account.

## The use cases

1. Somebody posts a Hostile Territory link on Reddit in the evening, and 40 visitors come in an hour. Drew's phone says "40 visitors in the last hour", with "hostile territory 34" and "from reddit 31" under it. He taps it, pulse opens on the visitors screen, and he finds the thread while people are still reading it.
2. Drew wants to know the alert works before he needs it. He taps "send a test". The phone shows a notification a few seconds later, or the screen says what the push service answered.
3. The count stays over the number for three hours. Drew gets one notification, and a second if the count doubles.

None of the three has happened with the alert on. The week to 2026-11-20 had 66 visits from reddit to Hostile Territory, and 938 visitors in all, about 6 an hour.

## What it rests on

Checked on 2026-11-21: the first three in WebKit's posts on Web Push, the fourth in wrangler 4.149's code.

- iOS has taken Web Push since 16.4, for a web app on the home screen whose manifest says `standalone`. Pulse's does. WebKit says no Apple Developer Program membership is needed.
- Permission has to be asked for in a tap. A Safari tab can't ask, only the installed app.
- From iOS 18.4 a push can be declarative: a JSON message with a title and the address to open, which iOS shows itself. Before that a service worker has to show it, and WebKit takes the subscription away from one that doesn't.
- `wrangler deploy` creates a KV namespace for a binding that has no id.

A cron trigger also doesn't run where Drew's requests do, so a check can't count on the edge cache the screens share.

## The words

- **The last hour** is the 60 minutes before a check. It isn't the numbers screen's "this hour", which starts on the clock's hour.
- **The count** is the visitors with a page view in the last hour, on every site together. It's real users only, by the export's `where`, like every count in pulse.
- A **check** is one run of the schedule: read the export, count, decide.
- **n** is the number the alert is at.
- A **device** is a browser that subscribed: Drew's phone, and his Mac if he turns the alert on there.

## 1. The check

The worker gets a cron trigger every 5 minutes. A check reads the export for the UTC day, counts the last hour, and decides whether to send. `worker/alerts.ts` holds the counting and the rule as pure functions with tests beside them.

A check with no device subscribed stops before it asks Mixpanel anything.

The check is one export call. In the hour after UTC midnight the last hour reaches into yesterday, and the check asks for both days in the one call. The check doesn't read the screens' cached days, because a copy up to 5 minutes old would make the alert up to 10 minutes late.

That's 12 calls an hour beside the screens' 16 or so, 28 of Mixpanel's 60. When Mixpanel answers 429 the check stops asking for 10 minutes, as the screens do.

**Use case.** All three.

**What happens if we drop it.** Nothing runs unless pulse is open, and there's no alert.

**Object model changes.** The worker's first storage, a KV namespace bound as `ALERTS`, with three keys.

- `devices`: the subscriptions, each with when it was added.
- `settings`: n.
- `state`: when the last check ran and its count, when the last alert went and its count, and whether the count has been under n since.

The page's routes write `devices` and `settings`. Only the check writes `state`.

**Decisions the spec owns.**

1. Every 5 minutes, or 10. My lean is 5. It's 12 calls an hour, which leaves the screens their room, and an alert is at most 5 minutes behind the export.
2. Whether a check writes `state` every run. My lean is yes. The screen can then say "checked 3m ago, 7 visitors", which is how Drew knows the schedule is running. It's 288 writes a day of KV's free 1,000.
3. Whether the check shares today's export with the screens through KV. My lean is no. It would save up to 12 calls an hour, and it's a second cache with its own rules.

**The cheap, fast version.** A check every 10 minutes that writes `state` only when an alert goes.

## 2. When a check sends

A check sends when the count is n or more, and one of these holds.

1. No alert has gone at this n.
2. The count is at least double the last alert's count.
3. The count has been under n since the last alert, and the last alert was an hour ago or more.

An evening at n = 25:

| check | count | sends | why |
|---|---|---|---|
| 8:55 | 12 | no | under n |
| 9:00 | 27 | yes | the first at 25 |
| 9:05 | 31 | no | it already said so |
| 9:40 | 55 | yes | double 27 |
| 10:30 | 24 | no | under n |
| 10:35 | 26 | no | 55 minutes since the last alert |
| 10:45 | 28 | yes | under n since, and an hour on |

A new n starts over, so rule 1 holds at the next check.

**Use case.** Use cases 1 and 3.

**What happens if we drop it.** A count over n sends a notification every 5 minutes.

**Object model changes.** `state` as above. `decide` takes the state, the count, n and the time, and answers whether to send and the next state.

**Decisions the spec owns.**

1. "n or more" or "more than n". My lean is n or more. "Alert me at 25" reads that way.
2. Whether a doubling sends again. My lean is yes. 27 and 55 are different evenings.
3. An hour between alerts that aren't a doubling. My lean is an hour, the window's length. A count that dips under n and comes back inside the hour is mostly the same visitors.
4. Quiet hours. My lean is none. WebKit says a web app's notifications follow iOS's Focus, and Drew's phone already knows when he's asleep.
5. One n for every site together, or one a site. My lean is one. The notification says which sites the visitors are on, and five thresholds are five things to tune.
6. Where n starts. My lean is 25. The week averaged about 6 visitors an hour, and I haven't measured its busiest hour, so the screen shows the last check's count beside the choices.

**The cheap, fast version.** Rule 1, and rule 3 without the hour.

## 3. The notification

```
40 visitors in the last hour
hostile territory 34 · streak king 4 · PUN CFB 2
from reddit 31 · direct 6 · google 3
```

The title is the count. The first line under it is the three sites with the most of those visitors, and the second the three sources. A visitor's site and source are their latest visit's, by the visitors spec's rules. A tap opens pulse on the visitors screen, where Arrivals has the same sources.

The worker sends the declarative JSON, so iOS 18.4 and later shows it without running any of pulse's code. `public/sw.js` is a service worker of about 20 lines that shows the same message on an older iOS and in a desktop browser.

**Use case.** Use case 1.

**What happens if we drop it.** The notification says a number and Drew opens pulse to learn which site.

**Object model changes.** None stored. `messageOf` makes the title, the body and the address from a count.

**Decisions the spec owns.**

1. Whether the tap opens the numbers screen or the visitors screen. My lean is visitors. The first question is where they're coming from.
2. Whether the notification replaces the last one or stacks. My lean is replace, by the push's `Topic` and the notification's `tag`. The newer count is the true one.
3. How long a push waits for a phone that's off. My lean is an hour, the push's `TTL`. A count from two hours ago isn't news.

**The cheap, fast version.** The title alone.

## 4. The push

`worker/push.ts` sends a message to a subscription: it encrypts the message to the device's key (RFC 8291, `aes128gcm`), signs a short token that says who is sending (RFC 8292, VAPID), and POSTs both to the address the device gave. It's WebCrypto and nothing else, about 150 lines.

The worker has one key pair. The private half is the secret `VAPID_JWK`, and `scripts/gen-vapid.mjs` makes it. The page asks the worker for the public half, so nothing about the key is in the page's build.

A device the push service says is gone (404 or 410) is dropped from `devices`. The worker only POSTs to the push hosts of Apple, Google, Mozilla and Microsoft, since a subscription's address comes from the page.

**Use case.** All three.

**What happens if we drop it.** A notification needs ntfy or Pushover, which Drew doesn't want, or a native app and Apple's $99 a year.

**Object model changes.** A secret, `VAPID_JWK`, and two `vars`: `VAPID_SUBJECT`, the contact address the token carries, and `PULSE_PAGE`, the address a notification opens.

**Decisions the spec owns.**

1. Written by hand or a library. My lean is by hand. The protocol is two RFCs with a published test vector, which the tests run, and a library is one more thing that has to keep working in a Worker.
2. Whether the token's contact is an email address. My lean is `https://drewhoover.com`. The RFC allows either, and it keeps Drew's email out of a request to Apple.

**The cheap, fast version.** There isn't one. A push that isn't encrypted and signed is refused.

## 5. The routes

All five take the bearer token, as the screens' routes do.

| route | does |
|---|---|
| `GET /pulse/api/alerts` | answers n, the devices' count, the last check, the last alert, and the public key |
| `POST /pulse/api/alerts/subscribe` | adds a device, or does nothing if it has it |
| `POST /pulse/api/alerts/unsubscribe` | drops a device |
| `POST /pulse/api/alerts/settings` | sets n |
| `POST /pulse/api/alerts/test` | sends one device a test, and answers what the push service said |

Each of the first four answers the same `Alerts` object, so the page redraws from any of them.

**Use case.** Use case 2, and turning the alert on at all.

**What happens if we drop it.** n is a constant in the code and a subscription is pasted in by hand.

**Object model changes.** A new answer, `Alerts`. The worker takes a POST for the first time.

**Decisions the spec owns.**

1. Whether a test goes to one device or all of them. My lean is the one that asked. Drew is holding it.

**The cheap, fast version.** `subscribe` and `test`.

## 6. The alert on the numbers screen

The numbers screen gets an Alert section after its lists. `specs/alerts/on.png` is the section at 390px with the alert on, `off.png` before it's turned on, `install.png` in an iPhone's Safari tab, and `desktop.png` is 1440px. Their numbers are made up: the screenshots are from a dev worker reading a stand-in Mixpanel.

```
Alert                                              on here
A notification when 25 or more visitors came in the
last hour, on every site together.
(10) (25) (50) (100) (250)
(send a test) (turn off here)
Checked 3m ago: 7 visitors in the last hour. Last alert
Tue 9p, at 61. 1 device gets it.
```

- **The choices of n** are buttons, like the site picker's: 10, 25, 50, 100 and 250. n is the worker's, so a choice made on the Mac holds on the phone.
- **"notify me here"** asks permission, subscribes this browser, and tells the worker. "turn off here" drops this browser and leaves the others.
- **The section says why it can't**, when it can't: pulse isn't on the home screen yet, notifications are off for pulse in Settings, the browser can't take a push, or the worker has no key.
- **The app tells the worker its subscription each time it opens**, and the worker writes it only if it's new. iOS can drop a subscription without saying so.

**Use case.** Use case 2, and choosing n.

**What happens if we drop it.** The alert is on or off by a deploy.

**Object model changes.** None in the worker. The page keeps nothing of its own: the browser holds the subscription and the worker holds n.

**Decisions the spec owns.**

1. On the numbers screen, or a fourth screen. My lean is the numbers screen. It's one section, and a screen of its own would be mostly empty.
2. Buttons or a number field. My lean is buttons. Every repaint replaces the screen, which would take a field's typing with it, and five choices cover 10 to 250.

**The cheap, fast version.** One button that turns it on.

## What this spec leaves out

- **A badge on the icon.** The declarative message can carry one. Pulse would then have to clear it when it opens.
- **A threshold a site.** Decision 5 under "When a check sends".
- **A list of past alerts.** The section shows the last one.
- **Mixpanel's own alerts.** They can POST to a webhook, on a paid plan, checked on the clock's hour. The check here is every 5 minutes on the last 60.
- **A native app.** When Drew has one, Apple's push is a second sender beside `worker/push.ts`, and the check, the rule and the routes stay as they are.

## What the build changed

Found on 2026-11-21 while building, each one now in the code and its tests.

- **An alert that reached no device isn't remembered as sent.** The next check tries again, and `state` keeps what the push service answered in `refused`, which the section prints. A key Apple won't take would otherwise look like an alert that went.
- **A subscription made with a key the worker no longer has reads as off.** The app compares the key its subscription was made with to the worker's, and "notify me here" replaces the old one.
- **A secret that isn't a P-256 private key reads as no key.** The section then says the worker has none, where a bad secret would have been a 500 on every route.
- **The section says how many devices get the alert,** and that nothing is checked while none does.
- **The test's notification says the last check's count and n.** It has a `tag` of its own, so it doesn't replace an alert on the screen, and it waits a minute for the device, not an hour.
- **`worker/thresholds.ts` holds the choices of n, where n starts, and the minutes between checks.** The page prints all three. The minutes are a copy of the cron line in `worker/wrangler.jsonc`, so a change is two edits.
- **`worker/alerts.ts` names the two KV calls it makes as `Store`.** The page reads that module's types, and the page's build has no Workers types.
- **`/health` says whether the alert has its namespace and its key.** The screens' routes are still GET only.
- **In dev, `?push=on` (or `off`, `denied`, `install`, `unsupported`) draws that state.** A desktop tab can't be an iPhone's Safari, and the screenshots were made this way.
- **Built against a stand-in Mixpanel,** as the README says to, so the build spent no Mixpanel call. `wrangler dev --test-scheduled` ran the check: it logged "no device" and asked nothing, then counted 9 and 40 visitors against the stand-in with a made-up device and n at 250.
- **`encrypt` gives the RFC's own bytes for the RFC's keys and salt.** `worker/push.test.ts` runs RFC 8291's example, and checks the token's signature against the key pair.

## Not yet checked

Each of these needs the deployed worker or Drew's phone.

- **A push reaching a real device.** The browser the build ran in has notifications denied, so no push service has taken one of these messages. "send a test" is the check, and it prints the push service's answer when it's a refusal.
- **Whether Apple takes `https://drewhoover.com` as the token's contact.** If the test says 403 with `BadJwtToken`, `VAPID_SUBJECT` becomes a `mailto:` address.
- **What iOS does with the declarative message's `tag`,** and whether a second alert replaces the first on the lock screen.
- **The tap.** It should open the installed app on the visitors screen, with the token the app mirrored to its storage.
- **The first deploy creating the namespace from CI.** The `CLOUDFLARE_API_TOKEN` has to be allowed to edit Workers KV.
- **Where n should sit.** 25 is a guess from the week's 6 visitors an hour. A few days of "checked 3m ago: 7 visitors" will say.
