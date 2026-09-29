#!/system/bin/sh
# KernelSU Late-Start Service Script
# Executed automatically by KernelSU on Android boot

MODDIR="$(cd "$(dirname "$0")" && pwd)"
. "${MODDIR}/config.sh"

# If booting, wait until boot completed and network ready
if [ "$(getprop sys.boot_completed)" != "1" ]; then
    until [ "$(getprop sys.boot_completed)" = "1" ]; do
        sleep 2
    done
    sleep 10
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] KernelSU ST Tracker Bridge service initializing..." >> "$LOG_FILE"

# Make helper scripts executable
chmod 755 "${MODDIR}"/*.sh
# The blanket chmod above would leave the bridge secret world-readable; tighten it again.
[ -f "${MODDIR}/secrets.sh" ] && chmod 600 "${MODDIR}/secrets.sh"

# Hold a partial wakelock immediately and exempt the GSRTC app from Doze so the very first
# refresh window (before the daemon settles) is already protected.
acquire_wakelock
whitelist_app

# Hardware battery charge protection: prevents battery swelling when phone is plugged in 24/7
if [ "${ENABLE_CHARGE_LIMIT:-1}" = "1" ] && [ -w /sys/class/power_supply/battery/charge_control_limit ]; then
    echo 8 > /sys/class/power_supply/battery/charge_control_limit 2>/dev/null
fi

# Symlink CLI command st-sync if possible
if [ -d "/data/adb/ksu/bin" ]; then
    ln -sf "${MODDIR}/sync.sh" "/data/adb/ksu/bin/st-sync"
fi

# Kill any existing background instances to avoid duplicates
pkill -f "${MODDIR}/watchdog.sh" 2>/dev/null
pkill -f "${MODDIR}/daemon.sh" 2>/dev/null
pkill -f "${MODDIR}/listener.sh" 2>/dev/null
pkill -f "${MODDIR}/proxy.sh" 2>/dev/null

# Launch daemon (periodic + demand sync)
nohup sh "${MODDIR}/daemon.sh" >/dev/null 2>&1 &

# Launch local HTTP on-demand listener on port 8789
nohup sh "${MODDIR}/listener.sh" >/dev/null 2>&1 &

# Launch the residential-egress proxy loop (runs the server's upstream jobs from this phone's IP).
nohup sh "${MODDIR}/proxy.sh" >/dev/null 2>&1 &

# Launch the watchdog that relaunches any of the above if they ever die.
nohup sh "${MODDIR}/watchdog.sh" >/dev/null 2>&1 &

echo "[$(date '+%Y-%m-%d %H:%M:%S')] KernelSU ST Tracker Bridge service running (daemon + listener + proxy + watchdog)." >> "$LOG_FILE"
