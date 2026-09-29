#!/system/bin/sh
# Configuration for ST Tracker Token Bridge

# Target ST Tracker server URL
SERVER_URL="https://tracker.shivrajsinh.in"

# Admin password for /api/internal/token
# ADMIN_PASSWORD is deliberately NOT stored here (this file is committed). It lives in
# secrets.sh next to this file, which is git-ignored; see secrets.sh.example.
_SECRETS="$(dirname "${BASH_SOURCE:-$0}")/secrets.sh"
[ -f "$_SECRETS" ] || _SECRETS="/data/adb/modules/st-token-bridge/secrets.sh"
[ -f "$_SECRETS" ] && . "$_SECRETS"

# Package name and preferences
APP_PKG="com.infiniumsolutionzgsrtc.myapplication"
PREFS_PATH="/data/data/${APP_PKG}/shared_prefs/GSRTC.xml"
TOKEN_KEY="C+DTwooa4b+0iU3wv4CV3g=="

# Mint cadence. Upstream token expires in ~20 minutes. We re-mint and push on a FIXED
# 3-minute schedule so the server always has ~17 minutes of active token life remaining
# and never has to ask for one. A steady proactive push is far more robust than the old
# reactive model, where the phone only minted once the server was already failing (a 401
# or a near-dead token) and a Doze/busy moment could stop the fresh token from arriving
# in time -- which is what broke the app.
MINT_INTERVAL_SEC=180  # 3 minutes, fixed

# Fingerprint-refresh backoff. Every failed cycle used to kill Google Play Services and re-roll
# the spoofed fingerprint, every 3 minutes, for as long as minting kept failing (on 2026-09-29 it
# cycled through ten different Pixel profiles in an hour while the real cause was a revoked
# attestation keybox that no fingerprint can fix). After REFRESH_BACKOFF_AFTER failed cycles in a
# row a refresh is attempted at most every REFRESH_MIN_GAP_SEC; a plain mint is still tried every
# cycle, so recovery is noticed within one interval of a valid keybox being installed.
REFRESH_BACKOFF_AFTER=3
REFRESH_MIN_GAP_SEC=900

# Partial wakelock tag. The daemon holds this so the CPU cannot fully suspend under Doze.
WAKELOCK_TAG="st_token_bridge"

# Local on-demand HTTP trigger port (e.g. curl http://phone-ip:8789/sync)
HTTP_PORT=8789

# --- Residential-egress proxy (proxy.sh) ----------------------------------------------------
# This phone long-polls the server for upstream jobs and runs them from its mobile IP, which the
# operator's edge lets through (the datacenter server is blocked). PROXY_WAIT_MS is how long the
# server holds each long-poll; PROXY_POLL_TIMEOUT must exceed it. PROXY_JOB_TIMEOUT bounds a single
# upstream call (timetable queries are the slow ones).
PROXY_POLL_MAX=4          # jobs pulled per cycle (kept small so sequential execution stays under
                          # the server's 9s per-job timeout for live vehicle polls)
PROXY_WAIT_MS=25000       # server long-poll hold (ms)
PROXY_POLL_TIMEOUT=35     # curl timeout for the poll itself (s) — must be > PROXY_WAIT_MS
PROXY_JOB_TIMEOUT=28      # curl timeout for one upstream job (s)
PROXY_WORKERS=2           # concurrent long-polling workers (ensures zero dispatch latency)

# Hardware charging limit to protect battery health when plugged in 24/7 (0 = off, 1 = on)
ENABLE_CHARGE_LIMIT=1

# Module path & log file
MODDIR="/data/adb/modules/st-token-bridge"
LOG_FILE="${MODDIR}/bridge.log"
LAST_SYNC_FILE="${MODDIR}/last_sync"
STATUS_FILE="${MODDIR}/status.json"
FAIL_COUNT_FILE="${MODDIR}/fail_count"
BATT_ALERT_FILE="${MODDIR}/batt_alerted"

# --- Alerting -------------------------------------------------------------------------------
# Problems the phone can still see (repeated mint/push failures, low battery) are Web-Pushed to
# the owner via the server. Problems the phone CANNOT report (it being off/offline) are caught by
# the server's own dead-man's switch, so both directions are covered.

