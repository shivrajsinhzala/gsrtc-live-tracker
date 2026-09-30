# ST Tracker — Bug & Improvement Log

Audit date: 2026-09-29 (v3.2.28, working tree with uncommitted changes).
Status legend: OPEN / FIXED (in working tree, NOT yet committed or deployed) / DECISION (needs owner call) / RETRACTED.
All FIXED items are covered by `scripts/test-audit-fixes.mjs` unless noted. `npm run check`: 334/334 tests, QA 20/20.

## Bugs

| # | Sev | Src | Status | Where | Summary |
|---|-----|-----|--------|-------|---------|
| 1 | High | S | FIXED | `kernelsu-module/proxy.sh:57` | `trigger_sync()` is defined inside `run_job()`, which is backgrounded with `&`. `poll_worker` never sees it, so the `needsToken` refresh trigger fails with "command not found". Move it to top level. |
| 2 | High | S | FIXED | `web/js/ui.js:672-679` | New autocomplete `focus` handler calls `trigger()`, which clears `input.dataset.val`. Re-focusing a picked station wipes its ID, so Routes/Home searches fail or fall back to fuzzy matching. The `setTimeout(trigger, 50)` hydrate hook has the same risk. |
| 3 | High | S | FIXED (rotate the password: see below) | `server/proxy.mjs:2140-2230`, `kernelsu-module/config.sh:8` | Internal/admin endpoints (`/api/token`, `/api/internal/*`) check `x-admin-password` with no lockout, only the 600 rpm/IP limit. Password is a 10-digit number committed to git. Failures return 400 not 401. |
| 4 | Med | S | FIXED | `kernelsu-module/sync.sh` (lock block) | A live lock holder is `kill -9`'d after 90s, which a slow mint + retry can legitimately reach. PID reuse is a small risk. |
| 5 | Med | S | FIXED (snapshot); DECISION (100% shown for `recovering`, pinned by committed tests) | `server/uptime.mjs` | `calcUptimePct` returns 100% for `recovering` regardless of failures; `snapshot()` turns the dot green on a single good probe per method. Overstates health to riders. Test only asserts `recovering`/`ok` and mutates shared state. |

## Improvements (not bugs)

- Move secrets out of git; split bridge secret from dashboard password; extract a shared `requireAdmin(req)` helper.
- Backoff/jitter in the phone poll loop; alert owner when the phone has not polled for >45s.
- Split `track.js`, `proxy.mjs`, `db.mjs` by feature.
- Verify `track.js` listeners are cleaned up on repeated navigation (28 `addEventListener`, 0 `removeEventListener`).
- Unit tests for `matchLocalPlates` / `scorePlateMatch`; score bands overlap (substring 500 can outrank a better structured match).
- Seed `STARTER_BUSES` from `/api/plates` instead of a hardcoded fleet snapshot.
- Surface "using phone bridge / upstream unreachable" state in-app.
- Playwright smoke test for pick -> refocus -> search.

## Live-data findings (production DB, read-only, 2026-09-29 ~21:30 IST)

Method: `node:sqlite` in `readOnly` mode over SSH against `/home/ubuntu/st-tracker/.data/st-tracker.db` (1.8 GB, 28 tables). Aggregates only; no personal values were read out.

