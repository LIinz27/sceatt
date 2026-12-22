#!/usr/bin/env bash
# Uji logika widget Beranda di JVM biasa (tanpa Android / perangkat).
# Pakai: bash -lc scripts/test-widget.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=/dev/null
source "$ROOT/scripts/env.sh"

OUT="$ROOT/build/widget-test"
rm -rf "$OUT"
mkdir -p "$OUT"
javac -source 17 -target 17 -Xlint:-options \
  -d "$OUT" \
  "$ROOT/android/src/com/liinz/keuangan/WidgetTeks.java" \
  "$ROOT/tests-java/WidgetTeksTest.java"
java -cp "$OUT" com.liinz.keuangan.WidgetTeksTest
