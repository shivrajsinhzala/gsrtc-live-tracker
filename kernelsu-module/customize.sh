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

ui_print "*************************************************"
ui_print " Module installed successfully!                 "
ui_print " - Automatic refresh: every 2.5h + on server need"
ui_print " - On-demand trigger: tap 'Action' in KernelSU   "
ui_print " - Local HTTP trigger: curl http://localhost:8789"
ui_print "*************************************************"