| # | Sev | Status | Finding |
|---|-----|--------|---------|
| L1 | High | FIXED (breaker + alert; see below) | **Upstream 401 storm, 07:00–14:30 IST today.** ~22,400 of ~26,400 upstream calls were 401, ~3,500/h. **Root cause (owner-confirmed): Google blocked the device's Play Integrity fingerprint**, so every token the phone minted was rejected; re-running the module's fingerprint refresh fixed it. Not a tracker or bridge fault, but nothing said so: the phone kept pushing fresh tokens every 3 min so the dead-man's switch (rule 3) stayed quiet, and rule 1 said only "API is down". Fixes: `server/auth-breaker.mjs` stops the hammering (401 traffic drops from ~3,500/h to ~120/h during an outage) and tracks a streak of distinct rejected tokens; new watcher rule 4 pushes "Operator is rejecting fresh tokens — fingerprint likely blocked" with the fix; `/api/health` exposes `tokenRejection`. Not done: having the phone start the fingerprint refresh by itself when the server flags it (would loop Integrity Box; needs a rate limit). |
| L2 | High | FIXED | **Gazetteer pseudo-stations are searchable and rank first.** `/api/stations/vadodara` returns id 15004 (`source=gazetteer`) first; real Vadodara is `Baroda` 502 / `Vadodara Central`. 15004 alone caused 554 "no buses" misses in 14 days; 1,324 misses (9.4%) come from gazetteer ids; only 5 gazetteer ids appear in successful searches. Rank operator stations first / map gazetteer hits to the nearest operator station. |
| L3 | High | FIXED (dedupe + trip-id check + migration) | **Arrivals attributed under multiple `sched_min` keys.** `GET /api/trip` records arrivals with `sched_min = clockToMinutes(start)`, and `start` is the *boarding-station* time from whichever timetable row the rider tapped, so the same trip lands under different keys and the unique index does not dedupe. 1,249 groups (up to 8x) / 2,594 rows are exact duplicates; 5,560 rows (17%) are >6 h from `sched_min`. Key on `tripId` or the trip's origin departure. `plate`/`route` are also client-supplied and unvalidated, so anyone can attach a trip's arrivals to any plate/route (data poisoning). |
| L4 | Med | FIXED (stop storing + purge migration); `GET /api/ticket?mobile=` still puts the number in a URL | **Privacy page contradicts stored data.** `privacy.html` says no phone number is held anywhere; `pnr_lookups.mobile` holds a number for 1,274 rows (plus `ip` on all 10,894, and passengers), kept 60 days. Stop storing `mobile`, or disclose it. Also `admin.mjs` header comment ("no identifier to join on") is stale: `device` + `ip` columns exist on `user_locations`, `pnr_lookups`, `missed_searches`, `timetable_searches`. |
| L5 | Med | PARTLY: junk/no-coord stations now rank last; geocoder still off (needs Google key, see licensing note in geocode.mjs) | **10,012 of 13,395 operator stations have no coordinates** (nearby/map cannot use them). `/api/health` shows `geocode.googleEnabled:false`, 0 runs; all were "tried" (`geocode_tried_at` set) on 2026-08-28/29 and never retried. Many are junk depot codes (`Bhavnagar_Mun_Corpo`, `Jetpur_R`, `G.I.D.M.`) that should be hidden from autocomplete. |
| L6 | Med | FIXED | **Client error reporter logs `AbortError`.** 9 "signal is aborted without reason" reports today on v3.2.28 (`#track`), all status `new`. Aborted fetches are expected; filter `name === 'AbortError'` in the global handler. |
| L7 | Med | REVISED+FIXED: dashless `plate` is by design; the real bug was sparse depot writes overwriting route/status/date with '' | **`active_plate_trips`: 2,017 rows with `date=''`, empty `route_name`/`status`**, and `plate` stored without dashes (`GJ18ZT2614`) unlike every other table; start_time comes in two formats. Lookups compensate with `LIKE`/`REPLACE`. Normalise on write. |
| L8 | Low | FIXED (join + purge migration) | 58 `station_aliases` point at station ids that do not exist (482, 491: e.g. "Bhavnagar Diamond Circle"). |
| L9 | Low | RETRACTED: odd-length PNRs are logged only when the operator returns them, so they are real. The 504 / repeated polling remains | `pnr_lookups`: 267 rows (2.4%) with PNR length != 10 are being logged; one PNR polled 50 times; PNR endpoint 504s at ~24 s. |
| L10 | Low | RETRACTED: negative headcount is the slider's free-seats scale | `reports` uses negative `headcount` sentinels (-1, -10) for "empty"/"seats" (116 rows). Any average must exclude them. |
| L11 | Low | OPEN (harmless) | `bus_positions`: 40 duplicate `(plate, at)` rows (no unique index); one row with plate `7566` (un-normalised). |
| L12 | Low | OPEN (ops on the VM: log rotation, `.env.bak` now git-ignored, package-lock drift) | Ops: `st-tracker-out.log` is 676 MB with no rotation; untracked `.env.bak` and locally modified `package-lock.json` on the VM (deploy drift); `vanshavali-backup` pm2 process is stopped; DB is 1.8 GB on a 954 MB box (integrity_check and unindexed `GROUP BY day` on `timetable_searches` took 73 s). |
| L13 | Info | — | `api_logs` `client_api`: ~150-250k req/day for ~1,000 devices/day (~160/device/day), avg 0.7-1.1 s, ~4-6k >8 s per day. Phone proxy: 346 timeouts of 40,612 jobs (0.85%). |

