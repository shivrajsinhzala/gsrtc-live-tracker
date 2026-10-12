#!/system/bin/sh
# Residential-egress proxy loop for ST Tracker Token Bridge.
#
# The operator's edge 403s our datacenter server but lets this phone's mobile IP through. So the
# server queues the upstream calls it cannot make itself, and this loop runs them here and posts
# the responses back. It is a PULL tunnel because the phone (behind carrier NAT) can only make
# outbound connections:
#
#   1. long-poll  POST /api/internal/proxy/poll   -> a batch of jobs (or empty after ~25s)
#   2. run each   curl <job> straight to the GSRTC upstream, from this phone's residential IP
#   3. return     POST /api/internal/proxy/result -> the raw response for that job id
#
# The server hands each job as two base64 blobs so we never have to parse or quote anything:
# cfgB64 decodes to a curl -K config (url + POST + headers, incl. the Authorization the server
# injected) and bodyB64 to the raw request body. We decode both to files and run curl.

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

TMP="${MODDIR}/proxy_tmp"
mkdir -p "$TMP" 2>/dev/null
rm -f "${TMP}"/job.* 2>/dev/null

acquire_wakelock
protect_self

PROXY_LOG="${MODDIR}/proxy.log"
plog() {
    echo "[$(date '+%H:%M:%S')] $1" >> "$PROXY_LOG"
    # keep it bounded
    if [ -f "$PROXY_LOG" ] && [ "$(wc -c < "$PROXY_LOG" 2>/dev/null || echo 0)" -gt 200000 ]; then
        tail -n 300 "$PROXY_LOG" > "${PROXY_LOG}.t" && mv "${PROXY_LOG}.t" "$PROXY_LOG"
    fi
}

# Kick a token refresh, at most once a minute across every worker. Defined at top level on
# purpose: run_job and poll_worker both run in background subshells, and a function defined
# inside one of them is invisible to the other (the needsToken path once failed with
# "trigger_sync: not found" for exactly that reason).
trigger_sync() {
    _reason="$1"
    _now=$(date +%s)
    _last=0
    [ -f "${TMP}/last_sync_trigger" ] && _last=$(cat "${TMP}/last_sync_trigger" 2>/dev/null)
    case "$_last" in ''|*[!0-9]*) _last=0 ;; esac
    if [ $((_now - _last)) -ge 60 ]; then
        echo "$_now" > "${TMP}/last_sync_trigger"
        plog "Triggering sync (${_reason})..."
        sh "${DIR}/sync.sh" >/dev/null 2>&1 &
    fi
}

# Run one job end to end: curl the upstream from this phone, then post the response back. Called in
# the background per job so a whole batch runs concurrently — otherwise the tail of a batch blows
# past the server's per-job timeout (live vehicle polls only get 9s). Uses per-id temp files so
# parallel jobs never clash.
run_job() {
    _jid="$1"; _cfg_b64="$2"; _body_b64="$3"
    _cfg="${TMP}/job.${_jid}.cfg"
    _body="${TMP}/job.${_jid}.body"
    _resp="${TMP}/job.${_jid}.resp"
    _res="${TMP}/job.${_jid}.res"
    echo "$_cfg_b64"  | base64 -d > "$_cfg"  2>/dev/null
    echo "$_body_b64" | base64 -d > "$_body" 2>/dev/null

    if grep -qE "/api/m/x7|/track" "$_cfg"; then
        # Vehicle tracking query via in-app TrackServer on port 8790
        _url=$(grep '^url = ' "$_cfg" 2>/dev/null | cut -d'"' -f2)
        _plate=$(echo "$_url" | grep -oE 'plate=[^& "]+' | cut -d= -f2)
        _date=$(echo "$_url" | grep -oE 'date=[^& "]+' | cut -d= -f2)
        if [ -z "$_plate" ]; then
            _plate=$(grep -oE '"(plate|VehicleNo)":"[^"]+"' "$_body" 2>/dev/null | head -n 1 | cut -d'"' -f4)
        fi
        if [ -z "$_date" ]; then
            _date=$(grep -oE '"(date|ScheduleDate)":"[^"]+"' "$_body" 2>/dev/null | head -n 1 | cut -d'"' -f4)
        fi

        # Verify TrackServer is alive; launch TrackMyBusActivity if needed
        if ! /system/bin/curl -s -m 1 http://127.0.0.1:8790/health >/dev/null 2>&1; then
            plog "job ${_jid}: TrackServer down, reviving TrackMyBusActivity..."
            sed -i 's/^spoofApps=.*/spoofApps=1/' /data/adb/modules/playintegrityfix/custom.pif.prop 2>/dev/null
            dumpsys deviceidle disable >/dev/null 2>&1
            am force-stop "${APP_PKG}" 2>/dev/null
            sleep 1
            am start -n "${APP_PKG}/.activites.TrackMyBusActivity" >/dev/null 2>&1
            sleep 2
        fi

        _status=$(/system/bin/curl -k -s -m 15 -o "$_resp" -w '%{http_code}' \
            "http://127.0.0.1:8790/track?plate=${_plate}&date=${_date}" 2>/dev/null)
        case "$_status" in ''|*[!0-9]*) _status=0 ;; esac
        plog "job ${_jid} (track ${_plate}): in-app=${_status}"
    else
        # Stream the upstream response straight to a file and read the status via -w. Everything after
        # goes through files, never shell variables or inline -d args: VehicleMaster is ~900KB (~1.2MB
        # base64), which would blow past the command-line ARG_MAX if posted inline — that silently broke
        # every large response (fleet/plate-search, timetables) while small ones worked.
        _status=$(/system/bin/curl -k -s -m "$PROXY_JOB_TIMEOUT" -o "$_resp" -w '%{http_code}' \
            -K "$_cfg" --data-binary @"$_body" 2>/dev/null)
        case "$_status" in ''|*[!0-9]*) _status=0 ;; esac

        # If upstream returned 401 Unauthorized, notify/trigger token refresh proactively
        if [ "$_status" -eq 401 ]; then
            plog "job ${_jid}: auth failure (HTTP 401) from upstream! Triggering token refresh..."
            trigger_sync "job 401"
        fi
    fi

    # Assemble the result JSON as a file: {"id":..,"status":..,"bodyB64":"<base64 of response>"}.
    {
        printf '{"id":"%s","status":%s,"bodyB64":"' "$_jid" "$_status"
        base64 -w 0 "$_resp" 2>/dev/null
        printf '"}'
    } > "$_res"

    _pr=$(/system/bin/curl -k -s -m 30 -w '|%{http_code}' \
        -X POST "${SERVER_URL}/api/internal/proxy/result" \
        -H "content-type: application/json" \
        -H "x-admin-password: ${ADMIN_PASSWORD}" \
        --data-binary @"$_res" 2>/dev/null)
    plog "job ${_jid}: upstream=${_status} bodylen=$(wc -c < "$_resp" 2>/dev/null) post=${_pr}"
    rm -f "$_cfg" "$_body" "$_resp" "$_res" 2>/dev/null
}

