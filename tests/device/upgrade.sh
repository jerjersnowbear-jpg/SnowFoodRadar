#!/usr/bin/env bash
set -euo pipefail
PKG=com.snowmastered.foodradar
CANDIDATE="$1"
mkdir -p upgrade-results
exec > >(tee upgrade-results/upgrade.txt) 2>&1
adb wait-for-device
adb install -g baseline/SnowFoodRadar-0.5.3.apk
adb shell am start -W -n "$PKG/.MainActivity"
sleep 5
snapshot() { adb shell dumpsys package "$PKG" | tr -d '\r'; }
first=$(snapshot | grep -m1 'firstInstallTime=' | xargs)
uid=$(snapshot | grep -m1 'userId=' | xargs)
test -n "$first"
test -n "$uid"
echo "Original: $first $uid"
adb install -r "$CANDIDATE"
after=$(snapshot)
echo "$after" | grep -E 'versionCode=|versionName=|firstInstallTime=|userId='
test "$(echo "$after" | grep -m1 'firstInstallTime=' | xargs)" = "$first"
test "$(echo "$after" | grep -m1 'userId=' | xargs)" = "$uid"
code=$(echo "$after" | sed -n 's/.*versionCode=\([0-9]*\).*/\1/p' | head -1)
test "$code" -ge 1000
adb shell am start -W -n "$PKG/.MainActivity"
sleep 5
adb shell pidof "$PKG"
echo "PASS: signed 0.5.3 build 15 -> candidate installed in place; original install time and UID retained."
# Separately test the modern upgrade chain on this disposable emulator only.
adb uninstall "$PKG"
adb install -g baseline/SnowFoodRadar-1.0.0.apk
adb shell am start -W -n "$PKG/.MainActivity"
sleep 5
first=$(snapshot | grep -m1 'firstInstallTime=' | xargs)
uid=$(snapshot | grep -m1 'userId=' | xargs)
adb install -r baseline/SnowFoodRadar-1.2.0.apk
adb install -r "$CANDIDATE"
after=$(snapshot)
test "$(echo "$after" | grep -m1 'firstInstallTime=' | xargs)" = "$first"
test "$(echo "$after" | grep -m1 'userId=' | xargs)" = "$uid"
echo "PASS: signed 1.0.0 -> 1.2.0 -> candidate installed in place."
