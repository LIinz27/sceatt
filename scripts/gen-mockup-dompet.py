#!/usr/bin/env python3
"""Generate 3 varian mockup menu fitur Dompet (docs/mockup-dompet/varian-{a,b,c}.html).

Satu sumber data fitur + satu sprite ikon untuk ketiga varian, jadi isi/angka
tidak berbeda antar varian. CSS ada di docs/mockup-dompet/dompet.css (ditulis manual).
Jalankan ulang dari root proyek:  python3 scripts/gen-mockup-dompet.py
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "mockup-dompet"

# ── data contoh (sama dengan angka di docs/mockup & layar app) ────────────────
AKUN = [("blu", "Rp3.120.000"), ("Jago", "Rp1.480.000"), ("GoPay", "Rp250.000")]
SALDO_TOTAL = "Rp4.850.000"

# slug, ikon, judul, meta ringkas (A/B), kelas warna meta, label KPI (C), nilai KPI (C), kelas
FITUR = [
    ("simpanan", "i-saving", "Simpanan", "Rp15,2 jt", "gold", "Simpanan", "Rp15,2 jt", ""),
    ("anggaran", "i-anggaran", "Anggaran", "Sisa Rp1,2 jt", "", "Sisa anggaran", "Rp1,2 jt", ""),
    ("target", "i-target", "Target", "3 aktif", "", "Target aktif", "3", ""),
    ("berulang", "i-repeat", "Berulang", "4 aktif", "", None, None, None),
    ("utang", "i-utang", "Utang & piutang", "Neto +Rp800 rb", "up", "Utang & piutang", "+Rp800 rb", "up"),
    ("laporan", "i-buku", "Laporan", "November", "", None, None, None),
]
KELOMPOK_B = [
    ("Uang", ["simpanan"]),
    ("Perencanaan", ["anggaran", "target", "berulang"]),
    ("Catatan", ["utang", "laporan"]),
]
TX = [
    ("Makan", "blu", "18 Des", "−Rp45.000", "down"),
    ("Gaji", "blu", "17 Des", "+Rp8.500.000", "up"),
    ("Tagihan", "Jago", "16 Des", "−Rp285.000", "down"),
    ("Transport", "GoPay", "15 Des", "−Rp52.000", "down"),
    ("Transfer", "Jago", "14 Des", "+Rp126.000", "up"),
]
IKON = {f[0]: f[1] for f in FITUR}

# ── sprite ikon: Lucide (ISC), grid 24, stroke 2, currentColor ───────────────
SPRITE = """<svg style="display:none" aria-hidden="true">
  <symbol id="i-home" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></symbol>
  <symbol id="i-wallet" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></symbol>
  <symbol id="i-coins" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></symbol>
  <symbol id="i-bell" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></symbol>
  <symbol id="i-plus" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></symbol>
  <symbol id="i-chevron-right" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></symbol>
  <symbol id="i-saving" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1V7a2 2 0 0 0-2-2z"/><path d="M19 5H7a2 2 0 0 0-2 2v2H4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h1v2a2 2 0 0 0 2 2h9"/><circle cx="16" cy="12" r="1"/></symbol>
  <symbol id="i-target" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></symbol>
  <symbol id="i-masuk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 7 7 17"/><path d="M17 17H7V7"/></symbol>
  <symbol id="i-keluar" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 17 10-10"/><path d="M7 7h10v10"/></symbol>
  <!-- 4 ikon baru menu fitur (Lucide ISC, grid 24, stroke 2) -->
  <symbol id="i-anggaran" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z"/><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/></symbol>
  <symbol id="i-utang" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/></symbol>
  <symbol id="i-repeat" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></symbol>
  <symbol id="i-buku" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v14"/><path d="M16 12h2"/><path d="M16 8h2"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/><path d="M6 8h2"/><path d="M6 12h2"/></symbol>
