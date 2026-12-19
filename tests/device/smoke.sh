#!/usr/bin/env bash
# Installs the debug build on an Android emulator, shares real food posts to it the
# way the Share sheet does, waits for the pipeline, and saves screenshots, the
# saved data and the log to device-results/.
set -uo pipefail
PKG=com.snowmastered.foodradar
APK="${1:-app-debug.apk}"
OUT=device-results
mkdir -p "$OUT"
# Capture crash and WebView diagnostics even if a gate exits before the report.
trap 'adb logcat -d > "$OUT/logcat-full.txt" 2>/dev/null || true' EXIT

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

# Deterministic first-use OCR test on a fresh emulator. It calls the same Java
# image reader and recognition parser used for shared covers, using an original
# locally generated image. It never depends on a social media CDN or download.
ui "const c=document.createElement('canvas');c.width=1400;c.height=380;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='bold 58px sans-serif';g.fillText('Restaurant: Blue Moon Kitchen',35,120);g.font='44px sans-serif';g.fillText('123 Main Street, Richmond, VA 23219',35,235);SnowApp.debug.readOcrImage(c.toDataURL('image/png').split(',')[1]).then(({ocr:o,analysis:a})=>{console.log('OCR_BUNDLED '+(o.ok&&a.places.some(p=>p.name.toLowerCase().includes('blue moon kitchen'))?'PASS':'FAIL')+' '+JSON.stringify(o));}).catch(e=>console.log('OCR_BUNDLED FAIL '+e))" 2
for n in $(seq 1 30); do
  adb logcat -d > "$OUT/ocr-log.txt"
  if grep -Eq 'OCR_BUNDLED (PASS|FAIL)' "$OUT/ocr-log.txt"; then break; fi
  sleep 2
done
grep -oE 'OCR_BUNDLED (PASS|FAIL)' "$OUT/ocr-log.txt" | tail -1 | tee "$OUT/ocr-test.txt"
grep -qx 'OCR_BUNDLED PASS' "$OUT/ocr-test.txt" || exit 1
rm -f "$OUT/ocr-log.txt"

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

ui "SnowApp.debug.go('map');SnowApp.debug.fitAll()" 6;   shot 03-map
ui "SnowApp.debug.openFirstPlace()" 5;                     shot 04-place
ui "SnowApp.onBack();SnowApp.debug.go('inbox')" 4;         shot 05-inbox
ui "SnowApp.debug.openFirstReview()" 4;                    shot 06-review
ui "SnowApp.onBack();SnowApp.debug.go('nearby')" 4;        shot 07-nearby
ui "SnowApp.debug.go('you')" 4;                            shot 08-you

# Exercise the actual bundled catalog and controls, not just the source files.
ui "SnowApp.debug.go('tours')" 4
ui "document.querySelector('[data-act=tour-mode][data-v=stops]')?.click();const q=document.querySelector('#tour-search');if(q){q.value='Moody Waldoboro';q.dispatchEvent(new Event('input',{bubbles:true}));}console.log('TOUR_SEARCH ' + (document.querySelector('#tour-list')?.textContent.includes('Waldoboro')?'PASS':'FAIL'))" 3
ui "document.querySelector('[data-act=tour-reset]')?.click();document.querySelector('[data-act=tour-mode][data-v=tours]')?.click();document.querySelector('[data-act=tour-favorite][data-id=T001]')?.click();document.querySelector('[data-act=tour-mode][data-v=favorites]')?.click();console.log('TOUR_FAVORITE ' + (document.querySelector('#tour-list')?.textContent.includes('1 tours found')?'PASS':'FAIL'));document.querySelector('[data-act=tour-mode][data-v=tours]')?.click()" 3
ui "console.log('TOUR_CATALOG ' + (document.querySelector('#tour-list')?.textContent.includes('200 tours found') ? 'PASS' : 'FAIL')); document.querySelector('[data-act=tour-open][data-id=T001]')?.click()" 5
ui "console.log('TOUR_DETAIL ' + (document.querySelectorAll('.tour-stop').length===30 && document.querySelector('#view-tours').textContent.includes('East Coast Pie Tour') && document.querySelector('#view-tours').textContent.includes('Not independently rechecked') ? 'PASS' : 'FAIL'));document.querySelector('[data-act=tour-visit][data-n=\"1\"]')?.click()" 3
ui "console.log('TOUR_VISIT ' + (document.querySelector('#view-tours').textContent.includes('1 of 30 visited') ? 'PASS' : 'FAIL'))" 2
ui "document.querySelector('[data-act=tour-add-custom]')?.click()" 2
ui "const b=[...document.querySelectorAll('#dialog button')].find(b=>b.textContent.trim()==='New tour');b?.click()" 2
ui "const i=document.querySelector('#dialog input');if(i){i.value='Emulator pie tour';i.dispatchEvent(new Event('input',{bubbles:true}));}const b=[...document.querySelectorAll('#dialog button')].find(b=>b.textContent.trim()==='Create');b?.click()" 3
ui "document.querySelector('[data-act=tour-back]')?.click();document.querySelector('[data-act=tour-mode][data-v=custom]')?.click();console.log('CUSTOM_TOUR ' + (document.querySelector('#tour-list')?.textContent.includes('Emulator pie tour')?'PASS':'FAIL'))" 3
shot 10-tour
ui "SnowApp.debug.go('you');document.querySelector('[data-act=match-mode][data-v=verify]')?.click()" 3
ui "console.log('MATCH_SETTING ' + (document.querySelector('[data-act=match-mode][data-v=verify]')?.getAttribute('aria-pressed')==='true' ? 'PASS' : 'FAIL'))" 2