# Alert after this many consecutive failed sync cycles (~3 min each), then re-alert every N more.
FAIL_ALERT_AT=2
FAIL_ALERT_EVERY=5

# Warn when the phone drops to/below this battery % while NOT charging (it should stay plugged in).
BATTERY_MIN_PCT=25

# ------------------------------------------------------------------ helpers

# Hold a partial wakelock so the CPU stays up and shell `sleep` advances in real time.
# Safe to call repeatedly (the kernel dedupes by tag).
acquire_wakelock() {
    [ -w /sys/power/wake_lock ] && echo "$WAKELOCK_TAG" > /sys/power/wake_lock 2>/dev/null
}
release_wakelock() {
    [ -w /sys/power/wake_unlock ] && echo "$WAKELOCK_TAG" > /sys/power/wake_unlock 2>/dev/null
}

# Make the calling process unkillable by Android's low-memory killer.
protect_self() {
    echo -1000 > "/proc/$$/oom_score_adj" 2>/dev/null
}

# Exempt the GSRTC app and Play Services from Doze/battery optimisation and background restrictions.
whitelist_app() {
    dumpsys deviceidle disable >/dev/null 2>&1
    dumpsys deviceidle whitelist "+${APP_PKG}" >/dev/null 2>&1
    dumpsys deviceidle whitelist "+com.google.android.gms" >/dev/null 2>&1
    cmd appops set "${APP_PKG}" RUN_ANY_IN_BACKGROUND allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" RUN_IN_BACKGROUND allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" WAKE_LOCK allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" AUTO_START allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" 10021 allow >/dev/null 2>&1
    svc power stayon true >/dev/null 2>&1
}

# Minutes of token life the server still reports, or empty on failure.
remaining_minutes() {
    /system/bin/curl -k -s -m 8 "${SERVER_URL}/api/token/status" 2>/dev/null \
        | grep -o '"remainingMinutes":[0-9]*' | cut -d: -f2
}

# Ask the server to Web-Push an alert to the owner's phone. $1 = title, $2 = body.
# Best-effort: if the phone is offline this simply fails and the server's dead-man's switch is
# what tells the owner instead.
notify_owner() {
    /system/bin/curl -k -s -m 10 -X POST "${SERVER_URL}/api/internal/alert" \
        -H "content-type: application/json" \
        -H "x-admin-password: ${ADMIN_PASSWORD}" \
        -d "{\"title\":\"$1\",\"body\":\"$2\"}" >/dev/null 2>&1
}

# Battery watch: warn once when the phone is running low on battery and NOT charging, and clear
# the latch when it is charging again so the next low event can alert afresh.
check_battery() {
    local pct status
    pct=$(dumpsys battery 2>/dev/null | grep -i "level:" | head -1 | grep -o '[0-9]*')
    status=$(dumpsys battery 2>/dev/null | grep -i "status:" | head -1 | grep -o '[0-9]*')
    [ -z "$pct" ] && return 0
    # BatteryManager status: 2 = charging, 5 = full. Anything else = running on battery.
    if [ "$pct" -le "$BATTERY_MIN_PCT" ] && [ "$status" != "2" ] && [ "$status" != "5" ]; then
        if [ ! -f "$BATT_ALERT_FILE" ]; then
            notify_owner "ST Tracker phone battery low (${pct}%)" \
                "The minting phone is on battery at ${pct}% and will die if not charged. Plug it in."
            date +%s > "$BATT_ALERT_FILE"
        fi
    else
        rm -f "$BATT_ALERT_FILE" 2>/dev/null
    fi
}

# Keep bridge.log bounded under 500KB so it never fills internal storage.
rotate_log() {
    if [ -f "$LOG_FILE" ]; then
        local size=$(wc -c < "$LOG_FILE" 2>/dev/null || echo 0)
        if [ "$size" -gt 500000 ]; then
            tail -n 500 "$LOG_FILE" > "${LOG_FILE}.tmp" 2>/dev/null && mv "${LOG_FILE}.tmp" "$LOG_FILE" 2>/dev/null
        fi
    fi
}
