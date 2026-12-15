#!/system/bin/sh
# Mint fresh Play Integrity token and sync to ST Tracker production server

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

VERBOSE=0
RECOVER_MODE=0
for arg in "$@"; do
    case "$arg" in
        --verbose|-v|--interactive) VERBOSE=1 ;;
        --recover|--force-fingerprint) RECOVER_MODE=1 ;;
    esac
done

log() {
    local msg="[$(date '+%Y-%m-%d %H:%M:%S')] $1"
    echo "$msg" >> "$LOG_FILE"
    if [ "$VERBOSE" -eq 1 ]; then
        echo "$1"
    fi
}

# Count consecutive failures across runs (this script is re-invoked fresh each cycle) and Web-Push
# the owner once we've failed FAIL_ALERT_AT times in a row, then every FAIL_ALERT_EVERY after that.
record_fail() {
    local reason="$1" n=0
    [ -f "$FAIL_COUNT_FILE" ] && n=$(cat "$FAIL_COUNT_FILE" 2>/dev/null || echo 0)
    n=$((n + 1))
    echo "$n" > "$FAIL_COUNT_FILE"
    if [ "$n" -eq "$FAIL_ALERT_AT" ] || { [ "$n" -gt "$FAIL_ALERT_AT" ] && [ $(( (n - FAIL_ALERT_AT) % FAIL_ALERT_EVERY )) -eq 0 ]; }; then
        notify_owner "ST Tracker: token minting failing" \
            "The phone has failed to ${reason} ${n} times in a row. Live tracking will break soon — check the phone."
    fi
}

record_ok() {
    local was=0
    [ -f "$FAIL_COUNT_FILE" ] && was=$(cat "$FAIL_COUNT_FILE" 2>/dev/null || echo 0)
    echo 0 > "$FAIL_COUNT_FILE"
    if [ "$was" -ge "$FAIL_ALERT_AT" ]; then
        notify_owner "ST Tracker: minting recovered" \
            "The phone is delivering tokens again after ${was} failed tr$( [ "$was" -eq 1 ] && echo y || echo ies )."
    fi
}

# Check and log current device Play Integrity profile and diagnostics
check_device_integrity() {
    log "--- Checking Device Play Integrity Status ---"
    local pif_file="/data/adb/modules/playintegrityfix/custom.pif.prop"
    if [ -f "$pif_file" ]; then
        local model=$(grep '^MODEL=' "$pif_file" 2>/dev/null | cut -d= -f2)
        local fp=$(grep '^FINGERPRINT=' "$pif_file" 2>/dev/null | cut -d= -f2)
        local sec=$(grep '^SECURITY_PATCH=' "$pif_file" 2>/dev/null | cut -d= -f2)
        local expiry=$(grep '# Estimated Expiry:' "$pif_file" 2>/dev/null | sed 's/.*: //')
        log "Current PIF profile: ${model:-Unknown} (${fp:-None})"
        [ -n "$expiry" ] && log "PIF Estimated expiry: ${expiry}, security patch: ${sec}"
    else
        log "Warning: /data/adb/modules/playintegrityfix/custom.pif.prop not found."
    fi

    local err_line=$(logcat -d -t 60 -s Finsky PlayIntegrity Integrity 2>/dev/null | grep -iE 'error|failed|integrity|attest' | tail -n 2)
    if [ -n "$err_line" ]; then
        log "Recent Play Integrity log: ${err_line}"
    fi
}