</svg>"""


def ic(ref, cls="ic"):
    return f'<svg class="{cls}" aria-hidden="true"><use href="#{ref}"/></svg>'


def plate(fitur):
    return f'<span class="plate">{ic(IKON[fitur], "ic")}</span>'


# ── potongan bersama ─────────────────────────────────────────────────────────
def appbar():
    return f"""      <header class="appbar">
        <h1 class="appbar__title">Dompet</h1>
        <a class="iconbtn" href="#/dompet/baru/keluar" aria-label="Tambah transaksi">{ic("i-plus", "ic")}</a>
      </header>"""


def saldo_card():
    rows = "".join(
        f'\n          <li class="acct__row"><span class="acct__nama">{n}</span><span class="acct__val">{v}</span></li>'
        for n, v in AKUN
    )
    return f"""        <article class="card">
          <div class="card__head">
            <h2 class="card__title">Saldo akun</h2>
          </div>
          <div>
            <p class="label">Saldo total</p>
            <p class="amt--lg" id="saldoTotal">{SALDO_TOTAL}</p>
          </div>
          <ul class="acct">{rows}
          </ul>
        </article>"""


def filters():
    return """        <div class="filters">
          <div class="field">
            <label class="field__label" for="fBulan">Bulan</label>
            <select class="control" id="fBulan"><option selected>Desember 2026</option></select>
          </div>
          <div class="field">
            <p class="field__label" id="lblFAkun">Akun</p>
            <div class="chips" id="fAkun" role="group" aria-labelledby="lblFAkun">
              <button type="button" class="chip" aria-pressed="true">Semua</button>
              <button type="button" class="chip" aria-pressed="false">blu</button>
              <button type="button" class="chip" aria-pressed="false">Jago</button>
              <button type="button" class="chip" aria-pressed="false">GoPay</button>
            </div>
          </div>
        </div>"""


def tx_list():
    rows = []
    for kat, akun, tgl, amt, warna in TX:
        ikon = "i-masuk" if warna == "up" else "i-keluar"
        rows.append(
            f"""        <a class="row" href="#/dompet/1">
          <span class="row__ic {warna}">{ic(ikon, "ic")}</span>
          <span class="row__main">
            <span class="row__title">{kat}</span>
            <span class="row__meta"><span>{akun}</span><span>{tgl}</span></span>
          </span>
          <span class="row__amt {warna}">{amt}</span>
        </a>"""
        )
    return "\n".join(rows)


def tabbar():
    return f"""  <nav class="tabbar" aria-label="Navigasi utama">
    <a class="tab" href="#/beranda">{ic("i-home", "ic")}Beranda</a>
    <a class="tab" href="#/dompet" aria-current="page">{ic("i-wallet", "ic")}Dompet</a>
    <a class="tab" href="#/emas">{ic("i-coins", "ic")}Emas</a>
    <a class="tab" href="#/notifikasi">{ic("i-bell", "ic")}Notifikasi</a>
  </nav>"""


# ── blok menu per varian ─────────────────────────────────────────────────────
def menu_a():
    tiles = []
    for slug, ikon, judul, meta, warna, *_ in FITUR:
        tiles.append(
            f"""          <a class="va-tile" href="#/{slug}">
            <span class="va-tile__top">{plate(slug)}{ic("i-chevron-right", "ic ic--20 va-tile__chev")}</span>
            <span class="va-tile__txt">
              <span class="va-tile__t">{judul}</span>
              <span class="va-tile__m {warna}">{meta}</span>
            </span>
          </a>"""
        )
    return f"""        <section class="sec" aria-labelledby="hFitur">
          <h2 class="sec__title" id="hFitur">Fitur</h2>
          <div class="va-grid">
{chr(10).join(tiles)}
          </div>
        </section>"""


def row_b(slug, icon_chev=True):
    f = next(x for x in FITUR if x[0] == slug)
    _, _, judul, meta, warna = f[:5]
    chev = f'\n          {ic("i-chevron-right", "ic ic--20 fb-row__chev")}' if icon_chev else ""
    return f"""          <a class="fb-row" href="#/{slug}">
            {plate(slug)}
            <span class="fb-row__main">
              <span class="fb-row__t">{judul}</span>
              <span class="fb-row__m {warna}">{meta}</span>
            </span>{chev}
          </a>"""


def menu_b():
    secs = []
    for nama, slugs in KELOMPOK_B:
        rows = "\n".join(row_b(s) for s in slugs)
        secs.append(
            f"""        <section class="sec" aria-labelledby="hKlp{nama}">
          <h2 class="sec__title" id="hKlp{nama}">{nama}</h2>
          <div class="fb-card">
{rows}
          </div>
        </section>"""
        )
    return "\n".join(secs)


def menu_c():
    kpis = []
    for slug, ikon, judul, meta, warna, label, nilai, kwarna in FITUR:
        if label is None:
            continue
        kpis.append(
            f"""            <div class="vc-kpi__i">
              <span class="vc-kpi__l">{label}</span>
              <span class="vc-kpi__v {kwarna}">{nilai}</span>
            </div>"""
        )
    return f"""        <article class="card" aria-labelledby="hRingkas">
          <div class="card__head">
            <h2 class="card__title" id="hRingkas">Selain saldo</h2>
            <button type="button" class="vc-all" id="btnSemuaFitur" aria-haspopup="dialog" aria-controls="dlgFitur" aria-expanded="false">
              Lihat semua fitur
              {ic("i-chevron-right", "ic ic--16")}
            </button>
          </div>
          <div class="vc-kpi">
{chr(10).join(kpis)}
          </div>
        </article>"""


def dialog_c():
    rows = "\n".join(row_b(s) for s in ["simpanan", "utang", "anggaran", "target", "berulang", "laporan"])
    return f"""<div class="scrim" id="scrim" hidden></div>
