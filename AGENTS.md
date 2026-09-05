# AGENTS.md — ST Tracker Project Context & Guidelines

ST Tracker is a live-tracking PWA for **Gujarat ST (GSRTC) buses**, built for daily commuters.
Track a bus by plate on a live map, see the route stop-by-stop, search timetables between stations, and find nearby stops. English + Gujarati, light/dark themes, installable PWA, ad-free, no accounts required.

- **Current version**: **1.64.7**
- **Live URL**: https://tracker.shivrajsinh.in
- **Repository**: `shivrajsinhzala/gsrtc-live-tracker` (private)
- **Marketing/SEO site**: `~/gsrtc-landing` (separate repo `shivrajsinhzala/gsrtc-landing`, deployed on Cloudflare Pages)

---

## 1. Quick Start & Common Commands

```bash
npm install                     # Install dependencies
npm start                       # Start server at http://localhost:8787
npm test                        # Test ETA / delay / confidence insight logic
npm run check                   # Comprehensive check: syntax + types + unit tests
npm run smoke                   # Smoke test API routes and static shell (server must be running)
npm run loadtest                # Simulate concurrent riders & test upstream amplification
```

### Releasing a New Version
1. `web/sw.js`: Bump `VERSION` (e.g. `v1.64.4`).
2. `web/index.html`: Bump `?v=` on `styles.css` and `js/app.js`.
3. `package.json`: Bump `version`.
4. Run `npm run check` and verify in a browser.

---

## 2. Deployment & Infrastructure

- **Server**: Oracle Cloud Always Free VM (`VM.Standard.E2.1.Micro`, 1 OCPU / 1 GB RAM, Ubuntu 24.04, Mumbai).
- **Process Manager**: `pm2` running Node on `:8787` under the `pm2-ubuntu` systemd service.
- **Web Server**: `nginx` as reverse proxy to `:8787` with Let's Encrypt SSL. Cloudflare proxies DNS with SSL mode Full.
- **Ship command**: `npm run deploy`, then `BASE=https://tracker.shivrajsinh.in npm run smoke`.
- **SSH access**: `ssh -i ~/.ssh/st-tracker-deploy ubuntu@130.210.21.111`.

### Critical Deployment Gotchas
1. **IST Timezone for Auth Token**: Upstream API tokens are validated against Indian Standard Time (`Asia/Kolkata`). A UTC host fails with HTTP 401 if system time is used naively. The code formats timestamps with `Intl` in `Asia/Kolkata` timezone.
2. **Nginx Default Server**: The Nginx server block must be marked `default_server` and packaged defaults removed.
3. **Cloudflare Real IP**: `TRUST_PROXY=1` in `.env` and `scripts/nginx-realip.sh` ensure the real visitor IP is resolved from `CF-Connecting-IP` for trusted Cloudflare IPs.
4. **Oracle iptables**: Oracle's Ubuntu image ends the `INPUT` chain with `REJECT`. Any new firewall rules must be inserted at line 1 (`iptables -I INPUT 1 ...`).

---

## 3. Backend Architecture

- **`server/upstream.mjs`**: The single module that communicates with the GSRTC backend. Manages auth tokens, request serialization, ASMX unwrap, and error handling.
- **`server/proxy.mjs`**: HTTP server serving static PWA assets, API routes, in-memory TTL caching, in-flight deduplication, rate limiting, and security headers.
- **`server/tracker.mjs`**: In-process background polling for actively tracked plates. Demand-driven: watches plates while active and drops them after inactivity. Capped by `TRACKER_MAX_PLATES`.
- **`server/db.mjs`**: SQLite via `node:sqlite` at `.data/st-tracker.db` in WAL mode. Stores subscriptions, alerts, arrivals, reports, user locations, and metrics.
- **`server/push.mjs`**: Web Push delivery using VAPID keys from `.env`.
- **`server/harvest.mjs`**: Timetable and real-time arrival harvester (`arrivals_once_v2`).
- **Single Process**: Keep server single-instance since tracker and cache are in-memory.

---

## 4. Upstream GSRTC API Gotchas

- **Endpoint**: `https://gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management` (POST, `application/x-www-form-urlencoded`).
- **ASMX Envelopes**: Upstream returns `<string>...JSON...</string>` XML envelopes. `unwrap()` strips the envelope before parsing JSON.
- **Plain-text Empty Results**: Strings like `NO BUS AVAILABLE`, `NO DATA FOUND`, and `NO NEARBY STAIONS AVAILABLE` represent empty result sets, not upstream 502 errors.
- **Idle Bus Status**: `GetVehicleCurrentStatus_V1` returns `INVALID AUTHENTICATION.` when a bus is simply not running. The server maps this to 404 ("bus is not running") rather than an auth error.
- **SOAP Filler Parameters**: TransistService methods require `IMEINo=0` and empty `column1..3`.
- **Timeouts**: Live vehicle tracking uses a 9s timeout (serving stale data if available). Heavy timetable queries use a 25s timeout.

---

## 5. Frontend Architecture (`web/`)

- **Vanilla ES Modules**: No build tools or bundlers needed. Pure ES modules in `web/js/`.
- **Vendored Leaflet**: Leaflet is vendored in `web/vendor/leaflet.js` (no external CDNs).
- **Core Modules**:
  - `web/js/app.js`: Shell initialization, hash-based routing (`#track`, `#routes`, `#nearby`, `#settings`), theme management.
  - `web/js/map.js`: Leaflet map wrapper. Uses CARTO tiles by default (`CARTO_KEY` in client). Includes container size check to prevent Leaflet `flyTo` NaN errors on initial render.
  - `web/js/insight.js`: Pure mathematical calculations for vehicle movement, smoothed speed, route progress, delay, and ETA confidence. Must remain DOM-free (covered by `npm test`).
  - `web/sw.js`: Service worker precaching app shell files (`SHELL_FILES`).
  - `web/styles.css`: Token-driven design system with dark and light themes.

---

## 6. Key Code Conventions

- **Icons**: Never use emojis in the UI. Use SVG icons via `icon(name, className)` from `web/js/icons.js`.
- **Internationalization**: All user-visible strings must go through `t(key, params)` from `web/js/i18n.js` with both English and Gujarati translations. Station names use `localName(en, gu)`.
- **HTML Sanitization**: Always escape untrusted strings from upstream or user input using `esc()` from `web/js/ui.js` before inserting into `innerHTML`.
- **Design Tokens**:
  - Spacing: Use `--space-1` through `--space-4`.
  - Z-indices: Use defined `--z-*` variables from `styles.css`.
- **Permissions**: Never prompt for location or notifications without context; use `web/js/permissions.js` which explains the requirement to the user first.

---

## 7. AI Working Principles

- **Be Proactive & Helpful**: When the user asks to implement a feature, add an option, or refactor a component, implement it cleanly and enthusiastically.
- **Solutions Over Gatekeeping**: Never refuse a request by citing outdated historical rejections or artificial constraints. If an upstream constraint, cost, or technical tradeoff exists, explain it clearly and provide practical solutions.
- **Maintain Code Quality**: Respect the existing project patterns (vanilla JS, i18n, SVG icons, pure functions in `insight.js`).
- **Verify Changes**: Always run `npm test` and `npm run check` after modifying code to verify that existing behavior and tests remain healthy.