# Fetch fresh fingerprint from Integrity Box and restart Google Play services
refresh_integrity_fingerprint() {
    log "=== Triggering Integrity Box Fingerprint Refresh ==="
    local ib_dir="/data/adb/modules/playintegrityfix"
    local refreshed=0

    # 1. Execute action.sh if present (runs osm0sis.sh, tricky_store updates, patch sync)
    if [ -f "${ib_dir}/action.sh" ]; then
        log "Running Integrity Box action.sh..."
        sh "${ib_dir}/action.sh" >/dev/null 2>&1
        [ $? -eq 0 ] && refreshed=1
    fi

    # 2. Fallback to osm0sis.sh directly to pull a fresh Pixel Canary/Beta fingerprint
    if [ "$refreshed" -eq 0 ] && [ -f "${ib_dir}/osm0sis.sh" ]; then
        log "Running Integrity Box osm0sis.sh directly..."
        sh "${ib_dir}/osm0sis.sh" >/dev/null 2>&1
        [ $? -eq 0 ] && refreshed=1
    fi

    # 3. Always force-kill Google services to reload new injected fingerprint properties
    log "Restarting Google Play Services and Play Store..."
    pkill -9 -f com.google.android.gms.unstable 2>/dev/null
    pkill -9 -f com.google.android.gms 2>/dev/null
    pkill -9 -f com.android.vending 2>/dev/null
    sleep 3

    if [ -f "${ib_dir}/custom.pif.prop" ]; then
        sed -i 's/^spoofApps=.*/spoofApps=1/' "${ib_dir}/custom.pif.prop" 2>/dev/null
        local new_model=$(grep '^MODEL=' "${ib_dir}/custom.pif.prop" 2>/dev/null | cut -d= -f2)
        local new_fp=$(grep '^FINGERPRINT=' "${ib_dir}/custom.pif.prop" 2>/dev/null | cut -d= -f2)
        log "Applied new fingerprint from Integrity Box: ${new_model} (${new_fp})"
    else
        log "Warning: custom.pif.prop not found after refresh attempt."
    fi
}

# Headless VirtualDisplay lifecycle so SplashActivity runs off-screen and never steals Display 0
VD_PID=""
VD_ID=""
VD_OUT="${DIR}/.vdisplay.out"

stop_vdisplay() {
    if [ -n "$VD_PID" ]; then
        kill "$VD_PID" 2>/dev/null
        wait "$VD_PID" 2>/dev/null
        VD_PID=""
    fi
    VD_ID=""
    rm -f "$VD_OUT" 2>/dev/null
}

start_vdisplay() {
    local hold_sec="${1:-25}"
    local vd_dex="${DIR}/vdisplay.dex"
    stop_vdisplay
    [ -f "$vd_dex" ] || return 1

    CLASSPATH="$vd_dex" app_process / VirtualDisplayHost "$hold_sec" > "$VD_OUT" 2>&1 &
    VD_PID=$!

    local i
    for i in $(seq 1 30); do
        VD_ID=$(grep '^DISPLAY_ID=' "$VD_OUT" 2>/dev/null | head -n 1 | cut -d= -f2 | tr -d '\r\n ')
        if [ -n "$VD_ID" ]; then
            return 0
        fi
        kill -0 "$VD_PID" 2>/dev/null || break
        usleep 100000
    done

    stop_vdisplay
    return 1
}