Checked and OK: 410-expired push subs are removed; `live_dispatches` clean; `user_saved_buses` plates well-formed; timetable search dates all present-day; `bus_positions` coordinates in Gujarat/interstate range, speeds sane, no zero coords; 60-day retention job is wired and running (locations intentionally kept).

Retracted after checking: "events/sessions never pruned" (data starts 2026-08-24, inside the 60-day window); "first_search 100% set" (29% are empty string); "owner_subs duplicates" (two distinct endpoints).

## Before deploying

1. **Rotate `ADMIN_PASSWORD`.** The old value is in git history. Generate a long random one, set it in the VM `.env`, in `kernelsu-module/secrets.sh` (git-ignored; copy from `secrets.sh.example`) and on the phone at `/data/adb/modules/st-token-bridge/secrets.sh`. Until the phone has `secrets.sh` the module cannot authenticate.
2. **Boot migrations run once on the VM** (guarded by keys in `state`): dedupe `arrivals`, blank `pnr_lookups.mobile`, delete orphan `station_aliases`. Take a copy of `.data/st-tracker.db` first.
3. `AUTH_BREAKER_MS` (default 30000) tunes the 401 circuit breaker.
4. Version bump + `web/bundle.js` commit via `npm run release` per CLAUDE.md.

## Growth findings (Search Console, 2026-08-31..09-27, pulled via the GSC MCP after sign-in)

Properties visible: `sc-domain:gsrtc.shivrajsinh.in` (landing), `sc-domain:shivrajsinh.in` (includes `tracker.shivrajsinh.in`).

- **Landing:** 27,876 clicks / 388,657 impressions / CTR 7.2% / avg pos 6.3; 93% of clicks on mobile; 99.8% India. Homepage = 78% of clicks. 65% of clicks come from 25 queries; "gsrtc bus tracking" alone is ~26%. Traffic stepped up on 5-6 Sep (impressions 3.4k -> 12-24k/day) and has held.
- **Tracker app from Google:** 1,501 clicks / 19,230 impressions. It ranks ~pos 8 for the head terms where the landing page ranks ~pos 3, so the landing page is the acquisition funnel and the app is reached from it (funnel conversion is not measurable from GSC: needs GA).
- **Canonical conflict:** URL Inspection on `tracker.shivrajsinh.in/` shows *user-declared* canonical = `gsrtc.shivrajsinh.in/` but *Google-selected* canonical = the tracker itself. Google ignores the tag, so both are indexed and split signals. Also parameterised URLs (`/?from=15004&to=505&fromName=Vadodara&toName=Surat`) are being crawled/indexed.
- **CTR gaps (title/snippet, not ranking):** `/gsrtc-bus-pass-online` 58.7k impr at pos 4.7 -> 0.7% CTR (queries "gsrtc e pass", "e pass gsrtc", "epass gsrtc": ~30k impr at pos 3.4-4.4, CTR 0.4-0.5%). Its title is 90 chars (truncated) and never says "e-Pass"; only the H1 does. Head term "gsrtc": 94k impr, 0.3% CTR, pos 7.6. `/gsrtc-bus-stand-helpline-numbers` 19.3k impr -> 0.5%; `/gsrtc-ticket-cancellation-refund` 10.7k -> 0.9%.
- **Striking distance (pos 8-11, ~0 clicks):** "bus pass", "st bus", "gsrtc bus", "gsrtc ticket print", "gsrtc student pass online apply", route/distance queries ("rajkot to morbi distance", "ahmedabad to mehsana distance", "vadodara to surat bus gsrtc") and per-depot phone queries ("jamnagar / junagadh / porbandar st depot contact number"): a single 26-depot page cannot rank for each; per-depot and per-route pages can.
- **Indexing:** key URLs are "Submitted and indexed", crawled within 1-2 days; sitemap 150 URLs, no errors. 43 of 158 landing pages got zero clicks. No duplicate titles, no thin pages, all have meta descriptions and FAQ schema; 5 titles exceed 62 chars.
- **Not done yet:** Google Ads: still blocked (see below). AdSense is now readable via `@appsyogi/adsense-mcp-server` (registered in `.mcp.json`).

## AdSense findings (account pub-7164999486301748, site `shivrajsinh.in` READY, auto ads on; 2026-09-01..29)