NUM_WORKERS="${PROXY_WORKERS:-2}"
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Proxy loop up: pulling jobs from ${SERVER_URL} (${NUM_WORKERS} workers)." >> "$LOG_FILE"

# One poll worker loop. Runs independently so multiple workers can hold long-poll connections
# on the server simultaneously, ensuring zero queue wait when jobs arrive.
poll_worker() {
    _wid="$1"
    _jobs_file="${TMP}/jobs_w${_wid}.txt"
    while true; do
        acquire_wakelock
        RESP=$(/system/bin/curl -k -s -m "$PROXY_POLL_TIMEOUT" \
            -X POST "${SERVER_URL}/api/internal/proxy/poll" \
            -H "content-type: application/json" \
            -H "x-admin-password: ${ADMIN_PASSWORD}" \
            -d "{\"worker\":${_wid},\"max\":${PROXY_POLL_MAX},\"waitMs\":${PROXY_WAIT_MS}}" 2>/dev/null)

        if [ -z "$RESP" ]; then
            sleep 2
            continue
        fi

        N=$(echo "$RESP" | grep -o '"n":[0-9]*' | cut -d: -f2)
        [ "${N:-0}" -gt 0 ] && plog "[w${_wid}] poll: n=${N}"

        # If server indicated token refresh is needed (e.g. after auth error or expiry)
        if echo "$RESP" | grep -q '"needsToken":true'; then
            plog "[w${_wid}] Server flagged needsToken=true."
            trigger_sync "needsToken"
        fi

        # Pull the base64 job blob out with a single grep (base64 has no quotes, so this is safe).
        JOBS_B64=$(echo "$RESP" | grep -o '"jobsB64":"[^"]*"' | sed 's/.*:"//;s/"$//')
        [ -z "$JOBS_B64" ] && continue

        # Decode to newline-separated "id cfgB64 bodyB64" records into this worker's temp file
        echo "$JOBS_B64" | base64 -d > "$_jobs_file" 2>/dev/null || continue

        # Run jobs concurrently in the background. The parent holds a wakelock so curls finish cleanly.
        while read -r JID CFG_B64 BODY_B64 || [ -n "$JID" ]; do
            [ -z "$JID" ] && continue
            run_job "$JID" "$CFG_B64" "$BODY_B64" &
            JID=""
        done < "$_jobs_file"
    done
}

# Start additional workers in the background
_i=2
while [ "$_i" -le "$NUM_WORKERS" ]; do
    poll_worker "$_i" &
    _i=$((_i + 1))
done

# Run worker 1 in the foreground to keep the parent script alive
poll_worker 1
