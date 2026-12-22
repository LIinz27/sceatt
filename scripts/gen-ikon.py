#!/usr/bin/env python3
"""Generator sketsa launcher icon APK Keuangan (tema Doctor Doom MCU).

Sumber kebenaran untuk docs/ikon/*.png dan ikon launcher terpilih
(android/res/mipmap-*/ic_launcher.png). Semua bentuk digambar sebagai vektor
(poligon/garis tebal) di kanvas 4x (2048 px) lalu di-downsample LANCZOS ke
512, 192 dan 48 px (sketsa) atau 48–192 px (mipmap). Tidak memakai font atau
aset berlisensi apa pun.

Palet = token docs/design.md §2 (8 token). Tidak ada warna di luar palet.

Jalankan:  python3 scripts/gen-ikon.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# --- token warna (docs/design.md §2) ---------------------------------------
BG = "#0E1211"
SURFACE = "#181F1D"
TEXT = "#E9EDE6"
MUTED = "#9CA9A2"
BORDER = "#5F6E66"
GOLD = "#D8AE4E"
CLOAK = "#5FAE7F"
DANGER = "#FF7C6B"

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "ikon"
RES = ROOT / "android" / "res"
# Keputusan Sir 20 Des 2026: opsi 4 "Buku Kas" jadi ikon launcher.
IKON_TERPILIH = "sketsa-4"
# Densitas legacy (tanpa Gradle): mdpi 48 … xxxhdpi 192.
MIPMAP = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]
FINAL = 512
SS = 4
CANVAS = FINAL * SS
U = CANVAS / 100.0  # 1 unit desain = 1% sisi ikon


# --- primitif gambar -------------------------------------------------------
def _pts(pts):
    return [(x * U, y * U) for x, y in pts]


def poly(d, pts, fill):
    d.polygon(_pts(pts), fill=fill)


def rect(d, x0, y0, x1, y1, fill):
    d.rectangle([x0 * U, y0 * U, x1 * U, y1 * U], fill=fill)


def rrect(d, x0, y0, x1, y1, r, fill=None, outline=None, width=0):
    d.rounded_rectangle(
        [x0 * U, y0 * U, x1 * U, y1 * U],
        radius=r * U,
        fill=fill,
        outline=outline,
        width=int(round(width * U)),
    )


def circle(d, cx, cy, r, fill):
    d.ellipse([(cx - r) * U, (cy - r) * U, (cx + r) * U, (cy + r) * U], fill=fill)


def thick(d, p0, p1, t, fill, extend=0.0):
    """Garis tebal sebagai poligon (ujung butt, tegak lurus arah garis)."""
    (x0, y0), (x1, y1) = p0, p1
    dx, dy = x1 - x0, y1 - y0
    L = (dx * dx + dy * dy) ** 0.5
    ux, uy = dx / L, dy / L
    nx, ny = -uy * t / 2, ux * t / 2
    x0, y0 = x0 - ux * extend, y0 - uy * extend
    x1, y1 = x1 + ux * extend, y1 + uy * extend
    poly(
        d,
        [
            (x0 + nx, y0 + ny),
            (x1 + nx, y1 + ny),
            (x1 - nx, y1 - ny),
            (x0 - nx, y0 - ny),
        ],
        fill,
    )


def mirror_x(pts):
    return [(100 - x, y) for x, y in pts]


# --- opsi 1: monogram K di pelat -------------------------------------------
def opsi_1(d):
    """K Pelat Baja"""
    rrect(d, 10, 10, 90, 90, 3, fill=SURFACE, outline=BORDER, width=1.2)
    for cx, cy in ((17, 17), (83, 17), (17, 83), (83, 83)):
        circle(d, cx, cy, 1.1, BORDER)
    # K: batang + dua lengan diagonal, ujung miring (butt cap tegak lurus)
    rect(d, 36, 28, 46, 72, GOLD)
    thick(d, (44, 50), (66, 29), 10.5, GOLD)
    thick(d, (44, 50), (66, 71), 10.5, GOLD)
    # garis pelat di bawah monogram (aksen jubah) — tetap terbaca di 48 px,
    # sudut terjauh (38,77) = 29,5 unit dari pusat (lingkar aman 33,4)
    rect(d, 38, 74, 58, 77, CLOAK)


# --- opsi 2: emblem topeng Doom --------------------------------------------
def opsi_2(d):
    """Topeng Doom"""
    # kerudung/jubah hijau: menutupi puncak kepala lalu melebar ke bahu
    # batas bawah 72 / x 38-62 supaya sudut terjauh 29,5 unit (lingkar aman 33,4)
    poly(d, [(38, 72), (31, 54), (37, 31), (50, 21), (63, 31), (69, 54), (62, 72)], CLOAK)
    # muka topeng: pelat gelap ber-outline terang (BG vs SURFACE terlalu dekat)
    face = [(35, 43), (40, 32), (60, 32), (65, 43), (65, 57), (59, 70), (50, 75), (41, 70), (35, 57)]
    outline = [(50 + (x - 50) * 1.08, 53 + (y - 53) * 1.08) for x, y in face]
    poly(d, outline, MUTED)
    poly(d, face, SURFACE)
    # mata emas: celah bersudut, miring ke dalam (kesan menghakimi)
    eye = [(37, 46), (47, 43), (47, 54), (38, 56)]
    poly(d, eye, GOLD)
    poly(d, mirror_x(eye), GOLD)
    # kisi mulut: 2 bilah tebal, gap lebar (3 bilah melebur di 48 px)
    rect(d, 43, 60, 57, 64, MUTED)
    rect(d, 45, 67, 55, 71, MUTED)


# --- opsi 3: dompet + uang kertas ------------------------------------------
def opsi_3(d):
    """Dompet Besi"""
    # uang kertas hijau menyembul (bagian terlihat: y 27..40)
    rrect(d, 33, 27, 67, 46, 2, fill=CLOAK)
    # pita gelap di area yang benar-benar terlihat, tidak terpotong dompet
    rect(d, 38, 31, 62, 35, BG)
    # badan dompet
    rrect(d, 22, 40, 78, 76, 3, fill=SURFACE, outline=BORDER, width=1.6)
    # garis pelat dalam: inset dari outline supaya tidak menyatu
    rect(d, 29, 53, 71, 55, BORDER)
    # kancing emas: halo BG + ring emas, seluruhnya di dalam badan dompet
    # (halo berhenti di x61.5 / y67.5, outline dalam ada di x76.4)
    circle(d, 52, 65, 9.5, BG)
    circle(d, 52, 65, 7.5, GOLD)
    circle(d, 52, 65, 3, BG)


# --- opsi 4: netral minimalis ----------------------------------------------
def opsi_4(d):
    """Buku Kas"""
    # sampul buku: siluet objek supaya tetap terbaca di 48 px
    # sudut terjauh (31,28) = 29,1 unit dari pusat (lingkar aman 33,4)
    rrect(d, 31, 28, 69, 72, 2, fill=SURFACE, outline=BORDER, width=1.8)
    # punggung buku emas
    rect(d, 31, 28, 38, 72, GOLD)
    # baris catatan di dalam sampul
    rect(d, 44, 37, 65, 42, GOLD)
    rect(d, 44, 49, 59, 54, MUTED)
    rect(d, 44, 61, 54, 66, MUTED)
    # saldo masuk: koin hijau, bukan titik (x 55,5..65,5; garis terpendek berakhir 54)
    circle(d, 60.5, 61, 5, CLOAK)



OPSI = [
    ("sketsa-1", "K Pelat Baja", opsi_1),
    ("sketsa-2", "Topeng Doom", opsi_2),
    ("sketsa-3", "Dompet Besi", opsi_3),
    ("sketsa-4", "Buku Kas", opsi_4),
]


def render_at(fn, size):
    """Gambar di kanvas 4x lalu downsample LANCZOS langsung ke `size` px."""
    img = Image.new("RGB", (CANVAS, CANVAS), BG)
    fn(ImageDraw.Draw(img))
    return img.resize((size, size), Image.LANCZOS)


def render(fn):
    return render_at(fn, FINAL)


def sheet(icons):
    """Lembar banding: setiap opsi 192 px + 48 px di atas wallpaper abu."""
    pad, col_w, ico = 24, 232, 192
    W = pad * 2 + col_w * len(icons)
    H = pad + ico + 16 + 48 + 18 + 48
    img = Image.new("RGB", (W, H), "#313733")
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
    except OSError:
        font = ImageFont.load_default()
    for i, (slug, name, icon) in enumerate(icons):
        x = pad + i * col_w
        img.paste(icon.resize((ico, ico), Image.LANCZOS), (x, pad))
        img.paste(icon.resize((48, 48), Image.LANCZOS), (x, pad + ico + 16))
        d.text((x, pad + ico + 16 + 48 + 8), f"{i + 1}. {name}", fill=TEXT, font=font)
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    icons = []
    for slug, name, fn in OPSI:
        icon = render(fn)
        icon.save(OUT / f"{slug}.png", optimize=True)
        num = slug.split("-")[1]
        for size in (48, 192):
            icon.resize((size, size), Image.LANCZOS).save(
                OUT / f"preview-{num}-{size}.png", optimize=True
            )
        icons.append((slug, name, icon))
    sheet(icons).save(OUT / "preview-semua.png", optimize=True)

    # ikon launcher terpilih → mipmap semua densitas (dipakai AndroidManifest)
    fn = {slug: f for slug, _, f in OPSI}[IKON_TERPILIH]
    for dens, size in MIPMAP:
        p = RES / f"mipmap-{dens}" / "ic_launcher.png"
        p.parent.mkdir(parents=True, exist_ok=True)
        render_at(fn, size).save(p, optimize=True)
        print(f"{p.relative_to(ROOT)!s:46s} {size:4d}x{size:<4d} {p.stat().st_size / 1024:7.2f} KB")

    for p in sorted(OUT.glob("*.png")):
        from PIL import Image as I

        w, h = I.open(p).size
        print(f"{p.name:24s} {w:4d}x{h:<4d} {p.stat().st_size / 1024:7.2f} KB")


if __name__ == "__main__":
    main()