- **Total $28.84** (~$1/day), 140,656 impressions, 1,518 clicks, CTR 1.08%, **RPM $0.21**, viewability 59%. 97.6% of earnings are India (RPM $0.20); Canada/US RPM is ~$1.4 but is 1.6% of earnings. Mobile = 88% of earnings. No policy issues; one informational alert (Ukraine content policy). Last month earned $0.07, so ads effectively started in September and follow the traffic step on 5-6 Sep.
- **Unit performance:** `first` $1.79 (34.5%, landing pages only, CTR 0.34%, **viewability 29%**), `bannerad` $1.33 (25.6%, viewability 82%, but only 600 impressions in the last 7 days vs 9.9k for the month: something stopped serving it around 22 Sep, cause unknown), `ST Home In-Content` $0.87 (best RPM $0.22, CTR 1.0%, 71% viewable), `ST Track Bottom` $0.66 (38% viewable), `ST Routes Bottom` $0.31, `ST Home Bottom` $0.15 (21% viewable), `ST Nearby Bottom` $0.07, `ST Services Bottom` $0.01 (87 impressions), `second` $0.00 (35 impressions), `try` unused.
- **Findings:** (1) `web/js/ads.js` comments call the in-content unit "$30+ RPM" and `bannerad` "$25+ RPM"; measured RPMs are $0.22 and $0.13, about 100x lower, so the "map to high-performing units" decision (commit 9bc9c96) rested on a wrong number. (2) Bottom-of-screen units are 21-43% viewable, the in-content ones 67-82%: viewability, not unit choice, is the lever. (3) Two units (`Services Bottom`, `second`) are effectively dead placements. (4) The whole account is ~$30/month, so ad layout changes should be weighed against UX cost.


## Phone (token bridge) - NOT deployed, ADB device not visible on 2026-09-29

The server changes are backward compatible with the module currently on the phone. These repo changes only take effect once the module files are copied over:

1. Copy `kernelsu-module/{config.sh,proxy.sh,sync.sh}` to `/data/adb/modules/st-token-bridge/` (they fix the `trigger_sync` scope bug and the sync lock).
2. **Before** that, create `/data/adb/modules/st-token-bridge/secrets.sh` (see `secrets.sh.example`), or the new `config.sh` has no password. It must contain either the current dashboard password or, better, a new `BRIDGE_SECRET`.
3. To rotate: set `BRIDGE_SECRET=<long random>` in the VM `.env` and restart; put the same value in the phone's `secrets.sh`; confirm the phone still polls (`/api/health` -> `phoneProxy.lastPollAgoSeconds`); then set `BRIDGE_SECRET_ONLY=1` so the old dashboard password stops working on the machine endpoints. The old value appears in git history and looks like a personal phone number, so change the dashboard password as well.
4. Restart the module daemon (or reboot) and watch `bridge.log` for a normal 3-minute cycle.

## 2026-09-29 (evening): "wrong location" and "live shown as working when everything is offline" (user report)

Root cause, confirmed in code and reproduced live (status page showed `Live bus positions` 100% while every other method was at 0%):
- `gsrtc.vehicleStatus` recorded a *success* for the dispatch fallback (a record with no GPS), and only ever recorded successes on the failure path, so the panel kept its old green bars.
- `INVALID AUTHENTICATION.` (which means "bus not running" for a vehicle lookup) can also be what a rejected token looks like; it was counted as an answered/healthy reply and ended the rejection streak.
- `/api/vehicle` returned old cached copies (up to ~5.5 min past TTL), the tracker's last snapshot, depot-derived guesses, dispatch records and last-known station coordinates all looking like a live fix, and the client stamped every arrival "now" (`Live, updated 12s ago`, which was the time of *our poll*).

Fixed in 3.2.30: `/api/vehicle` now returns `meta: { asOf, source, stale }` (`server/position-meta.mjs`); the client stamps fixes with `asOf`, shows "No GPS signal" + real age when stale, and skips arrival alerts on stale data; the vehicle health metric counts only real GPS fixes and records failures; `INVALID AUTHENTICATION.` during a rejection streak is a failure. Not verifiable here: a per-bus comparison with the official app's position (the bus in the screenshots was idle by the time I looked).

## Final status (2026-09-29, end of session)

