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

    # Stream the upstream response straight to a file and read the status via -w. Everything after
    # goes through files, never shell variables or inline -d args: VehicleMaster is ~900KB (~1.2MB
    # base64), which would blow past the command-line ARG_MAX if posted inline — that silently broke
    # every large response (fleet/plate-search, timetables) while small ones worked.
    _status=$(/system/bin/curl -k -s -m "$PROXY_JOB_TIMEOUT" -o "$_resp" -w '%{http_code}' \
        -K "$_cfg" --data-binary @"$_body" 2>/dev/null)
    case "$_status" in ''|*[!0-9]*) _status=0 ;; esac

    # Assemble the result JSON as a file: {"id":..,"status":..,"bodyB64":"<base64 of response>"}.
    {
        printf '{"id":"%s","status":%s,"bodyB64":"' "$_jid" "$_status"
        base64 "$_resp" 2>/dev/null | tr -d '\n'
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

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Proxy loop up: pulling jobs from ${SERVER_URL} (residential egress)." >> "$LOG_FILE"

# One poll cycle. Returns 0 always; sleeps briefly itself on a network miss so the caller can loop
# tightly without hammering.
poll_once() {
    RESP=$(/system/bin/curl -k -s -m "$PROXY_POLL_TIMEOUT" \
        -X POST "${SERVER_URL}/api/internal/proxy/poll" \
        -H "content-type: application/json" \
        -H "x-admin-password: ${ADMIN_PASSWORD}" \
        -d "{\"max\":${PROXY_POLL_MAX},\"waitMs\":${PROXY_WAIT_MS}}" 2>/dev/null)

    if [ -z "$RESP" ]; then
        sleep 3
        return 0
    fi

    N=$(echo "$RESP" | grep -o '"n":[0-9]*' | cut -d: -f2)
    [ "${N:-0}" -gt 0 ] && plog "poll: n=${N}"

    # Pull the base64 job blob out with a single grep (base64 has no quotes, so this is safe).
    JOBS_B64=$(echo "$RESP" | grep -o '"jobsB64":"[^"]*"' | sed 's/.*:"//;s/"$//')
    [ -z "$JOBS_B64" ] && return 0

    # Decode to newline-separated "id cfgB64 bodyB64" records, into a file so the read loop below
    # runs in this shell (a piped `while read` would run in a subshell and lose nothing here, but
    # a file is clearer and lets us reuse the temp files per job).
    echo "$JOBS_B64" | base64 -d > "${TMP}/jobs.txt" 2>/dev/null || return 0

    # Run jobs in the foreground, one after another. Backgrounding them (&) is faster but the
    # detached children get frozen by Doze's cgroup freezer when the screen is off — even with the
    # parent holding a wakelock — so results never post. Foreground curls survive Doze, the same
    # way the mint daemon does. Volume is low (a handful of jobs per cycle) so sequential is fine.
    # Run jobs concurrently (background) so a slow method (timetable upstream can take 10-25s) does
    # not block the fast live-vehicle polls queued behind it. The parent loop holds a wakelock, so
    # keep the phone awake/plugged in for these to run reliably. `|| [ -n "$JID" ]` runs the body for
    # a final line with no trailing newline (otherwise read returns false at EOF and drops it).
    while read -r JID CFG_B64 BODY_B64 || [ -n "$JID" ]; do
        [ -z "$JID" ] && continue
        run_job "$JID" "$CFG_B64" "$BODY_B64" &
        JID=""
    done < "${TMP}/jobs.txt"

    return 0
}

while true; do
    acquire_wakelock
    poll_once
done
