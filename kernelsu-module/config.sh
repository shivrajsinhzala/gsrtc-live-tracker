#!/system/bin/sh
# Configuration for ST Tracker Token Bridge

# Target ST Tracker server URL
SERVER_URL="https://tracker.shivrajsinh.in"

# Admin password for /api/internal/token
ADMIN_PASSWORD="9925645826"

# Package name and preferences
APP_PKG="com.infiniumsolutionzgsrtc.myapplication"
PREFS_PATH="/data/data/${APP_PKG}/shared_prefs/GSRTC.xml"
TOKEN_KEY="C+DTwooa4b+0iU3wv4CV3g=="

# Mint cadence. Rather than refreshing on a fixed schedule (which the operator could fingerprint
# by its regular cadence), the daemon re-mints on a RANDOM interval between these bounds — so the
# token rotates every 5-10 minutes at unpredictable moments. The token itself lives ~180 min, so
# minting this often keeps it permanently fresh with a wide margin; the point is jitter, not need.
MINT_MIN_SEC=300       # 5 minutes
MINT_MAX_SEC=600       # 10 minutes

# Between mints the daemon still answers an explicit server request (401 hit) quickly, checking
# this often. Keep it well below MINT_MIN_SEC so on-demand refreshes are not delayed by the jitter.
POLL_INTERVAL=60

# Partial wakelock tag. The daemon holds this so the CPU cannot fully suspend under Doze —
# which was the outage cause: `sleep` in the loop froze for hours, so the refresh was missed
# and the token expired. This phone is dedicated tracker infrastructure (kept on power), so a
# continuous partial wakelock is the correct trade; it keeps the CPU, not the screen, awake.
WAKELOCK_TAG="st_token_bridge"

# Partial wakelock tag. The daemon holds this so the CPU cannot fully suspend under Doze —
# which was the outage cause: `sleep` in the loop froze for hours, so the refresh was missed
# and the token expired. This phone is dedicated tracker infrastructure (kept on power), so a
# continuous partial wakelock is the correct trade; it keeps the CPU, not the screen, awake.
WAKELOCK_TAG="st_token_bridge"

# Local on-demand HTTP trigger port (e.g. curl http://phone-ip:8789/sync)
HTTP_PORT=8789

# Module path & log file
MODDIR="/data/adb/modules/st-token-bridge"
LOG_FILE="${MODDIR}/bridge.log"
LAST_SYNC_FILE="${MODDIR}/last_sync"
STATUS_FILE="${MODDIR}/status.json"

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

# Exempt the GSRTC app from Doze/battery optimisation so minting is never throttled.
whitelist_app() {
    dumpsys deviceidle whitelist "+${APP_PKG}" >/dev/null 2>&1
    cmd appops set "${APP_PKG}" RUN_ANY_IN_BACKGROUND allow >/dev/null 2>&1
}

# Minutes of token life the server still reports, or empty on failure.
remaining_minutes() {
    /system/bin/curl -k -s -m 8 "${SERVER_URL}/api/token/status" 2>/dev/null \
        | grep -o '"remainingMinutes":[0-9]*' | cut -d: -f2
}
