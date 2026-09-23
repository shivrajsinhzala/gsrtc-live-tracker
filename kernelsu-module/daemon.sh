#!/system/bin/sh
# Background polling daemon for ST Tracker Token Bridge

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting token bridge daemon..." >> "$LOG_FILE"

# Initial run on boot/start if needed
LAST_SYNC=0
if [ -f "$LAST_SYNC_FILE" ]; then
    LAST_SYNC=$(cat "$LAST_SYNC_FILE")
fi

NOW=$(date +%s)
ELAPSED=$((NOW - LAST_SYNC))
if [ "$ELAPSED" -gt "$FORCE_INTERVAL" ] || [ "$LAST_SYNC" -eq 0 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Initial boot sync required (elapsed: ${ELAPSED}s)..." >> "$LOG_FILE"
    sh "${DIR}/sync.sh"
fi

while true; do
    sleep "$POLL_INTERVAL"

    NOW=$(date +%s)
    LAST_SYNC=0
    if [ -f "$LAST_SYNC_FILE" ]; then
        LAST_SYNC=$(cat "$LAST_SYNC_FILE")
    fi
    ELAPSED=$((NOW - LAST_SYNC))

    # Condition 1: Exceeded 2.5 hours since last token minting
    if [ "$ELAPSED" -gt "$FORCE_INTERVAL" ]; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Periodic refresh due (${ELAPSED}s elapsed)..." >> "$LOG_FILE"
        sh "${DIR}/sync.sh"
        continue
    fi

    # Condition 2: Server asks for token on-demand (e.g. 401 encountered or expiring soon)
    CHECK=$(/system/bin/curl -k -s -m 8 "${SERVER_URL}/api/token/needed" 2>/dev/null)
    if echo "$CHECK" | grep -q '"needed":true'; then
        REASON=$(echo "$CHECK" | grep -o '"reason":"[^"]*"' | cut -d'"' -f4)
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Server requested token (reason: ${REASON}). Syncing..." >> "$LOG_FILE"
        sh "${DIR}/sync.sh"
    fi
done
