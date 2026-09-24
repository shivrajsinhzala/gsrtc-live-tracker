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

acquire_wakelock
rotate_log
log "=== Starting token refresh cycle ==="

if [ ! -f "$PREFS_PATH" ]; then
    log "Error: GSRTC app preferences not found at $PREFS_PATH"
    exit 1
fi

# 1. Clear previous token to force Play Integrity generation
sed -i "/${TOKEN_KEY}/d" "$PREFS_PATH" 2>/dev/null
am force-stop "$APP_PKG" 2>/dev/null
sleep 1

# 2. Launch SplashActivity to trigger Play Integrity check
log "Triggering SplashActivity to mint new token..."
am start -n "${APP_PKG}/.activites.SplashActivity" >/dev/null 2>&1

# 3. Wait for token to be written
MINTED=0
for i in 1 2 3 4 5 6 7 8; do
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
    exit 0
else
    log "Error from server: $RESP"
    exit 3
fi
