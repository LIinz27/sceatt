#!/usr/bin/env bash
# Satu pintu build APK keuangan tanpa Gradle (architecture §6).
# Pakai: bash -lc scripts/build.sh   (login shell memuat PATH; env.sh di-source di sini)
# Output: dist/keuangan-1.0-1.apk (+ .sha256 bila keystore tersedia)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=/dev/null
source "$ROOT/scripts/env.sh"

ANDROID_JAR="$ANDROID_HOME/platforms/android-34/android.jar"
BUILD="$ROOT/build"
DIST="$ROOT/dist"
NAMA="keuangan-1.0-1.apk"
OUT="$DIST/$NAMA"

# Keystore dibuat sekali di M2b, dipakai bersama tiap rilis, dan disimpan di
# luar repo (spec §5 R7). Tanpa keystore/password → build GAGAL, bukan APK diam-diam
# tidak ditandatangani.
KS_DIR="${KEUANGAN_KEYSTORE_DIR:-$HOME/.android-keystore}"
KS="$KS_DIR/keuangan.jks"
KS_PASS_FILE="$KS_DIR/keuangan.pass"
KS_ALIAS="${KEUANGAN_KEY_ALIAS:-keuangan}"

for alat in aapt2 javac d8 zipalign apksigner zip; do
  command -v "$alat" >/dev/null || { echo "GAGAL: '$alat' tidak ada di PATH (cek scripts/env.sh)" >&2; exit 1; }
done
[ -f "$ANDROID_JAR" ] || { echo "GAGAL: android.jar tidak ada: $ANDROID_JAR" >&2; exit 1; }

rm -rf "$BUILD"
mkdir -p "$BUILD"/{gen,classes,dex,jni,apk/lib/arm64-v8a} "$DIST"

echo "== 1. Rust core arm64-v8a (cargo ndk build --release)"
( cd "$ROOT/rust" && cargo ndk -t arm64-v8a -o "$BUILD/jni" build --release )
SO="$BUILD/jni/arm64-v8a/libkeuangan_core.so"
[ -f "$SO" ] || { echo "GAGAL: $SO tidak dihasilkan" >&2; exit 1; }

echo "== 2. aapt2 compile (res → res.zip)"
aapt2 compile --dir "$ROOT/android/res" -o "$BUILD/res.zip"

echo "== 3. aapt2 link (manifest + assets → base.apk + R.java)"
aapt2 link \
  -o "$BUILD/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ROOT/android/AndroidManifest.xml" \
  -A "$ROOT/android/assets" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  "$BUILD/res.zip"

echo "== 4. javac (R.java + sumber Java → classes/)"
find "$BUILD/gen" "$ROOT/android/src" -name '*.java' | sort > "$BUILD/sources.txt"
javac -source 17 -target 17 -Xlint:-options \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD/classes" \
  @"$BUILD/sources.txt"

echo "== 5. d8 (classes → classes.dex)"
find "$BUILD/classes" -name '*.class' | sort > "$BUILD/classes.txt"
d8 --lib "$ANDROID_JAR" --min-api 24 --output "$BUILD/dex" @"$BUILD/classes.txt"

echo "== 6. gabung ZIP (classes.dex + lib/arm64-v8a/*.so ke base.apk)"
cp "$BUILD/base.apk" "$BUILD/unsigned.apk"
( cd "$BUILD" && zip -q -j unsigned.apk dex/classes.dex )
cp "$SO" "$BUILD/apk/lib/arm64-v8a/"
( cd "$BUILD/apk" && zip -q "$BUILD/unsigned.apk" lib/arm64-v8a/libkeuangan_core.so )

echo "== 7. zipalign"
zipalign -p -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"

echo "== 8. apksigner sign → dist/$NAMA"
[ -f "$KS" ] || { echo "GAGAL: keystore tidak ada: $KS (lihat docs/plan.md M2b)" >&2; exit 1; }
[ -f "$KS_PASS_FILE" ] || { echo "GAGAL: file password tidak ada: $KS_PASS_FILE" >&2; exit 1; }
apksigner sign \
  --ks "$KS" \
  --ks-key-alias "$KS_ALIAS" \
  --ks-pass "file:$KS_PASS_FILE" \
  --out "$OUT" \
  "$BUILD/aligned.apk"
apksigner verify "$OUT"
( cd "$DIST" && sha256sum "$NAMA" > "$NAMA.sha256" )
echo "APK signed: $OUT"

echo "SELESAI: $OUT ($(stat -c %s "$OUT") byte)"
