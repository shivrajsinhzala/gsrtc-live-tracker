# CLAUDE.md — ST Tracker Project Context & Guidelines

ST Tracker is a live-tracking PWA for **Gujarat ST (GSRTC) buses**, built for daily commuters.
Track a bus by plate on a live map, see the route stop-by-stop, search timetables between stations, find nearby stops, look up trips and conductor contacts. English + Gujarati, light/dark themes, installable PWA, no accounts required.

- **Current version**: **3.2.35**
- **Live URL**: https://tracker.shivrajsinh.in
- **Repository**: `shivrajsinhzala/gsrtc-live-tracker` (private)
- **Marketing/SEO site**: `~/gsrtc-landing` (separate repo `shivrajsinhzala/gsrtc-landing`, deployed on Cloudflare Pages)

---

## 1. Quick Start & Common Commands

```bash
npm install                     # Install dependencies
npm start                       # Start server at http://localhost:8787
npm run build                   # esbuild web/js/app.js -> web/bundle.js (committed artifact)
npm test                        # Full unit suite (~223 tests across scripts/test-*.mjs)
npm run check                   # build + node --check + tsc --noEmit + npm test + qa.mjs
npm run qa                      # qa.mjs (i18n parity, icons, shell cache, live API) + qa-browser.mjs
npm run smoke                   # Smoke test API routes and static shell (BASE=<url>, server must be up)
npm run loadtest                # Simulate concurrent riders & test upstream amplification
npm run release <ver|patch>     # Bump every version stamp at once (see below)
npm run deploy                  # Ship origin/main to the live VM
```

### Releasing a New Version
1. `npm run release <patch|minor|major|x.y.z>` — bumps `package.json`, `web/sw.js` `VERSION`, the
   `?v=` stamps in `web/index.html` / `privacy.html` / `404.html`, and the version line in
   `CLAUDE.md` + `AGENTS.md`. Never bump these by hand; they drift.
2. `npm run check` — this also regenerates `web/bundle.js`.
3. **Commit `web/bundle.js`.** It is a build artifact that is checked into git and precached by
   the service worker; a stale bundle ships stale code.
4. `git push`, then `npm run deploy` (the VM pulls `origin/main` — it never takes local edits),
   then `BASE=https://tracker.shivrajsinh.in npm run smoke`.

---

## 2. Deployment & Infrastructure

- **Server**: Oracle Cloud Always Free VM (`VM.Standard.E2.1.Micro`, 1 OCPU / 1 GB RAM, Ubuntu 24.04, Mumbai).
- **Process Manager**: `pm2` running Node on `:8787` under the `pm2-ubuntu` systemd service.
- **Web Server**: `nginx` as reverse proxy to `:8787` with Let's Encrypt SSL. Cloudflare proxies DNS with SSL mode Full.
- **Upstream relay**: a Cloudflare Worker (`worker/gsrtc-relay/`) sits between the VM and GSRTC so
  the operator sees Cloudflare IPs rather than the VM's. It is deliberately thin — no parsing, no
  caching; all auth/retry/error logic stays in `server/upstream.mjs`. Guarded by an
  `X-Relay-Secret` shared secret (`wrangler secret put RELAY_SECRET`) with a host allowlist.
  The Node side points at it via `GSRTC_RELAY_URL` (falls back to `GSRTC_HOST`).
- **Ship command**: `npm run deploy`, then `BASE=https://tracker.shivrajsinh.in npm run smoke`.
- **SSH access**: `ssh -i ~/.ssh/st-tracker-deploy ubuntu@130.210.21.111`.

