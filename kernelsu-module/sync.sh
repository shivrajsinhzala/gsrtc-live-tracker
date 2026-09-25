#!/system/bin/sh
# Mint fresh Play Integrity token and sync to ST Tracker production server

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

VERBOSE=0
if [ "$1" = "--verbose" ] || [ "$1" = "-v" ] || [ "$1" = "--interactive" ]; then
    VERBOSE=1
fi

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

acquire_wakelock
rotate_log
log "=== Starting token refresh cycle ==="

if [ ! -f "$PREFS_PATH" ]; then
    log "Error: GSRTC app preferences not found at $PREFS_PATH"
    record_fail "find the app's prefs"
    exit 1
fi

# 1. Clear previous token to force Play Integrity generation
sed -i "/${TOKEN_KEY}/d" "$PREFS_PATH" 2>/dev/null
am force-stop "$APP_PKG" 2>/dev/null
sleep 1

# Ensure device idle / Doze is disabled and wake up display if asleep
dumpsys deviceidle disable >/dev/null 2>&1
input keyevent KEYCODE_WAKEUP >/dev/null 2>&1

# 2. Launch SplashActivity to trigger Play Integrity check
log "Triggering SplashActivity to mint new token..."
am start -n "${APP_PKG}/.activites.SplashActivity" >/dev/null 2>&1

# 3. Wait for token to be written
MINTED=0
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    sleep 1
    CIPHER=$(grep "name=\"${TOKEN_KEY}\"" "$PREFS_PATH" 2>/dev/null | sed "s/.*<string[^>]*>//;s/<\/string>.*//" | tr -d "\r\n ")
    if [ -n "$CIPHER" ] && [ "${#CIPHER}" -gt 100 ]; then
        MINTED=1
        log "Token minted in ~${i}s (length: ${#CIPHER})"
        break
    fi
done

# Kill the official app to save RAM & battery
am force-stop "$APP_PKG" 2>/dev/null

if [ "$MINTED" -eq 0 ] || [ -z "$CIPHER" ]; then
    log "Failed: Token was not minted within timeout."
    record_fail "mint a token"
    exit 2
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
    exit 0
else
    log "Error from server: $RESP"
    record_fail "reach the server"
    exit 3
fi
