#!/system/bin/sh
# Lightweight local HTTP listener on port 8789 for instant on-demand sync

DIR="$(cd "$(dirname "$0")" && pwd)"
. "${DIR}/config.sh"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting on-demand HTTP listener on port ${HTTP_PORT}..." >> "$LOG_FILE"

handle_request() {
    local req_line="$1"
    local path=$(echo "$req_line" | awk '{print $2}')

    case "$path" in
        *sync*)
            echo "[$(date '+%Y-%m-%d %H:%M:%S')] HTTP on-demand trigger received (${path})" >> "$LOG_FILE"
            sh "${DIR}/sync.sh"
            local res=""
            if [ -f "$STATUS_FILE" ]; then
                res=$(cat "$STATUS_FILE")
            else
                res='{"status":"synced"}'
            fi
            echo -e "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n$res"
            ;;
        *status*)
            local res=""
            if [ -f "$STATUS_FILE" ]; then
                res=$(cat "$STATUS_FILE")
            else
                res='{"status":"no_sync_yet"}'
            fi
            echo -e "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n$res"
            ;;
        *)
            echo -e "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{\"service\":\"st-token-bridge\",\"port\":${HTTP_PORT},\"usage\":\"GET /sync or GET /status\"}"
            ;;
    esac
}

while true; do
    # Read incoming request using netcat
    REQ=$(toybox nc -l -p "$HTTP_PORT" -q 1 2>/dev/null)
    if [ -n "$REQ" ]; then
        FIRST_LINE=$(echo "$REQ" | head -n 1)
        handle_request "$FIRST_LINE" | toybox nc -l -p "$HTTP_PORT" 2>/dev/null
    fi
    sleep 1
done