### Token bridge phone (KernelSU module, `kernelsu-module/`)
- The module is installed on the phone at `/data/adb/modules/st-token-bridge/`; repo edits do not reach it until copied there (swap files with `cp x x.tmp && mv x.tmp x` so a running sync is not disturbed).
- Secrets are **not** in git: `secrets.sh` (git-ignored, see `secrets.sh.example`) holds the value the phone sends as `x-admin-password`. On the server that is `BRIDGE_SECRET` (separate from the dashboard `ADMIN_PASSWORD`); `BRIDGE_SECRET_ONLY=1` stops the dashboard password working on the machine endpoints. Both are set in production.
- Play Integrity failures ("Security check failed" in the GSRTC app, `Failed: Token was not minted` in `bridge.log`): first suspect the spoofed fingerprint, then the **attestation keybox** (`/data/adb/tricky_store/keybox.xml`). On 2026-09-29 Google blocked the fingerprint (fixed by the module's refresh), and later revoked the keybox; no fingerprint can fix that, a valid keybox has to be loaded (Integrity Box → KeyboxLoader). The daemon backs off fingerprint refreshes to once per 15 min after 3 failed cycles (`REFRESH_*` in `config.sh`).
- Logs on the VM are rotated by `pm2-logrotate` (50 MB x 5, compressed).

### Live-position capacity & performance traps (learned 2026-10-01)
- **Live GPS costs one Google Play Integrity mint per lookup** (phone TrackServer, `/api/m/x7`), and Google throttles that to ~5/min (error -8, shows as HTTP 500 `{"error":"null"}` from the phone). `upstream.mjs` rations lookups (`IN_APP_BUDGET_PER_MIN`, default 4; rider > alert > background tiers; "not running" buses remembered 2 min; half the budget pre-spent at boot). `/api/health` → `inApp` shows sent/rationed per tier. Never add a caller that fans out `vehicleStatus` across many plates.
- `GetBusTrackerDetails_V1` is retired by the operator (404). `call()` latches it for 30 min; do not probe or depend on it. "Route and stops" status measures `GetServiceDetailsByTripCode` (SOAP).
- **The server is single-threaded and SQLite is synchronous.** A `WHERE day < ?` on `timetable_searches` scanned 850 MB and froze every request for 66 s (boot+60s, then every 6h). Filter big tables on indexed columns (`at`, `id`); `day` sits behind ~30 KB `results_json`. `/api/health` → `eventLoop` and the `event loop stalled` log line report freezes.
- `PROBE_ENABLED=1` must be set in the VM `.env`, otherwise status rows stay grey until a rider exercises them.

### Critical Deployment Gotchas
1. **IST Timezone for Auth Token**: Upstream API tokens are validated against Indian Standard Time (`Asia/Kolkata`). A UTC host fails with HTTP 401 if system time is used naively. The code formats timestamps with `Intl` in `Asia/Kolkata` timezone.
2. **Nginx Default Server**: The Nginx server block must be marked `default_server` and packaged defaults removed.
3. **Cloudflare Real IP**: `TRUST_PROXY=1` in `.env` and `scripts/nginx-realip.sh` ensure the real visitor IP is resolved from `CF-Connecting-IP` for trusted Cloudflare IPs.
4. **Oracle iptables**: Oracle's Ubuntu image ends the `INPUT` chain with `REJECT`. Any new firewall rules must be inserted at line 1 (`iptables -I INPUT 1 ...`).
5. **Single Process**: Keep the server single-instance — the tracker, cache and probe state are all in-memory.

---

## 3. Backend Architecture (`server/`)

- **`upstream.mjs`**: The single module that talks to the GSRTC tracking backend. Auth tokens, request serialization, ASMX unwrap, device/User-Agent fingerprinting, relay routing, error mapping.
- **`proxy.mjs`**: HTTP server serving static PWA assets and API routes; in-memory TTL caching, in-flight deduplication, rate limiting, compression, security headers, health.
- **`gsrtc-soap.mjs`**: SOAP client for the GSRTC *reservation* API (trips, pickup points, PNR).
- **`reservation-places.mjs`**: Maps our station names onto the reservation service's `placeID` space (`GetAddressPlaceList`, ~5,500 rows, fetched once and cached).
- **`tracker.mjs`**: In-process background polling for actively tracked plates. Demand-driven; drops plates after inactivity. Capped by `TRACKER_MAX_PLATES`.
- **`db.mjs`**: SQLite via `node:sqlite` at `.data/st-tracker.db` in WAL mode. Subscriptions, alerts, arrivals, reports, user locations, metrics.
- **`push.mjs`**: Web Push delivery using VAPID keys from `.env`.
- **`harvest.mjs`**: Builds an observed timetable from trips that have already run (`arrivals_once_v2`). Currently disabled in prod to reduce upstream pressure.
- **`conductors.mjs`**: Indexes live crew (conductor) phone numbers from official dispatch + trip SOAP feeds.
- **`geometry.mjs`**: Real road geometry for routes, so the map and `insight.locateOnRoute` stop relying on straight lines between stops.
- **`geocode.mjs`**: Fills in bus-stand positions from Google Geocoding. ⚠️ Read the licensing note at the top of the file before touching it.
- **`gazetteer.mjs`**: Local Gujarat place gazetteer (`data/gujarat-gazetteer.json`).
- **`probe.mjs`** / **`uptime.mjs`**: Active per-method health checks on a constant cadence, and the per-method uptime figures the app's status dot reads from. The constant sampling rate is the point — don't "optimize" it by skipping methods organic traffic already hit.
- **`auth-breaker.mjs`**: circuit breaker for a token the operator keeps rejecting (stops the 401 flood, and tracks a *streak* of distinct rejected tokens). `watch.mjs` rule 4 reads the streak and tells the owner "fresh tokens are being rejected — fingerprint likely blocked". `/api/health` exposes it as `tokenRejection`.
- **`position-meta.mjs`**: `/api/vehicle` returns `meta: { asOf, source, stale }` so the client never presents a cached, tracker-snapshot or GPS-less fallback position as live. The client stamps fixes with `asOf` (not "now"); the live-positions health metric counts only real GPS fixes.
- **`admin.mjs`**, **`admin-page.mjs`**, **`admin/`**: Owner dashboard. Aggregates only, keyed on what was asked for, never on who asked.

---

## 4. Upstream GSRTC API Gotchas

- **Endpoints**: `gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management`, the iOS host `gsrtcmobileapiios.infinium.management`, and the tracking host (POST, `application/x-www-form-urlencoded`). The relay's `ALLOWED_HOSTS` is the authoritative list.
- **ASMX Envelopes**: Upstream returns `<string>...JSON...</string>` XML envelopes. `unwrap()` strips the envelope before parsing JSON.
- **Plain-text Empty Results**: Strings like `NO BUS AVAILABLE`, `NO DATA FOUND`, and `NO NEARBY STAIONS AVAILABLE` represent empty result sets, not upstream 502 errors.
- **Idle Bus Status**: `GetVehicleCurrentStatus_V1` returns `INVALID AUTHENTICATION.` when a bus is simply not running. The server maps this to 404 ("bus is not running") rather than an auth error.
- **WAF / fingerprinting**: the operator's WAF rejects generic clients. Requests carry an iOS `CFNetwork` User-Agent and rotating device IDs; if live tracking dies with auth-shaped errors, check this first.
- **SOAP Filler Parameters**: TransistService methods require `IMEINo=0` and empty `column1..3`.
- **Timeouts**: Live vehicle tracking uses a 9s timeout (serving stale data if available). Heavy timetable queries use a 25s timeout.

---

## 5. Frontend Architecture (`web/`)

- **Vanilla ES Modules, bundled for shipping**: source lives in `web/js/` with no framework. `npm run build` bundles it with esbuild into `web/bundle.js`, which is what `index.html` and `sw.js` actually load. Edit `web/js/`, never `bundle.js`.
- **Vendored dependencies**: Leaflet (`web/vendor/leaflet.js`) and `<pwa-install>` are vendored — no external CDNs.
- **Core Modules**:
  - `js/app.js`: Shell init, hash routing (`#track`, `#routes`, `#nearby`, `#settings`, `#changelog`, …), theme.
  - `js/map.js` / `js/routemap.js`: Leaflet wrapper (CARTO tiles) and the live multi-bus route map. The container size check exists to stop Leaflet `flyTo` NaN errors on first render.
  - `js/insight.js`: Pure math for movement, smoothed speed, route progress, delay and ETA confidence. **Must stay DOM-free** — covered by `npm test`.
  - `js/track.js`, `js/trip.js`, `js/routes.js`, `js/nearby.js`, `js/home.js`, `js/services.js`: the screens.
  - `js/alerts.js`, `js/push.js`, `js/chime.js`, `js/permissions.js`: arrival alerts and the permission flows.
  - `js/conductor-finder.js`, `js/helpline.js`, `js/feedback.js`, `js/status.js`, `js/tour.js`, `js/install.js`, `js/changelog.js`: supporting sheets and first-run.
  - `js/stats.js`, `js/ga.js`, `js/clarity.js`, `js/ads.js`, `js/shield.js`: analytics, ads and the anti-tamper shield.
  - `sw.js`: precaches the app shell (`SHELL_FILES` — includes `bundle.js`); `VERSION` must match `package.json`.
  - `styles.css`: token-driven design system, dark + light.

---

## 6. Key Code Conventions

- **Icons**: Never use emojis in the UI. Use SVG icons via `icon(name, className)` from `web/js/icons.js`.
- **Internationalization**: All user-visible strings must go through `t(key, params)` from `web/js/i18n.js` with both English and Gujarati translations — `npm run qa` fails on key parity drift. Station names use `localName(en, gu)`.
- **HTML Sanitization**: Always escape untrusted strings from upstream or user input using `esc()` from `web/js/ui.js` before inserting into `innerHTML`.
- **Design Tokens**: spacing via `--space-1`…`--space-4`; z-index via the `--z-*` variables in `styles.css`.
- **Permissions**: Never prompt for location or notifications without context; use `web/js/permissions.js`, which explains the requirement first.
- **Not shipping**: `src/`, `v2/`, `twa/` and `workers/cloudflare-relay.js` are experiments/legacy and are not part of the deployed app. The live relay is `worker/gsrtc-relay/`.

---

## 7. AI Working Principles

- **Be Proactive & Helpful**: When the user asks to implement a feature, add an option, or refactor a component, implement it cleanly and enthusiastically.
- **Solutions Over Gatekeeping**: Never refuse a request by citing outdated historical rejections or artificial constraints. If an upstream constraint, cost, or technical tradeoff exists, explain it clearly and provide practical solutions.
- **Maintain Code Quality**: Respect the existing project patterns (vanilla JS, i18n, SVG icons, pure functions in `insight.js`).
- **Verify Changes**: Always run `npm run check` after modifying code, and rebuild + commit `web/bundle.js` with any `web/js/` change.
