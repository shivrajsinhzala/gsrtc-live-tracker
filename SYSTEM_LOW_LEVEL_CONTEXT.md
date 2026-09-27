# ST Tracker — Comprehensive Low-Level Technical Context & System Reference

> **Document Classification**: Definitive System Reference & Low-Level Architectural Specification  
> **Target Audience**: AI Engineering Agents, Systems Architects, and Core Maintainers  
> **Project Version**: `3.2.22`  
> **Live Production URL**: `https://tracker.shivrajsinh.in`  
> **Repository**: `shivrajsinhzala/gsrtc-live-tracker`  
> **Last Synchronized Release Commit**: `257deab`  

---

## 1. Executive System Overview & Mission

**ST Tracker** is a high-performance, privacy-first, zero-dependency Progressive Web Application (PWA) engineered specifically for daily commuters riding the Gujarat State Road Transport Corporation (**GSRTC**) bus network across Gujarat, India.

Commuters rely on GSRTC buses across thousands of rural villages, talukas, and major urban hubs (Ahmedabad, Surat, Rajkot, Vadodara, Bhavnagar, Gandhinagar, etc.). The official digital channels frequently suffer from high latency, edge Web Application Firewall (WAF) blocks, uninformative error messages ("INVALID AUTHENTICATION."), heavy battery drain, and lack of real-time route visualization.

ST Tracker solves this by providing:
1. **Real-time Vehicle Tracking by Plate Number**: Instant lookup of any running bus using either its full registration plate (e.g., `GJ-18-ZT-2230`, `GJ18ZT2230`) or its commuter-friendly 3–4 digit suffix (e.g., `2230`).
2. **Interactive Live Route Visualization**: Stop-by-stop interactive timeline and live Leaflet road map showing the bus's smoothed real-time position, historical breadcrumb trail, next approaching stop, speed, bearing, and delay.
3. **Multi-Bus Corridor Map**: Live visualization of all active buses running on an entire route corridor simultaneously.
4. **Station-to-Station Timetable Search**: Direct and connecting bus schedules between any two stations across Gujarat with platform numbers, bus category (Express, Gurjarnagri, Sleeper, Volvo), and fare details.
5. **Nearby Station & Live Bus Radar**: Geolocation-based discovery of the nearest bus stands and all buses currently approaching or departing those stations.
6. **Live Conductor / Crew Directory**: On-demand telephone directory of active conductors and dispatch crews for specific trips.
7. **PNR Inquiry & Live Journey Linkage**: Live passenger reservation lookup that automatically links a booking PNR to the running bus plate and its live GPS coordinate feed.
8. **Web Push Geofence Arrival Alerts**: Background notifications triggered when a tracked bus crosses within a user-defined radius (e.g., 1 km) of their boarding stop.
9. **Crowdsourced Commuter Intelligence**: Anonymous, community-reported delay alerts, passenger crowd/occupancy levels, breakdowns, and missing stops.
10. **Strict Privacy Architecture**: No user accounts, no passwords, no personal identifiers, no persistent location tracking. Commuter devices are identified solely via client-generated, resettable random UUIDs.

---

## 2. Infrastructure, Topology & Egress Architecture

```
                                  COMMUTER BROWSER / PWA
                                            │
                                            ▼
                               [Cloudflare Edge Proxy]
                         (Full SSL, DDoS Shield, Caching)
                                            │
                                            ▼
                           [Oracle Cloud Always Free VM]
                         (130.210.21.111, Ubuntu 24.04 LTS)
                                            │
                    ┌───────────────────────┴───────────────────────┐
                    ▼                                               ▼
         [Nginx Reverse Proxy]                            [SQLite WAL Engine]
      (:80/443 -> 127.0.0.1:8787)                      (.data/st-tracker.db)
                    │
                    ▼
          [Node.js 22 Runtime]
         (server/proxy.mjs :8787)
                    │
        ┌───────────┴───────────────────────────────┐
        │                                           │
        ▼ (Priority 1: PROXY_VIA_PHONE=1)           ▼ (Priority 2: Cloudflare Relay)
[Residential Phone Proxy Bridge]             [worker/gsrtc-relay]
(KernelSU Rooted Android Device)            (Cloudflare Worker)
(PULL Tunnel via Long-Polling)              (X-Relay-Secret Header)
        │                                           │
        ▼ (Residential Mobile IP)                   ▼ (Cloudflare Anycast Egress)
        └───────────────────┬───────────────────────┘
                            │
                            ▼
           [GSRTC Upstream Infrastructure]
          (Google Cloud Armor Edge WAF)
     gujaratrajyamargvahanvyavaharcorporationtrackingapi
                  .infinium.management
```

### 2.1. Physical Production Host & Process Management
- **Hardware Profile**: Oracle Cloud Always Free compute instance (`VM.Standard.E2.1.Micro`).
  - Architecture: AMD x86_64, 1 OCPU (1/8th fractional thread allocation), 1.0 GB physical RAM.
  - Operating System: Ubuntu 24.04 LTS (Noble Numbat).
  - Region: `ap-mumbai-1` (Mumbai, India) — critical for low latency to Indian telecom routes.
  - Public Egress IP: `130.210.21.111`.
- **Process Supervisor**: Single-instance `pm2` process named `st-tracker`, executing `npm start` (`node server/proxy.mjs`) bound to port `:8787`.
  - Managed under the systemd unit `pm2-ubuntu.service`.
  - Memory ceiling: ~120 MB RSS under typical load.
- **Web Server Reverse Proxy**:
  - `nginx/1.24.0` listening on `:80` (HTTP) and `:443` (HTTPS) with Let's Encrypt certificates managed via `certbot`.
  - Configured as `default_server` to drop unrecognized Host headers.
  - Real visitor IP extraction configured via `scripts/nginx-realip.sh`:
    - Replaces incoming `remote_addr` with the verified `CF-Connecting-IP` header passed from trusted Cloudflare IP ranges.
  - Keepalive timeout configured to 65 seconds (`keepAliveTimeout = 65000` in Node) to align with Nginx upstream keepalive pools.
- **Oracle iptables Firewall Gotcha**:
  - Oracle Cloud Ubuntu images include default iptables rules where the `INPUT` chain ends with an unconditional `REJECT`.
  - Any manually added port rules must be prepended at index 1 (`sudo iptables -I INPUT 1 -p tcp --dport 8787 -j ACCEPT`).