# Attempt single token minting cycle via SplashActivity and exchange.dex
mint_token() {
    local timeout="${1:-15}"
    local play_key="K79vOpygqEhdYCjTtcK68UxlXozBFODyoGqGuO7DjOM="
    local dex_file="${DIR}/exchange.dex"

    # 1. Clear previous tokens to force fresh Play Integrity generation
    sed -i "/${TOKEN_KEY}/d" "$PREFS_PATH" 2>/dev/null
    sed -i "/${play_key}/d" "$PREFS_PATH" 2>/dev/null
    am force-stop "$APP_PKG" 2>/dev/null
    sleep 1

    # Ensure device idle / Doze is disabled without touching the physical display
    dumpsys deviceidle disable >/dev/null 2>&1

    # 2. Launch SplashActivity on a headless off-screen VirtualDisplay so the user's
    #    screen, lock state, and foreground app on Display 0 are never interrupted.
    if start_vdisplay $((timeout + 8)); then
        log "Triggering SplashActivity on headless VirtualDisplay ${VD_ID} (timeout: ${timeout}s)..."
        # 0x10810000 = NEW_TASK | EXCLUDE_FROM_RECENTS | NO_ANIMATION
        am start --display "$VD_ID" -f 0x10810000 -n "${APP_PKG}/.activites.SplashActivity" >/dev/null 2>&1
    else
        log "Warning: VirtualDisplay unavailable; falling back to Display 0 (timeout: ${timeout}s)..."
        input keyevent KEYCODE_WAKEUP >/dev/null 2>&1
        wm dismiss-keyguard >/dev/null 2>&1
        input keyevent 82 >/dev/null 2>&1
        am start -f 0x10810000 -n "${APP_PKG}/.activites.SplashActivity" >/dev/null 2>&1
    fi

    # 3. Intercept Play Integrity token before Volley sends unauthenticated request
    MINTED=0
    for i in $(seq 1 $((timeout * 20))); do
        if grep -q "name=\"${play_key}\"" "$PREFS_PATH" 2>/dev/null; then
            local pid=$(pidof "$APP_PKG")
            [ -n "$pid" ] && kill -9 $pid 2>/dev/null
            MINTED=1
            log "Play Integrity token captured in ~${i}x50ms"
            break
        fi
        usleep 50000
    done

    stop_vdisplay

    if [ "$MINTED" -ne 1 ]; then
        am force-stop "$APP_PKG" 2>/dev/null
        log "Failed: Token was not minted within timeout."
        return 1
    fi

    # 4. Exchange Play Integrity token for official GSRTC JWT session token via exchange.dex
    local android_id=$(settings get secure android_id 2>/dev/null || echo "b5f73259295a8484")
    log "Exchanging Play Integrity token with X-Android-Id: ${android_id}..."
    local raw_jwt=$(CLASSPATH="${dex_file}" app_process / GsrtcSessionExchange "$android_id" "$PREFS_PATH" 2>/dev/null)

    CIPHER=$(grep "name=\"${TOKEN_KEY}\"" "$PREFS_PATH" 2>/dev/null | sed "s/.*<string[^>]*>//;s/<\/string>.*//" | tr -d "\r\n ")
    if [ -n "$CIPHER" ] && [ "${#CIPHER}" -gt 100 ]; then
        log "Token exchange SUCCESS! Encrypted JWT saved to preferences (length: ${#CIPHER})"
        return 0
    else
        log "Token exchange failed: exchange.dex returned: ${raw_jwt}"
        return 1
    fi
}

LOCK_FILE="${DIR}/.sync.lock"
# A full cycle is two mint attempts (15s + 18s), a possible fingerprint refresh, and the push, so
# it can legitimately run well past a minute. Only a lock older than this is treated as wedged.
LOCK_STALE_SEC=240
if [ -f "$LOCK_FILE" ]; then
    PID=$(cat "$LOCK_FILE" 2>/dev/null)
    if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
        LOCK_AGE=$(( $(date +%s) - $(stat -c %Y "$LOCK_FILE" 2>/dev/null || date +%s) ))
        if [ "$LOCK_AGE" -lt "$LOCK_STALE_SEC" ]; then
            [ "$VERBOSE" -eq 1 ] && echo "Sync already running (PID $PID, ${LOCK_AGE}s old). Skipping."
            exit 0
        fi
        # PIDs get recycled: only kill it if it really is a sync.sh, never some unrelated process.
        if tr '\0' ' ' < "/proc/${PID}/cmdline" 2>/dev/null | grep -q 'sync\.sh'; then
            log "Warning: Stale lock detected (PID $PID, ${LOCK_AGE}s old). Overriding."
            kill -9 "$PID" 2>/dev/null
        else
            log "Lock PID $PID is not a sync.sh process (recycled PID); ignoring stale lock."
        fi
    fi
fi
echo "$$" > "$LOCK_FILE"
trap 'stop_vdisplay; rm -f "$LOCK_FILE"' EXIT INT TERM

acquire_wakelock
rotate_log
log "=== Starting token refresh cycle ==="

