#!/usr/bin/env bash
# Gerbang APK keuangan (spec §7 butir 7–8, architecture §6 langkah 9).
# Pakai: bash -lc scripts/audit.sh   (setelah scripts/build.sh)
# Exit 0 = semua gerbang lulus. Tidak pernah membaca/mencetak password keystore.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=/dev/null
source "$ROOT/scripts/env.sh"

APK="${1:-$ROOT/dist/keuangan-1.0-1.apk}"
ASSETS="$ROOT/android/assets"
BATAS_BYTE=$((6 * 1024 * 1024))   # 6 MB
KS="${KEUANGAN_KEYSTORE:-$HOME/.android-keystore/keuangan.jks}"

GAGAL=0
ok()   { printf '  OK    %-28s %s\n' "$1" "$2"; }
bad()  { printf '  GAGAL %-28s %s\n' "$1" "$2"; GAGAL=$((GAGAL + 1)); }
info() { printf '        %-28s %s\n' "$1" "$2"; }

echo "APK: $APK"
[ -f "$APK" ] || { echo "GAGAL: APK tidak ada (jalankan scripts/build.sh dulu)"; exit 1; }

echo
echo "== 1. Tanda tangan (apksigner verify -v --print-certs)"
if VERIFY=$(apksigner verify -v --print-certs "$APK" 2>&1) && grep -qx 'Verifies' <<<"$VERIFY"; then
  ok "apksigner verify" "Verifies"
  grep -E 'Verified using v[0-9.]+ scheme.*true|Signer #1 certificate (DN|SHA-256 digest)' <<<"$VERIFY" | sed 's/^/        /'
else
  bad "apksigner verify" "$(head -3 <<<"$VERIFY" | tr '\n' ' ')"
fi

echo
echo "== 2. Izin (aapt2 dump permissions) → tepat 1: INTERNET"
PERMS=$(aapt2 dump permissions "$APK" 2>/dev/null | grep '^uses-permission' || true)
N_PERM=$(grep -c . <<<"$PERMS" || true)
if [ "$N_PERM" -eq 1 ] && grep -q "name='android.permission.INTERNET'" <<<"$PERMS"; then
  ok "jumlah izin" "$N_PERM (android.permission.INTERNET)"
else
  bad "jumlah izin" "$N_PERM → $(tr '\n' ' ' <<<"$PERMS")"
fi

echo
echo "== 3. Badging (aapt2 dump badging)"
BADGING=$(aapt2 dump badging "$APK" 2>/dev/null || true)
cek_badging() { # $1 label, $2 pola grep
  if grep -q "$2" <<<"$BADGING"; then ok "$1" "$(grep -m1 -o "$2" <<<"$BADGING")"; else bad "$1" "tidak ditemukan ($2)"; fi
}
cek_badging "package"        "package: name='com\.liinz\.keuangan'"
cek_badging "versionCode"    "versionCode='1'"
cek_badging "versionName"    "versionName='1\.0'"
cek_badging "sdkVersion"     "sdkVersion:'24'"
cek_badging "targetSdk"      "targetSdkVersion:'34'"

echo
echo "== 4. Isi APK (unzip -l)"
ENTRI=$(unzip -Z1 "$APK")
cek_entri() { # $1 label, $2 pattern
  if grep -q "$2" <<<"$ENTRI"; then ok "$1" "$(grep -m1 "$2" <<<"$ENTRI")"; else bad "$1" "tidak ada di APK"; fi
}
cek_entri "classes.dex"     '^classes\.dex$'
cek_entri "lib arm64 .so"   '^lib/arm64-v8a/libkeuangan_core\.so$'
cek_entri "assets/index.html" '^assets/index\.html$'
N_SO=$(grep -c '\.so$' <<<"$ENTRI" || true)
if [ "$N_SO" -eq 1 ]; then ok "jumlah .so" "1 (hanya arm64-v8a)"; else bad "jumlah .so" "$N_SO → $(grep '\.so$' <<<"$ENTRI" | tr '\n' ' ')"; fi