### 2.2. The Edge WAF (Google Cloud Armor) Bypass Mechanism
The upstream tracking API (`*.infinium.management`) sits behind **Google Cloud Armor** (`via: 1.1 google`). Cloud Armor enforces strict bot detection and IP reputation scoring:
1. **Datacenter IP Range Blocking**: Requests originating directly from cloud providers (Oracle Cloud, AWS, DigitalOcean, Hetzner, and Cloudflare Worker egress IPs) receive an immediate HTTP 403 Forbidden HTML error page.
2. **User-Agent & TLS Fingerprinting**: Requests bearing Node's default `undici` or `fetch` TLS fingerprints or Android Dalvik User-Agents (`Dalvik/2.1.0 ...`) are rejected with HTTP 403.
3. **Allowed Paths**: Contemporary Apple iOS `CFNetwork` User-Agents over standard OpenSSL TLS (Node's built-in `node:https`) originating from Indian residential/mobile IPs pass without interference.

### 2.3. Dual-Egress Tunneling Architecture
To overcome the Cloud Armor IP block, the server implements an intelligent two-tier egress layer:

#### Layer 1: Residential Mobile Phone Proxy (`server/phone-proxy.mjs`)
- An actual physical Android smartphone running KernelSU is connected via mobile data (Jio/Airtel 4G/5G residential IP).
- **Inbound Dialing Problem**: The phone sits behind Carrier-Grade NAT (CGNAT) and has no public IPv4 address, preventing inbound proxy connections (like standard SOCKS5 or HTTP proxies).
- **Solution: Inverted Pull-Tunnel**:
  1. The server queues pending upstream HTTP POST requests in an in-memory queue (`pending` Map in `server/phone-proxy.mjs`).
  2. The phone runs a continuous background daemon script (`kernelsu-module/proxy.sh`) that long-polls the server endpoint `POST /api/internal/proxy/poll` with a 25-second hold timeout.
  3. When an upstream request is enqueued by `upstream.sendUpstream()`, the server immediately releases a waiting long-poll worker on the phone, handing it the job payload (`id`, `host`, `path`, `headers`, `body`).
  4. The phone executes the request locally using `curl` from its mobile cellular interface, obtaining the response directly from GSRTC.
  5. The phone posts the raw result back to `POST /api/internal/proxy/result` with the job ID.
  6. The server resolves the original awaiting Promise and completes the commuter's request.
  7. **Fail-safe Fallback**: If the phone does not poll within `PROXY_PHONE_ALIVE_MS` (default 45 seconds) or times out during execution, the server seamlessly degrades to the Cloudflare Worker Relay / direct HTTPS path.

#### Layer 2: Cloudflare Worker Relay (`worker/gsrtc-relay/index.js`)
- Deployed on Cloudflare's global edge network.
- Transparent pass-through proxy: receives requests at `/TransistService/<Method>` with custom headers:
  - `X-Relay-Secret`: Shared secret validated against `env.RELAY_SECRET`.
  - `X-Target-Host`: Selected GSRTC upstream host from `ALLOWED_HOSTS`.
- Replays the request body and headers (including `Authorization: Bearer ...`, `User-Agent`) verbatim, stripping hop-by-hop headers (`cf-*`, `x-real-ip`).

---

## 3. Reverse-Engineered GSRTC Cryptography & Upstream Protocols

All communication with the GSRTC tracking backend was reverse-engineered from decompiled binaries of the official Android APK (`com.infiniumsolutionzgsrtc.myapplication`) and iOS application.

### 3.1. Upstream Host Inventory
- **Canonical Tracking Host**: `https://gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management`
- **Mobile API Host**: `https://gujaratrajyamargvahanvyavaharcorporationmobileapi.infinium.management`
- **iOS API Host**: `https://gsrtcmobileapiios.infinium.management`
- **SOAP Services Path**: `/TransistService/TransistService.asmx` and `/reservationservice/ReservationService.asmx`

### 3.2. Cryptographic Authentication Schemes

The system supports two distinct upstream authentication protocols:

#### Scheme A: Google Play Integrity Attestation JWT (Modern Android App)
- Modern Android endpoints require a valid Google Play Integrity session JWT passed in the HTTP header:
  `Authorization: Bearer <JWT_TOKEN>`
- The token is minted by the official Android app via Google Play Services on boot and saved encrypted in the app's private SharedPreferences XML file:
  `/data/data/com.infiniumsolutionzgsrtc.myapplication/shared_prefs/GSRTC.xml`
- **Encryption Parameters**:
  - Key String: `GSRTCKey`
  - AES Key: `crypto.createHash('sha256').update('GSRTCKey', 'utf8').digest()` (32 bytes)
  - IV String: `fldsjfodasjifudslfjdsaofshaufihadsf` (first 16 bytes: `Buffer.from(IV).subarray(0, 16)`)
  - Cipher: `aes-256-cbc`
  - XML Key Name: `C+DTwooa4b+0iU3wv4CV3g==` (AES-ECB ciphertext of `"GINTEGRETYTOKEN"`)
- **Extraction & Renewal Pipeline (`server/token-provider.mjs`)**:
  1. The server loads persisted tokens from `.data/integrity-token.json` or `env.GSRTC_INTEGRITY_TOKEN`.
  2. If ADB is connected to the rooted device (`getAdbPrefix()`), it can execute `su -c 'cat GSRTC.xml'`, extract the base64 ciphertext, and decrypt it.
  3. When the token nears expiration (`exp` claim in JWT payload < 15 minutes) or upstream returns HTTP 401, `refreshDeviceToken()` triggers `SplashActivity` on the device, waits for Google Play Services to mint a fresh token, and captures it.

#### Scheme B: Time-Locked AES-192-ECB Token (iOS App & ASMX Fallback)
When Play Integrity tokens are unavailable, the server generates dynamic, per-minute authenticated tokens reverse-engineered from the official iOS client:
- **Timezone Requirement**: The token is strictly computed in **Indian Standard Time (IST, UTC+05:30)**.
  - *Gotcha*: If a server in UTC computes this token using system time, the timestamp is 5.5 hours behind, causing instant HTTP 401 Unauthorized errors upstream.
- **Timestamp Construction**:
  ```javascript
  const stamp = (d) => {
    const p = istParts(d); // Formatted using Intl.DateTimeFormat in Asia/Kolkata
    return `${p.month}${p.year}${p.day}${p.hour}${p.minute}`;
  };
  ```
- **Formula**:
  1. Compute numeric product: `BigInt(stamp(now)) * 6n`
  2. Generate or rotate an uppercase iOS Device UUID: `UUID = crypto.randomUUID().toUpperCase()`
  3. Form the plaintext string: `${UUID}&${BigInt(stamp)*6n}&${UUID}${authSecret}`
  4. Encrypt with cipher `aes-192-ecb` using key `1tyu89rtuqeoptyklltyussq` (UTF-8, no IV).
  5. Base64 encode the output.
- **Request Headers Injected**:
  - `Authorization`: `<Base64_Ciphertext>`
  - `AmnexAuth`: `qwerrtyuio12345678`
  - `User-Agent`: Rotating contemporary iOS CFNetwork string (e.g., `GSRTC%20Live/2 CFNetwork/3826.400.120 Darwin/24.3.0`).

### 3.3. Upstream API Endpoints & Data Payloads

#### 1. Live Bus Tracking (`GetBusTrackerDetails_V1`)
- **Transport**: `POST /TransistService/GetBusTrackerDetails_V1`
- **Headers**: `Content-Type: application/json`, `Authorization: Bearer <token>`
- **Request Body**:
  ```json
  {
    "TripId": 129240247,
    "TripStatus": 1,
    "TripStartTime": "06:15 AM"
  }
  ```
- **Response Structure (Unwrapped JSON Array of Stops)**:
  ```json
  [
    {
      "LocationId": 470,
      "LocationName": "BILIMORA",
      "Distance": "0",
      "ETA": "06:15 AM",
      "ArrivedTime": "06:15 AM",
      "LocationLat": "20.7644",
      "LocationLong": "72.9691",
      "CurrentLat": "20.812345",
      "CurrentLong": "73.012345",
      "CurrentLocationName": "NEAR CHIKHLI",
      "LastLocationCovered": "CHIKHLI",
      "VehicleNo": "GJ-18-ZT-2230",
      "RouteName": "KANGVAI TO BILIMORA",
      "Speed": "42"
    },
    ...
  ]
  ```
- *Field Semantics*:
  - The first stop element contains the real-time dynamic GPS coordinates (`CurrentLat`, `CurrentLong`), the instantaneous `Speed`, and `LastLocationCovered`.
  - All subsequent elements represent route stops with static scheduled distances (`Distance` in km), latitudes (`LocationLat`), longitudes (`LocationLong`), and estimated arrival times (`ETA`).

#### 2. Station-to-Station Timetable (`Page_GetSourceDestinationWiseBusList_V1`)
- **Transport**: `POST /TransistService/Page_GetSourceDestinationWiseBusList_V1`
- **Request Body**:
  ```json
  {
    "FromLocId": 470,
    "ToLocId": 462,
    "BusServiceTypeId": 0,
    "ScheduleDate": "2026-09-28",
    "JourneyTime": "00:00",
    "PageSize": 80,
    "PageNumber": 1
  }
  ```
- **Timeout Budget**: 25,000 ms (designated as a slow method; full corridor queries take 8–15 seconds upstream).
- **Response Structure**: Array of timetable items containing `TripId`, `RouteNo`, `RouteName`, `DepartureTime`, `ArrivalTimeAtBoarding`, `Duration`, `PlatformNo`, `BusServiceType`, `Fare`.

#### 3. Depot Departures Board (`Page_GetDepotWiseBusList`)
- **Transport**: `POST /TransistService/Page_GetDepotWiseBusList`
- **Request Body**:
  ```json
  {
    "LocationId": 470,
    "ScheduleDate": "2026-09-28",
    "JourneyTime": "00:00",
    "PageSize": 50,
    "PageNumber": 1,
    "IMEINo": "0",
    "Column1": "",
    "Column2": "",
    "Column3": ""
  }
  ```
- **Returns**: All scheduled and running departures from a specific depot station, including assigned vehicle registration numbers (`BusNo` / `VehicleNo`) and `TripId`.

#### 4. Legacy Endpoints (Status & Upstream Deprecation)
- `GetVehicleCurrentStatus_V1`: Previously returned GPS coordinates by plate name. **Currently blocked upstream with HTTP 403 Forbidden**. ST Tracker intercepts calls to this method and transparently redirects them to `GetBusTrackerDetails_V1` via the internal `plate-registry.mjs`.
- `VehicleMaster_V1`: Previously returned the entire active fleet dictionary (~8,500 rows). Currently blocked upstream (HTTP 403).

### 3.4. ASMX Envelopes & Response Parsing Quirks
1. **ASMX Envelope Unwrapping**: Upstream frequently returns JSON wrapped inside an XML string envelope:
   ```xml
   <?xml version="1.0" encoding="utf-8"?>
   <string xmlns="http://tempuri.org/">[{"LocationId":470,...}]</string>
   ```
   The `unwrap()` function in `server/upstream.mjs` uses regex delimiters `/^[\s\S]*?<string[^>]*>/` and `/<\/string>[\s\S]*$/` to extract the inner string before calling `JSON.parse()`.
2. **Text-Based Empty Results**: Upstream does not return an empty JSON array `[]` when no buses exist. It returns HTTP 200 with raw uppercase text strings:
   - `NO DATA FOUND`
   - `NO BUS AVAILABLE`
   - `NO DATA AVAILABLE`
   - `NO NEARBY STAIONS AVAILABLE` (with upstream's original misspelling of "STATIONS")
   - `NO RECORDS`
   Regex `EMPTY_ANSWERS` intercepts these strings and returns an empty array `[]` so commuter screens render a clean empty state rather than a 502 error banner.
3. **The "INVALID AUTHENTICATION." False Positive**:
   When queried for a bus that is currently parked, idle, or has finished its shift, `GetVehicleCurrentStatus_V1` returns the literal string `INVALID AUTHENTICATION.`.
   - *Architecture Rule*: This is intercepted exclusively for vehicle methods and mapped to HTTP 404 ("bus is not running"). If encountered on any other endpoint, it is treated as a genuine authentication failure.

---

## 4. Database Architecture & SQLite Internals (`.data/st-tracker.db`)

All persistent data is stored in a single SQLite 3 database located at `.data/st-tracker.db`, managed via Node 22's built-in `node:sqlite` (`DatabaseSync`).

### 4.1. SQLite Engine Pragmas
```sql
PRAGMA busy_timeout = 15000;      -- Wait up to 15s for locks before throwing SQLITE_BUSY
PRAGMA journal_mode = WAL;         -- Write-Ahead Logging allows concurrent readers and writer
PRAGMA synchronous = NORMAL;       -- Balances crash-safety with disk I/O performance
PRAGMA foreign_keys = ON;          -- Enforces cascading deletes (e.g., subscriptions -> alerts)
PRAGMA cache_size = -8000;         -- 8 MB in-memory page cache
PRAGMA mmap_size = 67108864;       -- 64 MB memory-mapped I/O
PRAGMA temp_store = MEMORY;        -- Temporary tables and indexes kept in RAM
PRAGMA wal_autocheckpoint = 1000;  -- Checkpoint WAL every 1,000 pages (~4 MB)
```

### 4.2. Complete Table Schemas & Index Definitions

#### 1. `active_plate_trips`
Maps physical bus number plates to their active daily trip identifier, route, and start time.
```sql
CREATE TABLE IF NOT EXISTS active_plate_trips (
  plate        TEXT PRIMARY KEY,           -- Normalized registration (e.g. "GJ18ZT2230")
  trip_id      TEXT NOT NULL,              -- Upstream numeric TripId (e.g. "129240247")
  start_time   TEXT NOT NULL DEFAULT '',   -- Initial scheduled departure (e.g. "06:15 AM")
  route_name   TEXT NOT NULL DEFAULT '',   -- Human-readable route (e.g. "KANGVAI TO BILIMORA")
  status       TEXT NOT NULL DEFAULT '',   -- Operational status ("Running", "Scheduled")
  bus_no       TEXT NOT NULL DEFAULT '',   -- Formatted plate (e.g. "GJ-18-ZT-2230")
  date         TEXT NOT NULL DEFAULT '',   -- Service date ("YYYY-MM-DD")
  at           INTEGER NOT NULL            -- Timestamp in epoch milliseconds
);
CREATE INDEX IF NOT EXISTS active_plate_trips_at ON active_plate_trips (at DESC);
```
- **Suffix Matching Logic**: When a commuter enters a 3 or 4-digit number (e.g., `2230`), `activePlateTrips.get(plate)` executes:
  ```sql
  SELECT * FROM active_plate_trips 
  WHERE plate = ? OR plate LIKE '%' || ? 
  ORDER BY at DESC LIMIT 1
  ```

#### 2. `live_dispatches`
Daily bus crew, conductor phone numbers, and depot dispatch metadata scraped from reservation SOAP feeds.
```sql
CREATE TABLE IF NOT EXISTS live_dispatches (
  plate       TEXT PRIMARY KEY,            -- Normalized plate ("GJ18ZT2230")
  plate_fmt   TEXT NOT NULL DEFAULT '',    -- Formatted display plate ("GJ-18-ZT-2230")
  phone       TEXT NOT NULL DEFAULT '',    -- Conductor mobile telephone number
  depot       TEXT NOT NULL DEFAULT '',    -- Originating depot name (e.g. "Bilimora")
  division    TEXT NOT NULL DEFAULT '',    -- Regional division name (e.g. "Valsad")
  class       TEXT NOT NULL DEFAULT '',    -- Service category ("GURJARNAGRI", "EXPRESS")
  start_place TEXT NOT NULL DEFAULT '',    -- Journey origin station
  end_place   TEXT NOT NULL DEFAULT '',    -- Journey destination station
  trip_code   TEXT NOT NULL DEFAULT '',    -- Operational dispatch trip code
  at          INTEGER NOT NULL             -- Epoch milliseconds of record insertion
);
CREATE INDEX IF NOT EXISTS live_dispatches_phone ON live_dispatches (phone) WHERE phone != '';
CREATE INDEX IF NOT EXISTS live_dispatches_depot ON live_dispatches (depot);
```

#### 3. `timetable_searches`
Persistent cache of station-to-station schedule lookups to reduce upstream load.
```sql
CREATE TABLE IF NOT EXISTS timetable_searches (
  id           INTEGER PRIMARY KEY,
  from_id      TEXT NOT NULL,              -- Origin station ID
  to_id        TEXT NOT NULL,              -- Destination station ID
  date         TEXT NOT NULL,              -- Service date ("YYYY-MM-DD")
  total_buses  INTEGER NOT NULL DEFAULT 0, -- Count of services found
  results_json TEXT NOT NULL DEFAULT '',   -- Compressed or full JSON results
  device       TEXT NOT NULL DEFAULT '',   -- Pseudonymous device UUID
  ip           TEXT NOT NULL DEFAULT '',   -- Truncated/masked IP
  at           INTEGER NOT NULL,           -- Epoch milliseconds
  day          TEXT NOT NULL               -- Date string for partition/sweep
);
CREATE INDEX IF NOT EXISTS timetable_searches_lookup ON timetable_searches (from_id, to_id, date);
CREATE INDEX IF NOT EXISTS timetable_searches_day ON timetable_searches (day);
```

#### 4. `stations` & `station_aliases`
Comprehensive station gazetteer mapping numeric IDs to Gujarati and English names.
```sql
CREATE TABLE IF NOT EXISTS stations (
  id       TEXT PRIMARY KEY,               -- Upstream station numeric ID as string
  name     TEXT NOT NULL,                  -- English title-cased name ("AHMEDABAD")
  name_gu  TEXT NOT NULL DEFAULT '',       -- Gujarati unicode name ("અમદાવાદ")
  seen_at  INTEGER NOT NULL                -- Epoch milliseconds last verified
);

CREATE TABLE IF NOT EXISTS station_aliases (
  name         TEXT PRIMARY KEY,           -- Search string or colloquial alias ("GITA MANDIR")
  name_gu      TEXT NOT NULL DEFAULT '',   -- Gujarati alias ("ગીતા મંદિર")
  station_id   TEXT NOT NULL,              -- Target station ID
  city_name    TEXT NOT NULL DEFAULT ''    -- Parent municipal entity
);
CREATE INDEX IF NOT EXISTS station_aliases_station_id ON station_aliases (station_id);
```

#### 5. `arrivals` (Empirical ETA Learning Engine)
Records observed clock times of buses passing stops to build real-world arrival distributions.
```sql
CREATE TABLE IF NOT EXISTS arrivals (
  id            INTEGER PRIMARY KEY,
  plate         TEXT NOT NULL,             -- Bus plate
  route         TEXT NOT NULL DEFAULT '',  -- Route name
  stop_name     TEXT NOT NULL,             -- Stop name
  service_day   TEXT NOT NULL,             -- "YYYY-MM-DD"
  arrived_min   INTEGER NOT NULL,          -- Clock minutes past midnight (0 - 1439)
  sched_min     INTEGER NOT NULL DEFAULT -1,
  observed_at   INTEGER NOT NULL           -- Epoch milliseconds
);
CREATE INDEX IF NOT EXISTS arrivals_lookup ON arrivals (route, stop_name);
CREATE UNIQUE INDEX IF NOT EXISTS arrivals_once ON arrivals (plate, service_day, stop_name, sched_min);
```

#### 6. `subscriptions` & `alerts` (Web Push Notifications)
```sql
CREATE TABLE IF NOT EXISTS subscriptions (
  id          INTEGER PRIMARY KEY,
  endpoint    TEXT NOT NULL UNIQUE,       -- Browser Web Push endpoint URL
  p256dh      TEXT NOT NULL,              -- Public key
  auth        TEXT NOT NULL,              -- Auth secret
  created_at  INTEGER NOT NULL,
  last_ok_at  INTEGER,
  failures    INTEGER NOT NULL DEFAULT 0  -- Incremented on 410 Gone / 404
);

CREATE TABLE IF NOT EXISTS alerts (
  id            INTEGER PRIMARY KEY,
  sub_id        INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  plate         TEXT NOT NULL,            -- Plate being monitored
  label         TEXT NOT NULL DEFAULT '', -- User label (e.g. "My Morning Bus")
  lat           REAL NOT NULL,            -- Target stop latitude
  lng           REAL NOT NULL,            -- Target stop longitude
  radius_km     REAL NOT NULL DEFAULT 1,  -- Geofence trigger radius (default 1.0 km)
  alert_type    TEXT NOT NULL DEFAULT 'approaching',
  was_near      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,         -- Auto-expiry timestamp
  fired_at      INTEGER                   -- Epoch milliseconds when alert delivered
);
CREATE INDEX IF NOT EXISTS alerts_pending ON alerts (plate) WHERE fired_at IS NULL;
```

#### 7. `reports` (Crowdsourced Commuter Intelligence)
```sql
CREATE TABLE IF NOT EXISTS reports (
  id            INTEGER PRIMARY KEY,
  plate         TEXT NOT NULL,            -- Targeted bus plate
  kind          TEXT NOT NULL,            -- "delay", "packed", "breakdown", "missing_stop"
  route         TEXT NOT NULL DEFAULT '',
  service_day   TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  reporter      TEXT NOT NULL             -- Salted SHA-256 hash of reporter IP (privacy-safe)
);
CREATE INDEX IF NOT EXISTS reports_recent ON reports (plate, created_at);
```

#### 8. `feedback` (Commuter Ratings & Suggestions)
```sql
CREATE TABLE IF NOT EXISTS feedback (
  id            INTEGER PRIMARY KEY,
  kind          TEXT NOT NULL,            -- "rating", "bug", "feature"
  rating        INTEGER,                  -- 1 to 5 stars
  message       TEXT NOT NULL DEFAULT '', -- Commuter text message (escaped)
  app_version   TEXT NOT NULL DEFAULT '', -- Client version string ("3.2.22")
  screen        TEXT NOT NULL DEFAULT '', -- Screen active when feedback submitted
  device        TEXT NOT NULL DEFAULT '', -- Resettable client UUID
  reporter      TEXT NOT NULL DEFAULT '', -- Salted hash
  screenshot    TEXT NOT NULL DEFAULT '', -- Associated filename in .data/feedback-screenshots/
  created_at    INTEGER NOT NULL,
  handled       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS feedback_recent ON feedback (created_at);
```

#### 9. `api_logs` (Inspection & Diagnostics)
```sql
CREATE TABLE IF NOT EXISTS api_logs (
  id           INTEGER PRIMARY KEY,
  type         TEXT NOT NULL DEFAULT 'client', -- "client_api", "upstream_json", "upstream_asmx"
  method       TEXT NOT NULL DEFAULT 'GET',
  endpoint     TEXT NOT NULL,
  status       INTEGER NOT NULL DEFAULT 200,
  duration_ms  REAL NOT NULL DEFAULT 0,
  ip           TEXT NOT NULL DEFAULT '',
  user_agent   TEXT NOT NULL DEFAULT '',
  req_body     TEXT NOT NULL DEFAULT '',
  res_body     TEXT NOT NULL DEFAULT '',
  at           INTEGER NOT NULL,
  day          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS api_logs_day ON api_logs (day, at DESC);
CREATE INDEX IF NOT EXISTS api_logs_endpoint ON api_logs (endpoint, status);
```

#### 10. `blocklist` (Security & Abuse Prevention)
```sql
CREATE TABLE IF NOT EXISTS blocklist (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL,              -- "ip" or "device"
  target      TEXT NOT NULL UNIQUE,       -- Target IP address or device UUID string
  reason      TEXT NOT NULL DEFAULT '',   -- Reason for ban
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS blocklist_target ON blocklist (target);
```

### 4.3. Automated Maintenance & Data Retention
`housekeeping()` in `server/proxy.mjs` runs on boot and every 6 hours thereafter:
- **`sessions` / `events`**: Retained for exactly 90 days in accordance with the published Privacy Policy.
- **`api_logs`**: Retained for 2 days (48 hours) to prevent disk saturation.
- **`bus_positions`**: Retained for 3 days.
- **`reports`**: Swept daily; resolved or expired reports purged.
- **`alerts`**: Fired or expired alerts older than 24 hours purged.

---

## 5. Server Subsystem Deep Dive (`server/`)

### 5.1. Continuous Background Vehicle Tracker (`server/tracker.mjs`)
- **Demand-Driven Lifecycle**: Does **not** poll the entire 8,500-bus fleet. Only buses currently open on a user's screen (`focused: true`, polled every 35s) or visible on an active route map (`focused: false`, polled every 60s) are polled.
- **Concurrency & Rate Capping**:
  - Maximum concurrent plates tracked: `TRACKER_MAX_PLATES = 50`.
  - Max concurrent upstream requests: `TRACKER_CONCURRENCY = 2`.
  - Inactivity Drop: Plates without user polling interest for > 3 minutes (`TRACKER_DROP_AFTER_MS = 180000`) are evicted from memory.
- **Persistence Across Restarts**: The active tracker state (plate entries and recent GPS fixes) is written to `.data/tracker.json` every 30 seconds. On deploy or restart, state is rehydrated immediately, preventing the loss of speed and breadcrumb history.
- **Geofence Alert Evaluation**: Every incoming GPS fix is compared against all unfired alerts in `db.alerts.pending(plate)` using `haversineKm()`. If `distance <= alert.radius_km`, Web Push payload is dispatched via `push.send()` and `alert.fired_at` is updated.

### 5.2. Routing & Caching Architecture (`server/proxy.mjs`)

#### Global Caching Rules & In-Flight Request Deduplication
- **In-Memory TTL Caching**: Keyed by endpoint and query parameters.
- **In-Flight Coalescing (`coalesce()` helper)**: If 50 riders search the Ahmedabad-to-Vadodara timetable simultaneously, only **one** request hits the upstream GSRTC server; the other 49 await the same Promise.

#### Complete REST API Route Reference

| Method | Path | Cache TTL | Description & Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | `0s` (no-store) | Process uptime, database integrity, memory RSS, and upstream health status. |
| `GET` | `/api/vehicle/:plate` | `20s` | Real-time vehicle location, route progress, speed, and history. Supports 4-digit suffix. |
| `GET` | `/api/timetable` | `1800s` (30m) | Station-to-station schedule. Query params: `from`, `to`, `date`. |
| `GET` | `/api/trip` | `20s` | Stop-by-stop live details for a `tripId`. |
| `GET` | `/api/depot/departures`| `60s` | Live board of departures from a depot ID (`depotId`). |
| `GET` | `/api/nearby` | `300s` (5m) | Nearest stations to coordinate (`lat`, `lng`). |
| `GET` | `/api/nearby/buses` | `20s` | Active buses passing within radius of coordinate. |
| `GET` | `/api/stations` | `86400s` (24h) | Autocomplete station list. Matches name and Gujarati script. |
| `GET` | `/api/plates` | `300s` (5m) | Active plate autocomplete dictionary. Merges active dispatches. |
| `GET` | `/api/fleet` | `3600s` (1h) | Depot-wise fleet inventory. |
| `GET` | `/api/conductor` | `300s` (5m) | Conductor phone lookup by `plate`, `tripId`, or `tripCode`. |
| `GET` | `/api/pnr/:pnr` | `60s` | Reservation inquiry by PNR number. Extracts passenger count, stations, and bus number. |
| `GET` | `/api/geometry` | `86400s` (24h) | High-resolution road coordinates for a route. |
| `GET` | `/api/status` | `0s` (no-store) | System uptime statistics, per-method health status, and live phone proxy health. |
| `GET` | `/api/push/key` | `86400s` | Returns VAPID public key for Web Push registration. |
| `POST`| `/api/push/subscribe` | None | Registers a new Web Push subscription and geofence alert. |
| `POST`| `/api/push/cancel` | None | Cancels an active geofence alert. |
| `POST`| `/api/report` | None | Submits crowd delay, occupancy, or breakdown report. |
| `POST`| `/api/feedback` | None | Submits user rating, feedback message, and optional screenshot. |
| `POST`| `/api/stat` | None | Logs anonymous commuter usage telemetry (view, search, route). |
| `POST`| `/api/internal/proxy/poll`| None | Phone proxy bridge long-poll listener (requires device auth). |
| `POST`| `/api/internal/proxy/result`| None | Phone proxy bridge result callback. |

### 5.3. Crew Directory & Dispatch Scraping (`server/conductors.mjs`)
- Continuously indexes live conductor mobile numbers from two sources:
  1. Reservation SOAP feed: `GetLiveTripCodeDetailsList` and `liveTripCodesList`.
  2. Commuter-submitted timetable queries and depot departure boards.
- Cleans and normalizes phone numbers (removes `+91`, prefixes, and whitespace).
- Persists valid entries into `db.live_dispatches`.

### 5.4. Station Gazetteer & Alias Engine (`server/gazetteer.mjs`)
- Preloaded with Gujarat municipal place data (`data/gujarat-gazetteer.json`).
- Resolves colloquial place names (e.g., "Geeta Mandir", "Nehrunagar", "Ranip") to official GSRTC station IDs (`470`, `462`, etc.).

---

## 6. Frontend Architecture & Client Engine (`web/`)

### 6.1. Build System & Module Graph
- **Zero Framework**: Written in clean, modern vanilla JavaScript (ES Modules). No React, Vue, or Angular overhead.
- **Bundler**: `esbuild` bundles `web/js/app.js` into a single high-performance file `web/bundle.js`.
  - Build command: `npm run build` (`esbuild web/js/app.js --bundle --outfile=web/bundle.js --minify`).
  - **Committed Build Artifact**: `web/bundle.js` is committed to git repository and precached by Service Worker (`web/sw.js`).
  - *Golden Rule*: Always edit source files in `web/js/`; never edit `bundle.js` directly.
- **Hash-Based Router (`web/js/app.js`)**:
  - `#track`: Vehicle tracking view (search by plate, live map, stop timeline).
  - `#routes`: Station-to-station schedule and timetable finder.
  - `#nearby`: Nearest stations radar and live passing bus locator.
  - `#trip`: Stop-by-stop route view for a specific `tripId`.
  - `#depot`: Depot departure and arrival board.
  - `#helpline`: Official GSRTC division and depot phone directory.
  - `#settings`: Language selector (EN/GU), theme toggle (Dark/Light), data management.
  - `#changelog`: Release history and system updates.

### 6.2. Strict Design System & Token Conventions
- **Zero Emojis Policy**: Emojis are strictly banned in the UI across all views, alerts, and sheets.
  - All icons are rendered via the SVG icon generator: `icon(name, className)` in `web/js/icons.js`.
- **Design Tokens (`web/styles.css`)**:
  - Color palette: Tokens `--bg`, `--surface`, `--surface-raised`, `--border`, `--text`, `--text-dim`, `--accent`, `--accent-soft`.
  - Spacing hierarchy: `--space-1` (4px), `--space-2` (8px), `--space-3` (12px), `--space-4` (16px), `--space-5` (24px).
  - Z-Index layers: Defined strictly via variables (`--z-map: 1`, `--z-sheet: 200`, `--z-toast: 500`, `--z-modal: 1000`).
- **Bilingual Internationalization (`web/js/i18n.js`)**:
  - Every user-facing string is rendered via `t('key', params)`.
  - English (`en`) and Gujarati (`gu`) dictionaries maintained with 100% key parity.
  - Parity is strictly enforced by CI via `npm run qa`.
  - Station names transliterated using `localName(en, gu)`.

### 6.3. Map Engine (`web/js/map.js` & `web/js/routemap.js`)
- Uses vendored Leaflet (`web/vendor/leaflet.js`) with CARTO Dark Matter and Voyager basemap tiles.
- **Container Size Bug Guard**: `map.js` validates `container.clientWidth > 0 && container.clientHeight > 0` before calling `flyTo()` or `fitBounds()`, preventing Leaflet `NaN` rendering crashes on hidden DOM tabs.
- Custom SVG bus markers with dynamic orientation arrows rotating according to computed compass bearing.

### 6.4. Offline Progressive Web App (`web/sw.js`)
- Precaches core app shell files: `SHELL_FILES = ['/', '/index.html', '/styles.css', '/bundle.js', '/vendor/leaflet.js', '/vendor/leaflet.css', '/manifest.json']`.
- Network-first strategy with cache fallback for `/api/stations`, `/api/servicetypes`, and `/api/plates`.
- Background Web Push event listener displaying system notifications for approaching buses.

---

## 7. Pure Mathematical Intelligence Engine (`web/js/insight.js`)

`web/js/insight.js` is a **pure, DOM-free mathematical module** shared conceptually between client and server. It derives actionable transit intelligence from raw, noisy GPS fixes and timetable ETA strings.

### 7.1. Geodetic Distance: The Haversine Formula
Calculates great-circle distance between two coordinates on the Earth sphere ($R = 6371\text{ km}$):

$$\Delta\text{lat} = (\text{lat}_2 - \text{lat}_1) \times \frac{\pi}{180}, \quad \Delta\text{lng} = (\text{lng}_2 - \text{lng}_1) \times \frac{\pi}{180}$$

$$a = \sin^2\left(\frac{\Delta\text{lat}}{2}\right) + \cos(\text{lat}_1 \times \frac{\pi}{180})\cos(\text{lat}_2 \times \frac{\pi}{180})\sin^2\left(\frac{\Delta\text{lng}}{2}\right)$$

$$d = 2 R \arcsin(\sqrt{a})$$

### 7.2. Compass Heading & Bearing Calculation
Computes the forward azimuth angle $\theta$ (in degrees, $0^\circ \le \theta < 360^\circ$) from previous coordinate $(lat_1, lng_1)$ to current coordinate $(lat_2, lng_2)$:

$$y = \sin(\Delta\text{lng}) \times \cos(\text{lat}_2)$$

$$x = \cos(\text{lat}_1)\sin(\text{lat}_2) - \sin(\text{lat}_1)\cos(\text{lat}_2)\cos(\Delta\text{lng})$$

$$\theta = \left(\text{atan2}(y, x) \times \frac{180}{\pi} + 360\right) \pmod{360}$$

- *Noise Filter*: A bearing is only recalculated if the bus has displaced by at least 35 meters ($d \ge 0.035\text{ km}$); otherwise, the previous stable bearing is preserved.

### 7.3. Robust Speed Smoothing & Anomaly Rejection
Consumer vehicle GPS feeds contain severe jitter, multipath reflection errors, and momentary dropouts:
1. Individual leg speed is calculated as $v_i = \frac{d_i}{\Delta t_i}$.
2. If $v_i > 110\text{ km/h}$, the fix is rejected as an impossible anomaly (GSRTC buses are governed to 80 km/h).
3. If $v_i < 8\text{ km/h}$, the bus is classified as stationary or in GPS jitter (e.g. tea break or traffic queue).
4. The smoothed speed is computed as the **median** of the last 6 valid leg calculations:
   - Median filtering guarantees that a single erroneous GPS spike cannot distort the displayed speed.
   - Confidence scoring: $\ge 4$ samples $\to$ `'good'`, $\ge 2$ samples $\to$ `'fair'`, $< 2$ samples $\to$ `'low'`.

### 7.4. Monotonic Midnight Schedule Transformation
GSRTC operates overnight intercity services (e.g., departures at 10:30 PM arriving at 4:30 AM). Raw 12-hour clock strings ("10:30 PM", "04:30 AM") convert to clock minutes past midnight (1350 and 270), appearing to move backwards in time.
- `normaliseStops()` maintains a running `dayOffset` initialized to 0:
  ```javascript
  if (previous != null && minutes + dayOffset < previous) {
    dayOffset += 1440; // Add 24 hours in minutes
  }
  minutes += dayOffset;
  ```
- This unwraps overnight schedules into a strictly monotonically increasing linear sequence, enabling accurate mathematical interpolation of delays and intermediate ETAs.

---

## 8. Post-Mortem: Recent Critical Defects & Resolutions

### 8.1. Bus 2230 (`GJ18ZT2230`) Tracking Failure
- **Symptom**: Commuters reported being unable to track bus `2230` on the Bilimora–Kangvai route. The app displayed "bus is not running".
- **Root Cause Investigation**:
  1. Commuters search using the 4-digit number `2230`.
  2. Database lookup in `active_plate_trips` used strict equality: `WHERE plate = ?`.
  3. The bus was registered under its official plate `GJ18ZT2230`. Strict equality failed to match `2230`.
  4. Upstream deprecated and 403-blocked the legacy `GetVehicleCurrentStatus_V1` method, requiring tracking via `GetBusTrackerDetails_V1(TripId)`.
  5. The bus had not yet been searched via timetable on that calendar day, so `active_plate_trips` had no entry for `2230`.
- **Engineering Fix Applied**:
  - Implemented suffix matching in `server/db.mjs` across `activePlateTrips.get`, `liveDispatches.get`, and `plate-registry.mjs`:
    ```sql
    WHERE plate = ? OR plate LIKE '%' || ? ORDER BY at DESC LIMIT 1
    ```
  - Added **On-Demand Depot Departure Fallback** in `server/proxy.mjs`:
    When a commuter searches for an unindexed plate, the server determines the home depot (e.g., Bilimora for `GJ-18-ZT-2230`), queries `Page_GetDepotWiseBusList`, harvests all running `tripId` mappings for that plate, records them into `active_plate_trips`, and immediately serves the live tracker.

### 8.2. Status Sheet "0 ms" Latency Bug
- **Symptom**: The System Status sheet on the client reported `0 ms` response latency for upstream API methods.
- **Root Cause Investigation**:
  In `server/upstream.mjs`, when synthetic fallback or cached status checks executed, `uptime.record(method, true, 0)` was called with a hardcoded `0` ms argument.
- **Engineering Fix Applied**:
  All execution paths in `server/upstream.mjs` were updated to capture a monotonic high-resolution start time (`const startedAt = Date.now()`) and pass the actual measured elapsed duration (`Date.now() - startedAt`) to `uptime.record()`.

---

## 9. Operations, Release Engineering & Runbook

### 9.1. Local Development Commands
```bash
npm install                     # Install dev dependencies (esbuild, undici)
npm start                       # Start local server at http://localhost:8787
npm run build                   # Bundle web/js/app.js -> web/bundle.js
npm test                        # Run full unit test suite (scripts/test-*.mjs)
npm run check                   # Complete pre-flight: build + syntax + tests + QA
npm run qa                      # Validate i18n parity, icon existence, shell cache
npm run smoke                   # Smoke test API routes (BASE=http://localhost:8787)
```

### 9.2. Production Release Protocol
Every production release must follow this exact sequence to prevent bundle drift or cache desynchronization:
1. **Bump Version Stamp**:
   ```bash
   npm run release <patch|minor|major>
   ```
   This script atomically synchronizes the version string across:
   - `package.json`
   - `web/js/version.js`
   - `web/sw.js` (`VERSION` constant)
   - Cache-busting query stamps (`?v=3.2.x`) in `web/index.html`, `web/404.html`, `web/privacy.html`
   - Version references in `CLAUDE.md` and `AGENTS.md`
2. **Verify Code Integrity & Generate Bundle**:
   ```bash
   npm run check
   ```
   *(Executes `npm run build`, verifies all imports, runs Node syntax checks, executes all 223 unit tests, and verifies i18n key parity).*
3. **Commit Build Artifacts**:
   ```bash
   git add web/bundle.js package.json web/sw.js web/index.html web/js/version.js CLAUDE.md AGENTS.md
   git commit -m "release: v3.2.x"
   git push origin main
   ```
4. **Deploy to Production VM**:
   ```bash
   npm run deploy
   ```
   *(Executes `scripts/redeploy.sh` via SSH: connects to `ubuntu@130.210.21.111`, performs `git pull origin main`, checks dependencies, executes `npm run build`, and signals PM2 with zero downtime).*
5. **Verify Live Deployment**:
   ```bash
   BASE=https://tracker.shivrajsinh.in npm run smoke
   ```

### 9.3. Production Environment Configuration (`.env`)
```ini
# Production Server Environment Variables
PORT=8787
NODE_ENV=production
TRUST_PROXY=1

# GSRTC Upstream Credentials (Reverse-Engineered)
GSRTC_HOST=https://gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management
GSRTC_API_USER=amnexiinfi9849
GSRTC_API_PASS=Infi#65899
GSRTC_TRANSIST_USER=amnexiinfi9849
GSRTC_TRANSIST_PASS=Infi#65899
GSRTC_AES_KEY=1tyu89rtuqeoptyklltyussq
GSRTC_AMNEX_AUTH=qwerrtyuio12345678

# Cloudflare Relay Configuration
GSRTC_RELAY_URL=https://gsrtc-relay.shivrajsinh.workers.dev
RELAY_SECRET=<SECURE_SHARED_RELAY_TOKEN>

# Residential Phone Proxy Bridge
PROXY_VIA_PHONE=1
PROXY_PHONE_ALIVE_MS=45000

# Continuous Tracker Tuning
TRACKER_ENABLED=1
TRACKER_MAX_PLATES=50
TRACKER_INTERVAL_MS=35000
TRACKER_IDLE_INTERVAL_MS=60000
TRACKER_CONCURRENCY=2
TRACKER_DROP_AFTER_MS=180000

# Web Push VAPID Keys
VAPID_PUBLIC_KEY=<VAPID_BASE64_PUBLIC>
VAPID_PRIVATE_KEY=<VAPID_BASE64_PRIVATE>
VAPID_SUBJECT=mailto:admin@shivrajsinh.in
```

---

## 10. Repository Directory Structure Reference

```
/Users/shivrajsinh/ST-Tracker/
├── .data/                          # SQLite database and persistent runtime caches
│   ├── st-tracker.db               # Primary SQLite database (WAL mode)
│   ├── tracker.json                # Persisted continuous tracking state
│   ├── integrity-token.json        # Cached Google Play Integrity JWT
│   └── feedback-screenshots/       # Commuter-uploaded feedback images
├── data/                           # Static reference datasets
│   ├── eta-model.json              # Statistical ETA segment corrections
│   └── gujarat-gazetteer.json      # Station coordinates and place names
├── kernelsu-module/                # Rooted phone bridge daemon files
│   ├── proxy.sh                    # Long-polling HTTP bridge daemon
│   ├── sync.sh                     # Play Integrity token extractor
│   ├── daemon.sh                   # Process supervisor on Android
│   └── watchdog.sh                 # Network liveness monitor
├── scripts/                        # Operational, test, and release utilities
│   ├── redeploy.sh                 # Production deployment script
│   ├── release.mjs                 # Synchronized atomic version bumper
│   ├── qa.mjs                      # Static analysis & i18n parity test
│   ├── smoke.mjs                   # API route smoke test suite
│   ├── test-insight.mjs            # Unit tests for pure math engine
│   └── nginx-realip.sh             # Nginx Cloudflare IP updater
├── server/                         # Backend Node.js server modules
│   ├── proxy.mjs                   # HTTP server, routing, rate limiting, caching
│   ├── upstream.mjs                # GSRTC API client, auth encryption, ASMX unwrap
│   ├── tracker.mjs                 # Background continuous vehicle polling loop
│   ├── db.mjs                      # SQLite database abstraction and queries
│   ├── phone-proxy.mjs             # Residential phone pull-tunnel bridge
│   ├── token-provider.mjs          # Play Integrity token manager & ADB bridge
│   ├── plate-registry.mjs          # Plate-to-trip resolution and suffix matching
│   ├── conductors.mjs              # Conductor crew phone directory
│   ├── gsrtc-soap.mjs              # SOAP client for reservation services
│   ├── push.mjs                    # Web Push notification dispatcher
│   ├── geometry.mjs                # Road polyline geometry & snapping
│   └── uptime.mjs                  # Per-method SLA and latency recorder
├── web/                            # Frontend PWA client assets
│   ├── bundle.js                   # Compiled, minified JS bundle (committed)
│   ├── index.html                  # Core application HTML shell
│   ├── styles.css                  # Design tokens, CSS variables, dark/light theme
│   ├── sw.js                       # Service worker & offline precaching
│   ├── manifest.json               # PWA installation manifest
│   ├── js/                         # Vanilla ES Module source code
│   │   ├── app.js                  # Shell initialization & hash routing
│   │   ├── track.js                # Live bus tracking screen & timeline
│   │   ├── routes.js               # Station timetable & search screen
│   │   ├── nearby.js               # Nearby stops and bus radar
│   │   ├── insight.js              # DOM-free math (speed, ETA, bearing)
│   │   ├── map.js                  # Leaflet map wrapper
│   │   ├── routemap.js             # Multi-bus corridor map
│   │   ├── i18n.js                 # English and Gujarati dictionaries
│   │   ├── icons.js                # Curated SVG icon definitions
│   │   ├── push.js                 # Client-side Web Push subscription
│   │   └── ui.js                   # DOM helpers, sanitization, and modal sheets
│   └── vendor/                     # Self-hosted 3rd-party assets (Leaflet)
└── worker/
    └── gsrtc-relay/                # Cloudflare Worker upstream relay
        ├── index.js                # Transparent pass-through worker
        └── wrangler.toml           # Cloudflare deployment config
```

---
*End of Technical Specification.*