**Done and live (v3.2.30 on the server, landing pushed and verified live):** bugs 1-5; L1 (breaker + fingerprint alert + `tokenRejection`); L2 (gazetteer ranking, legacy-id remap, hub-first ordering); L3 (arrival dedupe + trip verification, boot repair applied: 0 duplicate groups left); L4 (mobile no longer stored, 0 rows hold one); L6; L7 (upsert no longer clobbers); L8 (search ignores orphan aliases; 58 rows are re-seeded on every boot, harmless); L12 (pm2-logrotate installed, 676 MB log truncated; `.env.bak` git-ignored); bridge secret separated and old dashboard password retired on the machine endpoints; "wrong location / live when offline" (see above); SEO title rewrites; noindex on parameterised app URLs; correct RPM notes in `ads.js`.

**Phone (applied over ADB):** duplicate daemons removed, fixed `proxy.sh`/`sync.sh`/`config.sh`, new secret in `secrets.sh` (600), fingerprint-refresh backoff. Temporary copies of secrets removed from the phone, VM and this machine.

**Blocked on the owner:**
1. **Token bridge is down (since 22:17 IST).** `keybox.xml` on the phone was last installed 14:49 and every mint since ~21:44 fails Play Integrity; a new candidate downloaded at 22:04 was not accepted. A valid keybox must be loaded (Integrity Box KeyboxLoader). Live tracking, timetables and route/stops stay degraded until then (the app now says so honestly).
2. **Google Ads MCP:** enable the Google Ads API in project 758037819673 (or tell me the project it is enabled in) and provide a developer token (placeholder in `.mcp.json`).
3. **Dashboard password** still equals the old value (looks like a personal phone number, in git history): change `ADMIN_PASSWORD` in the VM `.env`.

**Decisions left as they are:** `recovering` shows 100% uptime (pinned by committed tests); anchor/vignette Auto Ads stay suppressed inside the app (82% of revenue is Auto Ads, ~$1/day in total; UX choice); geocoder stays off (needs a Google key, see licensing note in `geocode.mjs`) so 10k operator stations keep no coordinates but now rank last in search; `bus_positions` 40 duplicate rows and the PNR endpoint's 504s on repeat polling are harmless / unchanged.

**Housekeeping:** the pre-deploy DB backup is `~/backups/st-tracker-pre-3.2.29.db` on the VM (1.7 GB): delete it once you are satisfied. `vanshavali-backup` in pm2 belongs to another project and is stopped.

## 2026-10-01: live-position accuracy check + client-error sweep (after keybox fix)

**Position accuracy, verified against 10 real "Running" buses on a busy corridor (470→464):** none had a genuine live GPS fix — all fell back to dispatch-tracked (no coordinates) or idle/last-known (stale coordinates). Root cause: `GetBusTrackerDetails_V1` — the one call that carries real coordinates — is returning **HTTP 403, consistently, every hour, for roughly the last 24 hours**, confirmed via `api_logs`. This is unrelated to the token/fingerprint/keybox issue (`tokenRejection` is closed; other TransistService methods on the same call path return 200). Tested `GetBusTrackerDetails_V2` and a bare `GetBusTrackerDetails` as a same-token, same-headers probe (via `server/upstream.mjs`'s own `call()`, no new request shape): all three 403 identically, which points at a path-pattern WAF/gateway rule rather than a routing mistake on our side — consistent with the [[gsrtc-api-play-integrity-migration]] note that live GPS was specifically gated. **Not investigated further**: diagnosing the exact header/param gap would need capturing the real app's own request to this one endpoint, which on this phone means installing a system CA + disabling verity + rebooting — too risky to do to a device that just reached a hard-won working Play Integrity state, so I left it alone. The dispatch/depot/idle fallback chain already in the code is the existing, correct mitigation; v3.2.31 (previous fix) makes the app honest about it being a fallback instead of mislabelling it "live".

**Client-error sweep:** `client_errors` had 12 rows still `new`. All checked against current (v3.2.31) code, none reproducible: 9× "signal is aborted without reason" on v3.2.28 (pre-dates the AbortError filter shipped in 3.2.29 — zero new occurrences since); 1× `track.lookupPnr is not a function` on v2.7.5, an years-old cached client hitting a `/js/app.js` path the server has long since blocked (device-local stale cache, not fixable server-side); 2× "Maximum call stack size exceeded" on v3.2.24 from a third-party minified inline snippet (not our bundled code), 1 device, no recurrence since. All marked `fixed`. Self-check found zero new client_errors and no new client_api 4xx/5xx classes since tonight's three deploys (3.2.29–3.2.31) — the 4xx traffic present is all correct validation rejections (bot `.env` probes, XSS payloads, oversized input), not a regression.