# Content-Security-Policy: the page must not report any blocked resource.
ui "document.addEventListener('securitypolicyviolation', e => console.log('CSP-VIOLATION ' + e.violatedDirective + ' ' + e.blockedURI))" 2

# Gemini key storage: save a test key, restart the app, read it back from the
# Keystore-encrypted store, and check the stored form is encrypted.
ui "SnowNative.setSecret('selftest','ok-123')" 3
adb shell am force-stop "$PKG"
adb shell am start -W -n "$PKG/.MainActivity" > /dev/null
sleep 10
ui "console.log('SECRET_SELFTEST ' + (SnowNative.getSecret('selftest') === 'ok-123' ? 'PASS' : 'FAIL'))" 4
stored=$(adb shell run-as "$PKG" cat shared_prefs/secrets.xml 2>/dev/null)
if echo "$stored" | grep -q 'enc1:' && ! echo "$stored" | grep -q 'ok-123'; then
  echo "Secret stored encrypted: yes" | tee "$OUT/secret.txt"
else
  echo "Secret stored encrypted: NO" | tee "$OUT/secret.txt"
fi
ui "SnowNative.setSecret('selftest','')" 2
shot 09-after-restart

# Exercise foreground radar with the app in the background. The target is
# deliberately the 6000th pin, beyond the 100 passive geofence slots.
# These are emulator-only test pins, never added to the user's saved food map.
adb shell pm grant "$PKG" android.permission.ACCESS_FINE_LOCATION || exit 1
adb shell pm grant "$PKG" android.permission.ACCESS_COARSE_LOCATION || exit 1
adb shell pm grant "$PKG" android.permission.ACCESS_BACKGROUND_LOCATION || exit 1
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || exit 1
adb emu geo fix -77.0364 38.8951 || exit 1
ui "const pins=Array.from({length:5998},(_,i)=>({id:'radar-away-'+i,name:'Remote test pin',lat:35,lng:-120,emoji:'',dish:'',videos:0}));pins.push({id:'radar-5999',name:'Radar Second Destination',lat:38.95,lng:-77.15,emoji:'',dish:'Test sandwich',videos:0});pins.push({id:'radar-6000',name:'Radar Test Destination',lat:38.90,lng:-77.10,emoji:'',dish:'Test pie',videos:0});SnowNative.setAlerts(JSON.stringify(pins),1600,98765)" 12
ui "SnowNative.driveRadar(true,98766)" 6
adb shell input keyevent KEYCODE_HOME
for n in $(seq 1 6); do
  adb emu geo fix -77.10 38.90 || exit 1
  sleep 5
  adb shell dumpsys notification --noredact > "$OUT/radar-notifications.txt"
  if grep -Fq 'Radar Test Destination is nearby' "$OUT/radar-notifications.txt"; then break; fi
done
grep -Fq 'Radar Test Destination is nearby' "$OUT/radar-notifications.txt" || { echo "RADAR_NOTIFY FAIL"; exit 1; }
echo "RADAR_NOTIFY PASS" | tee "$OUT/radar-test.txt"
# A second destination on the same simulated drive must alert independently.
for n in $(seq 1 10); do
  adb emu geo fix -77.15 38.95 || exit 1
  sleep 5
  adb shell dumpsys notification --noredact > "$OUT/radar-second-notifications.txt"
  if grep -Fq 'Radar Second Destination is nearby' "$OUT/radar-second-notifications.txt"; then break; fi
done
grep -Fq 'Radar Second Destination is nearby' "$OUT/radar-second-notifications.txt" || { echo "RADAR_SECOND FAIL"; exit 1; }
echo "RADAR_SECOND PASS" | tee -a "$OUT/radar-test.txt"
ui "SnowNative.driveRadar(false,98767);SnowNative.setAlerts('[]',1600,98768)" 5
adb emu geo fix -77.0364 38.8951 || true

