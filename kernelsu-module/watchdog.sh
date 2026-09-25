#!/system/bin/sh
# Watchdog for ST Tracker Token Bridge.
# service.sh launches the daemon and listener once, at boot. If either is ever killed (OOM,
# a crash, a stray pkill), nothing restored it until the next reboot -- so this loop checks
# every WATCH_INTERVAL seconds and relaunches whatever is missing. It holds its own wakelock
# and OOM protection so the watchdog itself survives Doze and memory pressure.

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

WATCH_INTERVAL=60

acquire_wakelock
protect_self

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Watchdog started (interval ${WATCH_INTERVAL}s)." >> "$LOG_FILE"

while true; do
    sleep "$WATCH_INTERVAL"
    acquire_wakelock

    if ! pgrep -f "${DIR}/daemon.sh" >/dev/null 2>&1; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Watchdog: daemon down -> relaunching." >> "$LOG_FILE"
        nohup sh "${DIR}/daemon.sh" >/dev/null 2>&1 &
    fi

    if ! pgrep -f "${DIR}/listener.sh" >/dev/null 2>&1; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Watchdog: listener down -> relaunching." >> "$LOG_FILE"
        nohup sh "${DIR}/listener.sh" >/dev/null 2>&1 &
    fi

    if ! pgrep -f "${DIR}/proxy.sh" >/dev/null 2>&1; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Watchdog: proxy down -> relaunching." >> "$LOG_FILE"
        nohup sh "${DIR}/proxy.sh" >/dev/null 2>&1 &
    fi

    rotate_log
done