if [ ! -f "$PREFS_PATH" ]; then
    log "GSRTC app preferences not found at $PREFS_PATH. Initializing in background..."
    dumpsys deviceidle disable >/dev/null 2>&1
    if start_vdisplay 10; then
        am start --display "$VD_ID" -f 0x10810000 -n "${APP_PKG}/.activites.SplashActivity" >/dev/null 2>&1
        sleep 3
        am force-stop "$APP_PKG" 2>/dev/null
        stop_vdisplay
    else
        am start -f 0x10810000 -n "${APP_PKG}/.activites.SplashActivity" >/dev/null 2>&1
        sleep 3
        am force-stop "$APP_PKG" 2>/dev/null
    fi
fi

if [ ! -f "$PREFS_PATH" ]; then
    log "Error: GSRTC app preferences not found at $PREFS_PATH"
    record_fail "find the app's prefs"
    exit 1
fi

# Manual recovery requested
if [ "$RECOVER_MODE" -eq 1 ]; then
    log "Manual recovery flag active."
    check_device_integrity
    refresh_integrity_fingerprint
fi

# First minting attempt
if ! mint_token 15; then
    log "Failed: Token was not minted within timeout. Play Integrity check may have failed or fingerprint blocked."

    _fails=0; [ -f "$FAIL_COUNT_FILE" ] && _fails=$(cat "$FAIL_COUNT_FILE" 2>/dev/null)
    _last=0;  [ -f "${MODDIR}/last_refresh" ] && _last=$(cat "${MODDIR}/last_refresh" 2>/dev/null)
    case "$_fails" in ''|*[!0-9]*) _fails=0 ;; esac
    case "$_last"  in ''|*[!0-9]*) _last=0 ;; esac
    _now=$(date +%s)
    if [ "$_fails" -ge "${REFRESH_BACKOFF_AFTER:-3}" ] && [ $((_now - _last)) -lt "${REFRESH_MIN_GAP_SEC:-900}" ]; then
        log "Backing off: ${_fails} failed cycles in a row. Next fingerprint refresh in $(( ${REFRESH_MIN_GAP_SEC:-900} - (_now - _last) ))s; a plain mint is retried every cycle."
        record_fail "mint a token (Play Integrity check rejected)"
        exit 2
    fi
    echo "$_now" > "${MODDIR}/last_refresh"

    check_device_integrity

    # Automatically fetch fresh fingerprint from Integrity Box
    refresh_integrity_fingerprint

    # Retry minting with the newly acquired fingerprint
    log "Retrying token minting with freshly applied Integrity Box fingerprint..."
    if ! mint_token 18; then
        log "Failed: Token still not minted after fingerprint refresh from Integrity Box."
        record_fail "mint a token (Play Integrity check rejected)"
        exit 2
    fi

    log "Automated fingerprint recovery SUCCESSFUL! Fresh token acquired."
    notify_owner "ST Tracker: Fingerprint auto-recovered" \
        "Integrity Box automatically applied a new device fingerprint and minted a valid token."
fi

# 4. Push to server
log "Pushing encrypted token to ${SERVER_URL}..."
RESP=$(/system/bin/curl -k -s -m 15 -X POST "${SERVER_URL}/api/internal/token" \
    -H "content-type: application/json" \
    -H "x-admin-password: ${ADMIN_PASSWORD}" \
    -d "{\"encryptedToken\":\"$CIPHER\"}")

if echo "$RESP" | grep -q '"ok":true'; then
    REMAINING=$(echo "$RESP" | grep -o '"remainingMinutes":[0-9]*' | cut -d: -f2)
    log "Success: Token synced to server (valid for ~${REMAINING} minutes)."
    date +%s > "$LAST_SYNC_FILE"
    echo "$RESP" > "$STATUS_FILE"
    record_ok
    sed -i 's/^spoofApps=.*/spoofApps=1/' /data/adb/modules/playintegrityfix/custom.pif.prop 2>/dev/null
    exit 0
else
    log "Error from server: $RESP"
    if echo "$RESP" | grep -qiE 'auth|invalid|expired|401'; then
        log "Server indicated authentication failure. Rotating fingerprint for next cycle..."
        refresh_integrity_fingerprint
    fi
    record_fail "reach the server"
    exit 3
fi
