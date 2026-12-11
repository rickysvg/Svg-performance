#!/usr/bin/env bash
# Launches the store app in the simulator on /progress, through the test proxy, and waits for the probe.
set -uo pipefail
OUT="$RUNNER_TEMP/share"; mkdir -p "$OUT"
APP="$RUNNER_TEMP/dd-sim/Build/Products/Release-iphonesimulator/App.app"
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
d=json.load(sys.stdin)["devices"]
rts=sorted([r for r in d if "iOS" in r], key=lambda r: [int(x) for x in r.split("iOS-")[-1].split("-")])
for r in reversed(rts):
    for dev in d[r]:
        if "Pro" in dev["name"] and dev["name"].startswith("iPhone"): print(dev["udid"]); sys.exit()
for r in reversed(rts):
    for dev in d[r]:
        if dev["name"].startswith("iPhone"): print(dev["udid"]); sys.exit()
')
xcrun simctl list devices | grep "$UDID" | tee "$OUT/device.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
CONTAINER=$(xcrun simctl get_app_container "$UDID" app.svgperformance app)
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity dict" "$CONTAINER/Info.plist" || true
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity:NSAllowsArbitraryLoads bool true" "$CONTAINER/Info.plist" || true
launch() { # name startpath
  xcrun simctl terminate "$UDID" app.svgperformance 2>/dev/null || true
  python3 - "$CONTAINER" "$2" <<'PY'
import json,sys,os
c,start=sys.argv[1:3]
p=os.path.join(c,"capacitor.config.json"); cfg=json.load(open(p))
cfg["server"]["url"]="http://localhost:3002"; cfg["server"]["cleartext"]=True; cfg["server"]["appStartPath"]=start
cfg["server"]["allowNavigation"]=["svgperformance.app","www.svgperformance.app","localhost"]
json.dump(cfg,open(p,"w"))
os.makedirs(os.path.join(c,"public","progress"),exist_ok=True)
PY
  echo "==== $1 ($2)" >> "$OUT/probe.log"
  xcrun simctl launch "$UDID" app.svgperformance >/dev/null
}

launch session /progress
sleep 45; xcrun simctl io "$UDID" screenshot "$OUT/session-1-normal.png" || true
sleep 25; xcrun simctl io "$UDID" screenshot "$OUT/session-2-refused.png" || true
launch badge "/progress?unlock=lift_l1&unlockPreview=1"
sleep 25; xcrun simctl io "$UDID" screenshot "$OUT/badge-1-overlay.png" || true
sleep 30; xcrun simctl io "$UDID" screenshot "$OUT/badge-2-after.png" || true
sleep 15; xcrun simctl io "$UDID" screenshot "$OUT/badge-3-refused.png" || true
echo "---- probe log"; cat "$OUT/probe.log" || echo "(no probe log)"