<div class="dialog" id="dlgFitur" role="dialog" aria-modal="true" aria-labelledby="dlgFiturJudul" hidden>
  <h2 class="dialog__title" id="dlgFiturJudul">Semua fitur</h2>
  <div class="fd-list">
{rows}
  </div>
  <div class="dialog__actions">
    <button type="button" class="btn btn--secondary" id="btnTutupFitur">Tutup</button>
  </div>
</div>"""


JS_C = """<script>
(function () {
  var dlg = document.getElementById('dlgFitur');
  var scrim = document.getElementById('scrim');
  var buka = document.getElementById('btnSemuaFitur');
  var tutup = document.getElementById('btnTutupFitur');
  function set(open) {
    dlg.hidden = !open; scrim.hidden = !open;
    buka.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { tutup.focus(); } else { buka.focus(); }
  }
  buka.addEventListener('click', function () { set(true); });
  tutup.addEventListener('click', function () { set(false); });
  scrim.addEventListener('click', function () { set(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !dlg.hidden) set(false); });
  // Fokus terperangkap di dialog selama terbuka (pola dialog app §3.4).
  dlg.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    var f = Array.prototype.slice.call(dlg.querySelectorAll('a[href], button')).filter(function (el) { return el.getClientRects().length > 0; });
    if (!f.length) return;
    var i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  });
  if (new URLSearchParams(location.search).get('buka') === '1') { dlg.hidden = false; scrim.hidden = false; buka.setAttribute('aria-expanded', 'true'); }
})();
</script>"""


def page(varian, judul, menu_html, extra_body="", extra_js=""):
    return f"""<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Dompet — {judul} (mockup varian {varian.upper()})</title>
<link rel="stylesheet" href="dompet.css">
</head>
<body>
{SPRITE}

<div class="frame">
  <div class="layar">
    <section class="screen" aria-label="Dompet">
{appbar()}
      <div class="scroll">
{saldo_card()}

{menu_html}

{filters()}

{tx_list()}
      </div>
    </section>
  </div>
{tabbar()}
</div>
{extra_body}{extra_js}
</body>
</html>
"""


VARIAN = {
    "a": ("Grid Pelat", menu_a(), "", ""),
    "b": ("Kelompok", menu_b(), "", ""),
    "c": ("Ringkasan", menu_c(), "\n" + dialog_c(), "\n" + JS_C),
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for k, (judul, menu, body, js) in VARIAN.items():
        html = page(k, judul, menu, body, js)
        p = OUT / f"varian-{k}.html"
        p.write_text(html, encoding="utf-8")
        print(p.relative_to(ROOT), len(html.encode("utf-8")), "B")


if __name__ == "__main__":
    main()