# Recovery test on the disposable DEBUG emulator only: preserve the real test
# map, corrupt the primary with valid JSON of the wrong shape, and require fallback.
adb shell am force-stop "$PKG" || exit 1
adb shell run-as "$PKG" cp files/data/snowfood.json files/data/snowfood.bak1.json || exit 1
data > "$OUT/before-recovery.json"
adb shell run-as "$PKG" cat files/data/snowfood.bak1.json > "$OUT/recovery-backup.json" || exit 1
cmp "$OUT/before-recovery.json" "$OUT/recovery-backup.json" || exit 1
expected_sources=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert len(d["places"])>0; print(len(d["sources"]))' "$OUT/before-recovery.json") || exit 1
adb shell "run-as $PKG sh -c 'echo {} > files/data/snowfood.json'" || exit 1
adb shell am start -W -n "$PKG/.MainActivity" || exit 1
# Explicit acknowledgement from the reinitialized WebView, not a fixed
# sleep. The source count must be recovered in memory as well as on disk.
ui "SnowApp.onPause(); console.log('MAP_RECOVERY_READY '+(JSON.parse(SnowApp.debug.summary()).length===$expected_sources?'PASS':'FAIL'))" 1
for n in $(seq 1 60); do
  adb logcat -d > "$OUT/recovery-log.txt"
  if grep -Eq 'MAP_RECOVERY_READY (PASS|FAIL)' "$OUT/recovery-log.txt"; then break; fi
  sleep 2
done
grep -oE 'MAP_RECOVERY_READY (PASS|FAIL)' "$OUT/recovery-log.txt" | tail -1 | tee "$OUT/recovery-test.txt"
grep -qx 'MAP_RECOVERY_READY PASS' "$OUT/recovery-test.txt" || exit 1
data > "$OUT/data.json"
python3 - "$OUT/before-recovery.json" "$OUT/data.json" <<'PY'
import json,sys
before,after=[json.load(open(p)) for p in sys.argv[1:]]
for key in ('places','sources','lists'):
    assert sorted(x['id'] for x in before[key]) == sorted(x['id'] for x in after[key]), 'Recovery lost '+key
for key in ('tourVisited','tourFavorites','customTours','matchMode'):
    assert before['settings'].get(key)==after['settings'].get(key), 'Recovery lost '+key
print('MAP_RECOVERY PASS')
PY
[ "$?" -eq 0 ] || exit 1
adb logcat -d > "$OUT/logcat-full.txt"
grep -E "SnowFoodRadar|AndroidRuntime|FATAL|chromium" "$OUT/logcat-full.txt" > "$OUT/logcat.txt" || true
grep -oE "SECRET_SELFTEST [A-Z]+" "$OUT/logcat-full.txt" | tail -1 | tee -a "$OUT/secret.txt" || true
# External websites may print informational report-only CSP warnings. Keep
# actual app violation events and all refused-resource CSP messages; exclude
# only the known informational warning, not an actual blocked resource.
grep -E "CSP-VIOLATION|Content Security Policy" "$OUT/logcat-full.txt" | grep -vF "The Content Security Policy directive 'upgrade-insecure-requests' is ignored when delivered in a report-only policy." > "$OUT/csp.txt" || true
echo "CSP violations: $(wc -l < "$OUT/csp.txt")" | tee -a "$OUT/secret.txt"
if adb shell pidof "$PKG" > /dev/null; then echo "App still running: yes" | tee "$OUT/alive.txt"; else echo "App still running: NO (crash?)" | tee "$OUT/alive.txt"; fi

python3 tests/device/report.py "$OUT/data.json" tests/device/links.txt | tee "$OUT/report.txt" || exit 1
grep -oE '(TOUR_CATALOG|TOUR_DETAIL|TOUR_VISIT|MATCH_SETTING|TOUR_SEARCH|TOUR_FAVORITE|CUSTOM_TOUR) (PASS|FAIL)' "$OUT/logcat-full.txt" | sort -u | tee "$OUT/tour-tests.txt"
for check in TOUR_CATALOG TOUR_DETAIL TOUR_VISIT MATCH_SETTING TOUR_SEARCH TOUR_FAVORITE CUSTOM_TOUR; do
  grep -qx "$check PASS" "$OUT/tour-tests.txt" || exit 1
  if grep -qx "$check FAIL" "$OUT/tour-tests.txt"; then exit 1; fi
done
grep -qx 'Secret stored encrypted: yes' "$OUT/secret.txt" || exit 1
grep -qx 'SECRET_SELFTEST PASS' "$OUT/secret.txt" || exit 1
grep -qx 'CSP violations: 0' "$OUT/secret.txt" || exit 1
grep -qx 'App still running: yes' "$OUT/alive.txt" || exit 1
python3 - "$OUT/data.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
assert d['settings']['matchMode']=='verify', 'matching mode not persisted after restart'
assert d['settings']['tourVisited']['T001:1'] is True, 'tour visit not persisted after restart'
assert d['settings']['tourFavorites']['T001'] is True, 'favorite not persisted after restart'
assert any(t['title']=='Emulator pie tour' and t['refs']==['T001:2'] for t in d['settings']['customTours']), 'custom tour not persisted after restart'
PY
