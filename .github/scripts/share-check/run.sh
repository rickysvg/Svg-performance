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
python3 - "$CONTAINER" <<'PY'
import json,sys,os
c=sys.argv[1]
p=os.path.join(c,"capacitor.config.json"); cfg=json.load(open(p))
cfg["server"]["url"]="http://localhost:3002"; cfg["server"]["cleartext"]=True; cfg["server"]["appStartPath"]="/progress"
cfg["server"]["allowNavigation"]=["svgperformance.app","www.svgperformance.app","localhost"]
json.dump(cfg,open(p,"w"))
os.makedirs(os.path.join(c,"public","progress"),exist_ok=True)
PY
xcrun simctl launch "$UDID" app.svgperformance >/dev/null
sleep 12;  xcrun simctl io "$UDID" screenshot "$OUT/1-progress.png" || true
sleep 15;  xcrun simctl io "$UDID" screenshot "$OUT/2-after-link.png" || true
sleep 15;  xcrun simctl io "$UDID" screenshot "$OUT/3-after-share.png" || true
sleep 10;  xcrun simctl io "$UDID" screenshot "$OUT/4-final.png" || true
echo "---- probe log"; cat "$OUT/probe.log" || echo "(no probe log)"
