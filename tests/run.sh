#!/usr/bin/env bash
# Engine tests: link parsing, caption reading, place matching and the full share-to-pin pipeline.
set -euo pipefail
cd "$(dirname "$0")/.."
node --test tests/*.test.mjs
