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

# Mint cadence. Upstream token expires in ~20 minutes. We re-mint and push on a FIXED
# 3-minute schedule so the server always has ~17 minutes of active token life remaining
# and never has to ask for one. A steady proactive push is far more robust than the old
# reactive model, where the phone only minted once the server was already failing (a 401
# or a near-dead token) and a Doze/busy moment could stop the fresh token from arriving
# in time -- which is what broke the app.
MINT_INTERVAL_SEC=180  # 3 minutes, fixed

# Partial wakelock tag. The daemon holds this so the CPU cannot fully suspend under Doze.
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

# Exempt the GSRTC app from Doze/battery optimisation and background restrictions.
whitelist_app() {
    dumpsys deviceidle whitelist "+${APP_PKG}" >/dev/null 2>&1
    cmd appops set "${APP_PKG}" RUN_ANY_IN_BACKGROUND allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" RUN_IN_BACKGROUND allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" WAKE_LOCK allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" AUTO_START allow >/dev/null 2>&1
    cmd appops set "${APP_PKG}" 10021 allow >/dev/null 2>&1
}

# Minutes of token life the server still reports, or empty on failure.
remaining_minutes() {
    /system/bin/curl -k -s -m 8 "${SERVER_URL}/api/token/status" 2>/dev/null \
        | grep -o '"remainingMinutes":[0-9]*' | cut -d: -f2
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
