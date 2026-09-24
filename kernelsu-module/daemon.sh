#!/system/bin/sh
# Background minting daemon for ST Tracker Token Bridge.
#
# Cadence: the token is re-minted on a RANDOM interval between MINT_MIN_SEC and MINT_MAX_SEC
# (5-10 min) so its rotation is unpredictable and cannot be fingerprinted by a fixed schedule.
# Between mints it still checks the server every POLL_INTERVAL and mints immediately on an
# explicit request (a 401 the server hit).
#
# Resilience (why the 2026-09-24 Doze outage cannot recur):
#   1. Partial wakelock -> the CPU never fully suspends, so the sleep loop advances in real time.
#   2. oom_score_adj -1000 -> the low-memory killer will not reap this process.
#   3. watchdog.sh relaunches this daemon within 60s if it ever dies anyway.

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

acquire_wakelock
protect_self

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Daemon up: jittered mint every ${MINT_MIN_SEC}-${MINT_MAX_SEC}s (wakelock held, oom-protected)." >> "$LOG_FILE"

# Random seconds in [MINT_MIN_SEC, MINT_MAX_SEC]. awk is always present via toybox/busybox and
# avoids relying on the shell's $RANDOM.
next_interval() {
    awk -v a="$MINT_MIN_SEC" -v b="$MINT_MAX_SEC" 'BEGIN { srand(); print int(a + rand() * (b - a + 1)) }'
}

do_sync() {
    acquire_wakelock
    if sh "${DIR}/sync.sh"; then
        NEXT=$(( $(date +%s) + $(next_interval) ))
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Next scheduled mint in $((NEXT - $(date +%s)))s." >> "$LOG_FILE"
    else
        NEXT=$(( $(date +%s) + 20 ))
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Mint failed, retrying in 20s..." >> "$LOG_FILE"
    fi
    rotate_log
}

# Mint once on startup so a freshly (re)launched daemon does not wait a full interval.
do_sync

while true; do
    sleep "$POLL_INTERVAL"
    acquire_wakelock

    # Ensure watchdog is always running
    if ! pgrep -f "${DIR}/watchdog.sh" >/dev/null 2>&1; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Daemon: watchdog down -> relaunching." >> "$LOG_FILE"
        nohup sh "${DIR}/watchdog.sh" >/dev/null 2>&1 &
    fi

    NOW=$(date +%s)

    # Jittered scheduled mint.
    if [ "$NOW" -ge "$NEXT" ]; then
        do_sync
        continue
    fi

    # On-demand: server explicitly asked (e.g. it hit a 401, or token is expiring soon).
    CHECK=$(/system/bin/curl -k -s -m 8 "${SERVER_URL}/api/token/needed" 2>/dev/null)
    if echo "$CHECK" | grep -q '"needed":true'; then
        REASON=$(echo "$CHECK" | grep -o '"reason":"[^"]*"' | cut -d'"' -f4)
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Server requested token (reason: ${REASON}). Minting..." >> "$LOG_FILE"
        do_sync
    fi
done
