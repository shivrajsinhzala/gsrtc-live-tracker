#!/system/bin/sh
# Background polling daemon for ST Tracker Token Bridge
#
# Resilience model (why the outage of 2026-09-24 cannot recur):
#   1. Partial wakelock -> the CPU never fully suspends, so the `sleep` loop below advances in
#      real wall-clock time instead of freezing for hours under Doze (the original failure).
#   2. oom_score_adj -1000 -> the low-memory killer will not reap this process.
#   3. Proactive, remaining-life-based refresh -> we re-mint while ~75 min of token life is
#      still left, so even a slow mint or a brief stall never reaches expiry.
#   4. A hard FORCE_INTERVAL ceiling as a backstop if the server status check is unreachable.
# A separate watchdog.sh relaunches this daemon if it ever dies anyway.

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

acquire_wakelock
protect_self

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting token bridge daemon (wakelock held, oom-protected)..." >> "$LOG_FILE"

# Initial run on boot/start if needed
LAST_SYNC=0
[ -f "$LAST_SYNC_FILE" ] && LAST_SYNC=$(cat "$LAST_SYNC_FILE")
NOW=$(date +%s)
ELAPSED=$((NOW - LAST_SYNC))
if [ "$ELAPSED" -gt "$FORCE_INTERVAL" ] || [ "$LAST_SYNC" -eq 0 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Initial boot sync required (elapsed: ${ELAPSED}s)..." >> "$LOG_FILE"
    sh "${DIR}/sync.sh"
fi

while true; do
    sleep "$POLL_INTERVAL"

    # Re-assert protections every loop in case anything cleared them.
    acquire_wakelock

    NOW=$(date +%s)
    LAST_SYNC=0
    [ -f "$LAST_SYNC_FILE" ] && LAST_SYNC=$(cat "$LAST_SYNC_FILE")
    ELAPSED=$((NOW - LAST_SYNC))

    # Trigger 1 (primary): token is approaching expiry per the server's own clock.
    REMAIN=$(remaining_minutes)
    if [ -n "$REMAIN" ] && [ "$REMAIN" -lt "$REFRESH_MARGIN_MIN" ]; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Proactive refresh: ${REMAIN} min left (< ${REFRESH_MARGIN_MIN})..." >> "$LOG_FILE"
        sh "${DIR}/sync.sh"
        continue
    fi

    # Trigger 2 (backstop): hard ceiling since last successful mint, even if status was unreachable.
    if [ "$ELAPSED" -gt "$FORCE_INTERVAL" ]; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Backstop refresh due (${ELAPSED}s elapsed)..." >> "$LOG_FILE"
        sh "${DIR}/sync.sh"
        continue
    fi

    # Trigger 3 (on-demand): server explicitly asks (401 hit, or expiring soon).
    CHECK=$(/system/bin/curl -k -s -m 8 "${SERVER_URL}/api/token/needed" 2>/dev/null)
    if echo "$CHECK" | grep -q '"needed":true'; then
        REASON=$(echo "$CHECK" | grep -o '"reason":"[^"]*"' | cut -d'"' -f4)
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Server requested token (reason: ${REASON}). Syncing..." >> "$LOG_FILE"
        sh "${DIR}/sync.sh"
    fi
done
