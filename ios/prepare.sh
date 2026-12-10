#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p Generated
rm -rf Generated/www
cp -R ../app/src/main/assets/www Generated/www
python3 make_icon.py
xcodegen generate
