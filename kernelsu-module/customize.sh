# Installation script executed by KernelSU / Magisk Manager during flash

ui_print "*************************************************"
ui_print "       ST Tracker — Token Bridge Module          "
ui_print "*************************************************"

APP_PKG="com.infiniumsolutionzgsrtc.myapplication"

ui_print "- Checking environment..."
if pm path "$APP_PKG" >/dev/null 2>&1; then
    ui_print "  [✓] GSRTC official app found."
else
    ui_print "  [!] Warning: GSRTC app ($APP_PKG) is not installed yet."
    ui_print "      Please install the official app to generate tokens."
fi

if [ -f "/system/bin/curl" ] || which curl >/dev/null 2>&1; then
    ui_print "  [✓] curl is available."
else
    ui_print "  [!] Warning: curl not found in PATH."
fi

ui_print "- Setting up permissions..."
chmod 755 "$MODPATH"/*.sh 2>/dev/null

# Create log file
touch "$MODPATH/bridge.log"
chmod 666 "$MODPATH/bridge.log"

# Install direct boot hook in service.d as secondary autostart fallback
if [ -d "/data/adb/service.d" ]; then
    cat << 'EOF' > /data/adb/service.d/st-token-bridge.sh
#!/system/bin/sh
MODDIR="/data/adb/modules/st-token-bridge"
if [ -f "${MODDIR}/service.sh" ]; then
    sh "${MODDIR}/service.sh" >/dev/null 2>&1 &
fi
EOF
    chmod 755 /data/adb/service.d/st-token-bridge.sh
    ui_print "  [✓] Boot hook installed in /data/adb/service.d/st-token-bridge.sh"
fi

ui_print "*************************************************"
ui_print " Module installed successfully!                 "
ui_print " - Automatic refresh: jittered 4-8 min + on need "
ui_print " - Resilient: CPU wakelock + OOM protected (-1000)"
ui_print " - Mutual watchdog supervisor active             "
ui_print " - Standalone: runs 24x7 without PC/Mac attached "
ui_print " - On-demand trigger: tap 'Action' in KernelSU   "
ui_print "*************************************************"
