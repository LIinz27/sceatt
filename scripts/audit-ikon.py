"""Audit angka untuk docs/ikon/*.png: dimensi, ukuran file, palet, radius aman.

Lingkar aman adaptive icon Android (spec resmi):
  - layer foreground 108x108 dp, safe zone = lingkaran 66 dp -> radius 33/108 = 30,6% sisi
  - ikon legacy yang di-mask bulat: mask circle = 72 dp dari 108 -> radius 36/108 = 33,3% sisi
Elemen kunci (emas/hijau/abu/putih) diukur radiusnya dari pusat; latar pelat opsi 1
dikecualikan karena adaptive icon memang boleh punya latar sampai tepi.
"""
import math
from pathlib import Path

from PIL import Image

BASE = Path("/home/liinz/projects/aset-android/docs/ikon")
PALETTE = {
    "bg": "#0E1211", "surface": "#181F1D", "text": "#E9EDE6", "muted": "#9CA9A2",
    "border": "#5F6E66", "primary": "#D8AE4E", "cloak": "#5FAE7F", "danger": "#FF7C6B",
}
PAL = {k: tuple(int(v[i:i + 2], 16) for i in (1, 3, 5)) for k, v in PALETTE.items()}
BG = PAL["bg"]
KEY = ("primary", "cloak", "muted", "text")
SAFE = 33 / 108
MASK = 36 / 108
NOMOR = {
    "sketsa-1.png": "K Pelat Baja",
    "sketsa-2.png": "Topeng Doom",
    "sketsa-3.png": "Dompet Besi",
    "sketsa-4.png": "Buku Kas",
}


def dist(a, b):
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


print("== berkas ==")
names = [f"sketsa-{i}.png" for i in range(1, 5)]
names += [f"preview-{i}-{s}.png" for i in range(1, 5) for s in (48, 192)]
names += ["preview-semua.png"]
for name in names:
    p = BASE / name
    im = Image.open(p)
    print(f"{name:22s} {im.size[0]:4d}x{im.size[1]:<5d}{im.mode:5s} {p.stat().st_size:8d} B "
          f"{p.stat().st_size / 1024:7.2f} KB")

print("\n== palet & radius (512 px) ==")
print(f"lingkar aman {SAFE * 100:.1f}% sisi ({SAFE * 512:.0f} px) | mask circle {MASK * 100:.1f}% ({MASK * 512:.0f} px)")
for i in range(1, 5):
    p = BASE / f"sketsa-{i}.png"
    im = Image.open(p).convert("RGB")
    W, H = im.size
    px = list(im.get_flattened_data()) if hasattr(im, "get_flattened_data") else list(im.getdata())
    exact = sum(1 for c in px if c in PAL.values())
    worst, worst_c = 0, None
    for c in set(px):
        dd = dist(c, min(PAL.values(), key=lambda t: dist(c, t)))
        if dd > worst:
            worst, worst_c = dd, c
    c0 = (W - 1) / 2
    key_max, key_at = 0, None
    for y in range(H):
        for x in range(W):
            c = im.getpixel((x, y))
            if min(dist(c, PAL[k]) for k in KEY) < 40:
                r = math.hypot(x - c0, y - c0)
                if r > key_max:
                    key_max, key_at = r, (x, y, "#%02X%02X%02X" % c)
    print(f"\nsketsa-{i}.png ({NOMOR[p.name]}): {len(set(px))} warna unik, "
          f"piksel tepat token {exact / len(px) * 100:.2f}%, jarak warna terburuk {worst:.1f}/441 "
          f"({worst_c})")
    print(f"  radius elemen kunci {key_max:.1f} px = {key_max / W * 100:.1f}% sisi di "
          f"x={key_at[0]} y={key_at[1]} ({key_at[2]}) -> "
          f"{'MASUK' if key_max <= SAFE * W else ('masuk mask' if key_max <= MASK * W else 'KELUAR mask')}"
          f" (aman {SAFE * W:.0f} px, mask {MASK * W:.0f} px)")
