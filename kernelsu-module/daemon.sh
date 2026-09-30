#!/system/bin/sh
# Background minting daemon for ST Tracker Token Bridge.
#
# Cadence: the token is re-minted and pushed on a FIXED MINT_INTERVAL_SEC (3 min) schedule.
# The upstream token lives ~20 min, so a push every 3 min keeps ~17 min of life on the server
# at all times. This is deliberately proactive -- the daemon never waits for the server to ask.
# The old reactive path (poll /api/token/needed, mint only on a 401 or near-expiry) was removed:
# minting is heavy (force-stop app -> relaunch SplashActivity -> poll), so firing it only once
# the token was already dying meant a Doze/busy moment could stop the fresh token reaching the
# server in time, and the app broke. A steady clock never hits that edge.
#
# Resilience (why the 2026-09-24 Doze outage cannot recur):
#   1. Partial wakelock -> the CPU never fully suspends, so the sleep loop advances in real time.
#   2. oom_score_adj -1000 -> the low-memory killer will not reap this process.
#   3. watchdog.sh relaunches this daemon within 60s if it ever dies anyway.

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

# A second daemon.sh running alongside the first doubles the Play Integrity mint rate (two
# force-stop/relaunch/poll cycles a minute instead of one) without anyone noticing, since both
# push valid tokens and the server sees nothing wrong. Found 2026-10-01 after a manual
# pause/resume left two running; mirrors the lock sync.sh already uses.
LOCK_FILE="${DIR}/.daemon.lock"
if [ -f "$LOCK_FILE" ]; then
    PID=$(cat "$LOCK_FILE" 2>/dev/null)
    if [ -n "$PID" ] && [ "$PID" != "$$" ] && kill -0 "$PID" 2>/dev/null; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Daemon: another instance (PID $PID) is already running. Exiting." >> "$LOG_FILE"
        exit 0
    fi
fi
echo "$$" > "$LOCK_FILE"
trap 'rm -f "$LOCK_FILE"' EXIT INT TERM

acquire_wakelock
protect_self

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Daemon up: minting every ${MINT_INTERVAL_SEC}s (wakelock held, oom-protected)." >> "$LOG_FILE"

do_sync() {
    acquire_wakelock
    if sh "${DIR}/sync.sh"; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Next scheduled mint in ${MINT_INTERVAL_SEC}s." >> "$LOG_FILE"
    else
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Mint failed, retrying next cycle." >> "$LOG_FILE"
    fi
    rotate_log
}

# Mint once on startup so a freshly (re)launched daemon does not wait a full interval.
do_sync

while true; do
    sleep "$MINT_INTERVAL_SEC"
    acquire_wakelock
    check_battery

    # Ensure watchdog is always running.
    if ! pgrep -f "${DIR}/watchdog.sh" >/dev/null 2>&1; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Daemon: watchdog down -> relaunching." >> "$LOG_FILE"
        nohup sh "${DIR}/watchdog.sh" >/dev/null 2>&1 &
    fi

    do_sync
done
