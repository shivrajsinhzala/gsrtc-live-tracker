#!/system/bin/sh
# KernelSU Action Button Script
# Executed interactively when tapping "Action" in the KernelSU Manager app

DIR="$(cd "$(dirname "$0")" && pwd)"

echo "================================================="
echo "   ST Tracker — GSRTC Play Integrity Bridge     "
echo "================================================="
echo ""
echo "[*] Triggering manual on-demand token sync..."
echo ""

sh "${DIR}/sync.sh" --interactive
RET=$?

echo ""
if [ "$RET" -eq 0 ]; then
    echo "[✓] Token sync completed successfully!"
    echo "    Your production server now has a fresh Play Integrity token."
else
    echo "[✗] Token sync failed (code: ${RET}). Check logs below."
fi
echo ""
echo "--- Last 5 Log Entries ---"
tail -n 5 "${DIR}/bridge.log" 2>/dev/null
echo "================================================="
