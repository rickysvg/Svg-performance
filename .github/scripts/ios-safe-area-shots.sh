#!/usr/bin/env bash
# Runs the store app in the iOS Simulator (Dynamic Island iPhone) against several
# pages and takes a screenshot of each. Test pages only; no accounts, no payments.
set -uo pipefail
OUT="$RUNNER_TEMP/shots"; mkdir -p "$OUT"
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
echo "Simulator $UDID" | tee "$OUT/device.txt"
xcrun simctl list devices | grep "$UDID" | tee -a "$OUT/device.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
CONTAINER=$(xcrun simctl get_app_container "$UDID" app.svgperformance app)
# Allow http://localhost test pages in the simulator copy only.
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity dict" "$CONTAINER/Info.plist" || true
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity:NSAllowsArbitraryLoads bool true" "$CONTAINER/Info.plist" || true

shot() { # name url startpath overlays(true|false)
  local name="$1" url="$2" start="$3" overlays="$4"
  xcrun simctl terminate "$UDID" app.svgperformance 2>/dev/null || true
  python3 - "$CONTAINER" "$url" "$start" "$overlays" <<'PY'
import json,sys,os
c,url,start,ov=sys.argv[1:5]
p=os.path.join(c,"capacitor.config.json"); cfg=json.load(open(p))
cfg["server"]["url"]=url; cfg["server"]["cleartext"]=True; cfg["server"]["appStartPath"]=start
cfg["server"]["allowNavigation"]=["svgperformance.app","www.svgperformance.app","localhost"]
cfg["plugins"]["StatusBar"]["overlaysWebView"]=(ov=="true")
json.dump(cfg,open(p,"w"))
dest=os.path.join(c,"public",start.strip("/")); os.makedirs(os.path.dirname(dest) or ".",exist_ok=True)
if not os.path.exists(dest): os.makedirs(dest,exist_ok=True)
PY
  xcrun simctl launch "$UDID" app.svgperformance >/dev/null
  sleep 25
  xcrun simctl io "$UDID" screenshot "$OUT/$name.png" || true
  echo "$name: $url$start overlaysWebView=$overlays"  | tee -a "$OUT/scenarios.txt"
}

shot before-site-offset      https://svgperformance.app /login false
shot before-site-fullbleed   https://svgperformance.app /login true
shot after-local-offset      http://localhost:3000 /login false
shot after-local-fullbleed   http://localhost:3000 /login true
shot harness-nocover-fullbleed http://localhost:3001 /nocover.html true
shot harness-cover-fullbleed   http://localhost:3001 /cover.html true
shot harness-cover-offset      http://localhost:3001 /cover.html false
ls -la "$OUT"