echo
echo "== 4b. Widget Beranda (receiver + appwidget-provider + layout)"
MANIFEST_XML=$(aapt2 dump xmltree "$APK" --file AndroidManifest.xml 2>/dev/null || true)
WIDGET_INFO=$(aapt2 dump xmltree "$APK" --file res/xml/widget_info.xml 2>/dev/null || true)
WIDGET_LAYOUT=$(aapt2 dump xmltree "$APK" --file res/layout/widget_beranda.xml 2>/dev/null || true)
RES_TABLE=$(aapt2 dump resources "$APK" 2>/dev/null || true)
RECEIVER=$(grep -A4 'E: receiver' <<<"$MANIFEST_XML" || true)
cek_widget() { # $1 label, $2 pola grep, $3 isi
  if grep -q "$2" <<<"$3"; then ok "$1" "$(grep -m1 -o "$2" <<<"$3" | head -1)"; else bad "$1" "tidak ditemukan ($2)"; fi
}
cek_widget "receiver WidgetProvider" 'name(0x01010003)="\.WidgetProvider"' "$MANIFEST_XML"
cek_widget "receiver exported"       'exported(0x01010010)=true' "$RECEIVER"
cek_widget "aksi APPWIDGET_UPDATE"   'android\.appwidget\.action\.APPWIDGET_UPDATE' "$MANIFEST_XML"
cek_widget "meta-data appwidget"     'android\.appwidget\.provider' "$MANIFEST_XML"
cek_widget "updatePeriodMillis 0"    'updatePeriodMillis(0x01010250)=0' "$WIDGET_INFO"
cek_widget "lebar 2 sel"             'targetCellWidth(0x01010634)=2' "$WIDGET_INFO"
cek_widget "tinggi 1 sel"            'targetCellHeight(0x01010635)=1' "$WIDGET_INFO"
cek_widget "initialLayout"           'initialLayout(0x01010251)=' "$WIDGET_INFO"
cek_widget "res layout widget"       'layout/widget_beranda' "$RES_TABLE"
cek_widget "res appwidget-provider"  'xml/widget_info' "$RES_TABLE"
cek_widget "res latar widget"        'drawable/widget_latar' "$RES_TABLE"
cek_widget "id widgetTotal"          'id/widgetTotal' "$RES_TABLE"
cek_widget "id widgetRincian"        'id/widgetRincian' "$RES_TABLE"
N_TV=$(grep -c 'E: TextView' <<<"$WIDGET_LAYOUT" || true)
if [ "$N_TV" -eq 2 ]; then ok "layout TextView" "$N_TV (total + rincian)"; else bad "layout TextView" "$N_TV (harus 2)"; fi

echo
echo "== 5. Sha file UI di APK = sha sumber"
N_UI=0
while IFS= read -r -d '' f; do
  rel="${f#"$ASSETS"/}"
  src=$(sha256sum "$f" | cut -d' ' -f1)
  apk=$(unzip -p "$APK" "assets/$rel" | sha256sum | cut -d' ' -f1)
  N_UI=$((N_UI + 1))
  if [ "$src" = "$apk" ]; then ok "assets/$rel" "${src:0:16}…"; else bad "assets/$rel" "sumber ${src:0:16}… ≠ APK ${apk:0:16}…"; fi
done < <(find "$ASSETS" -type f -print0 | sort -z)
[ "$N_UI" -gt 0 ] || bad "file UI" "tidak ada file di $ASSETS"
info "sha .so di APK" "$(unzip -p "$APK" lib/arm64-v8a/libkeuangan_core.so | sha256sum | cut -d' ' -f1)"

echo
echo "== 6. Ukuran APK ≤ 6 MB"
BYTE=$(stat -c %s "$APK")
MB=$(awk -v b="$BYTE" 'BEGIN{printf "%.3f", b/1048576}')
if [ "$BYTE" -le "$BATAS_BYTE" ]; then ok "ukuran" "$BYTE byte ($MB MB) ≤ $BATAS_BYTE"; else bad "ukuran" "$BYTE byte ($MB MB) > $BATAS_BYTE"; fi

echo
echo "== 7. Repo bersih dari keystore/password"
KESANTAH=$(cd "$ROOT" && find . \( -name '*.keystore' -o -name '*.jks' -o -name '*pass*' \) 2>/dev/null)
if [ -z "$KESANTAH" ]; then
  ok "find keystore/pass" "kosong"
else
  bad "find keystore/pass" "$(tr '\n' ' ' <<<"$KESANTAH")"
fi
case "$KS" in
  "$ROOT"/*) bad "lokasi keystore" "DI DALAM repo: $KS" ;;
esac
if [ -f "$KS" ]; then
  ok "keystore (di luar repo)" "$KS (mode $(stat -c %a "$KS"))"
else
  bad "keystore (di luar repo)" "tidak ada: $KS"
fi
if [ -d "$ROOT/.git" ]; then
  KOTOR=$(cd "$ROOT" && git status --porcelain | grep -Ei 'keystore|\.jks|pass' || true)
  if [ -z "$KOTOR" ]; then ok "git status" "tidak ada keystore/pass"; else bad "git status" "$(tr '\n' ' ' <<<"$KOTOR")"; fi
else
  info "git status" "bukan repo git → cek lewat find"
fi

echo
echo "APK sha256: $(sha256sum "$APK" | cut -d' ' -f1)"
echo "APK ukuran: $BYTE byte"
if [ "$GAGAL" -eq 0 ]; then echo "AUDIT LULUS: semua gerbang OK"; exit 0; fi
echo "AUDIT GAGAL: $GAGAL gerbang tidak lulus"; exit 1
