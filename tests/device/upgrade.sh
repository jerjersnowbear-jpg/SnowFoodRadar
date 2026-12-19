#!/usr/bin/env bash
set -Eeuo pipefail
PKG=com.snowmastered.foodradar
CANDIDATE="$1"
mkdir -p upgrade-results
exec > >(tee upgrade-results/upgrade.txt) 2>&1
trap 'echo "FAIL: upgrade test line $LINENO: $BASH_COMMAND"' ERR

adb wait-for-device
snapshot() {
  local label="$1"
  adb shell dumpsys package "$PKG" > "upgrade-results/$label.package.txt"
  adb shell cmd package list packages -U --user 0 "$PKG" > "upgrade-results/$label.uid.txt"
  python3 tests/device/upgrade_identity.py capture "upgrade-results/$label.package.txt" "upgrade-results/$label.uid.txt" "$PKG" > "upgrade-results/$label.json"
  cat "upgrade-results/$label.json"
}
launch() {
  adb shell am start -W -n "$PKG/.MainActivity"
  sleep 5
  adb shell pidof "$PKG"
}
echo "Testing direct update from 0.5.3 build 15"
adb install -g baseline/SnowFoodRadar-0.5.3.apk
launch
snapshot legacy-before
adb install -r "$CANDIDATE"
snapshot legacy-after
python3 tests/device/upgrade_identity.py compare upgrade-results/legacy-before.json upgrade-results/legacy-after.json 1000
launch
echo "PASS: signed 0.5.3 build 15 -> candidate installed in place; original installation identity retained."

# Clean the disposable test emulator ONLY to test a separate upgrade chain.
adb uninstall "$PKG"
adb install -g baseline/SnowFoodRadar-1.0.0.apk
launch
snapshot modern-before
adb install -r baseline/SnowFoodRadar-1.2.0.apk
snapshot modern-intermediate
python3 tests/device/upgrade_identity.py compare upgrade-results/modern-before.json upgrade-results/modern-intermediate.json 12
adb install -r "$CANDIDATE"
snapshot modern-after
python3 tests/device/upgrade_identity.py compare upgrade-results/modern-before.json upgrade-results/modern-after.json 1000
launch
echo "PASS: signed 1.0.0 -> 1.2.0 -> candidate installed in place."

# Exercise the exact public release users can install today, not just historical APKs.
adb uninstall "$PKG"
adb install -g baseline/SnowFoodRadar-1.9.2.apk
launch
snapshot current-before
adb install -r baseline/SnowFoodRadar-2.0.0.apk
snapshot current-intermediate
python3 tests/device/upgrade_identity.py compare upgrade-results/current-before.json upgrade-results/current-intermediate.json 1
adb install -r "$CANDIDATE"
snapshot current-after
python3 tests/device/upgrade_identity.py compare upgrade-results/current-before.json upgrade-results/current-after.json 1
launch
echo "PASS: 1.9.2 -> public 2.0.0 -> candidate signed in-place update."
