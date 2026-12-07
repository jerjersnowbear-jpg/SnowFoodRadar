#!/usr/bin/env bash
# Installs the debug build on an Android emulator, shares real food posts to it the
# way the Share sheet does, waits for the pipeline, and saves screenshots, the
# saved data and the log to device-results/.
set -u
PKG=com.snowmastered.foodradar
APK="${1:-app-debug.apk}"
OUT=device-results
mkdir -p "$OUT"

adb wait-for-device
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb emu geo fix -77.0364 38.8951 || true
adb install -r -g "$APK"
adb logcat -c

shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
ui() { local b64; b64=$(printf '%s' "$1" | base64 -w0); adb shell am start -n "$PKG/.MainActivity" --es snowfood.debug.b64 "$b64" > /dev/null; sleep "${2:-4}"; }
data() { adb shell run-as "$PKG" cat files/data/snowfood.json 2>/dev/null; }

adb shell am start -W -n "$PKG/.MainActivity"
sleep 15
shot 01-launch

# Share each link exactly like Android's Share sheet would.
grep -vE '^\s*(#|$)' tests/device/links.txt | while read -r expect url; do
  echo "Sharing $url (expect $expect)"
  adb shell "am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '$url' -n $PKG/.MainActivity" < /dev/null > /dev/null
  sleep 4
done
shot 02-after-shares

# Wait for the queue to drain (up to 8 minutes).
for i in $(seq 1 48); do
  sleep 10
  data > "$OUT/data.json"
  busy=$(python3 -c "import json,sys; d=json.load(open('$OUT/data.json')); print(sum(1 for s in d.get('sources',[]) if s.get('status') in ('queued','working')))" 2>/dev/null || echo "?")
  echo "still working: $busy"
  [ "$busy" = "0" ] && break
done

# Exercise the two real user-reported captions through the Android pipeline.
# The caption is supplied as a fixture, not claimed to be freshly fetched.
ui "SnowApp.debug.verifyTikTokCaption('Stanley’s','The best Philly Cheesesteak in Richmond, VA?! 👀 Stanley’s 📍 2601 Park Ave Richmond, VA 23220 #stanleysrva')" 1
ui "SnowApp.debug.verifyTikTokCaption('Jean’s kitchen & bakery','I love new food spots! Check out Jean’s kitchen & bakery 🧁 📍 32 Halifax St. Petersburg Virginia #foodie #petersburgva')" 1
for i in $(seq 1 45); do
  sleep 4
  data > "$OUT/tiktok-check.json"
  if python3 -c "import json; d=json.load(open('$OUT/tiktok-check.json')); s=[s for s in d['sources'] if s.get('title','').startswith('TikTok caption regression:')]; assert len(s)==2 and all(x.get('status') not in ('queued','working') for x in s)" 2>/dev/null; then break; fi
done

# A real Android-native network lookup must actually create a saved place.
ui "SnowApp.debug.verifyManualAddress('Buttery Baking House','28 W Old St, Petersburg, VA 23803')" 1
for i in $(seq 1 45); do
  sleep 4
  data > "$OUT/address-check.json"
  if python3 -c "import json; d=json.load(open('$OUT/address-check.json')); assert any(p.get('name')=='Buttery Baking House' and p.get('address')=='28 W Old St, Petersburg, VA 23803' for p in d['places'])" 2>/dev/null; then break; fi
done
ui "SnowApp.debug.go('map');SnowApp.debug.fitAll()" 6;   shot 03-map
ui "SnowApp.debug.openFirstPlace()" 5;                     shot 04-place
ui "SnowApp.onBack();SnowApp.debug.go('inbox')" 4;         shot 05-inbox
ui "SnowApp.debug.openFirstReview()" 4;                    shot 06-review
ui "SnowApp.onBack();SnowApp.debug.go('nearby')" 4;        shot 07-nearby
ui "SnowApp.debug.go('you')" 4;                            shot 08-you
ui "document.querySelector('[data-act=appearance][data-v=light]').click()" 2; shot 09-light-you
ui "SnowApp.debug.go('inbox')" 2; shot 10-light-inbox
ui "SnowApp.debug.go('you')" 2
ui "document.querySelector('[data-act=appearance][data-v=dark]').click()" 2
ui "SnowApp.debug.verifySignatureUi()" 3
ui "SnowApp.debug.go('inbox')" 2; shot 11-signature-collection
ui "document.querySelector('[data-act=collection-layout][data-v=list]').click()" 2; shot 12-signature-list
ui "document.querySelector('[data-act=collection-layout][data-v=gallery]').click()" 2

data > "$OUT/data.json"
adb logcat -d > "$OUT/logcat-full.txt"
if ! grep -q SIGNATURE_UI_CHECKS_PASSED "$OUT/logcat-full.txt"; then echo "Signature interface validation failed"; exit 1; fi
grep -E "SnowFoodRadar|AndroidRuntime|FATAL|chromium" "$OUT/logcat-full.txt" > "$OUT/logcat.txt" || true
if adb shell pidof "$PKG" > /dev/null; then echo "App still running: yes" | tee "$OUT/alive.txt"; else echo "App still running: NO (crash?)" | tee "$OUT/alive.txt"; fi

python3 tests/device/report.py "$OUT/data.json" tests/device/links.txt | tee "$OUT/report.txt"
