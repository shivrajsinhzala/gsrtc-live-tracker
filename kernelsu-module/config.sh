#!/system/bin/sh
# Configuration for ST Tracker Token Bridge

# Target ST Tracker server URL
SERVER_URL="https://tracker.shivrajsinh.in"

# Admin password for /api/internal/token
ADMIN_PASSWORD="9925645826"

# Package name and preferences
APP_PKG="com.infiniumsolutionzgsrtc.myapplication"
PREFS_PATH="/data/data/${APP_PKG}/shared_prefs/GSRTC.xml"
TOKEN_KEY="C+DTwooa4b+0iU3wv4CV3g=="

# Automatic polling intervals
POLL_INTERVAL=180      # Check server demand every 3 minutes (180s)
FORCE_INTERVAL=9000    # Force refresh if no update in 2.5 hours (9000s)

# Local on-demand HTTP trigger port (e.g. curl http://phone-ip:8789/sync)
HTTP_PORT=8789

# Module path & log file
MODDIR="/data/adb/modules/st-token-bridge"
LOG_FILE="${MODDIR}/bridge.log"
LAST_SYNC_FILE="${MODDIR}/last_sync"
STATUS_FILE="${MODDIR}/status.json"
