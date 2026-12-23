/* Keuangan UI. Tanpa modul ES (origin file://): IIFE, tanpa fetch/XHR. Semua data lewat NativeBridge. */
(function () {
  'use strict';

  var BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var BULAN_PENDEK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  // ── format angka & tanggal ───────────────────────────────────────────────

  function kelompok(n) {
    var s = String(Math.abs(n));
    var out = '';
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 === 0) out += '.';
      out += s.charAt(i);
    }
    return out;
  }

  function rp(n) {
    if (typeof n !== 'number' || !isFinite(n)) n = 0;
    n = Math.trunc(n);
    return (n < 0 ? '−' : '') + 'Rp' + kelompok(n);
  }

  function rpTanda(n) {
    return n > 0 ? '+' + rp(n) : rp(n);
  }

  function desimal(x) {
    return String(x).replace('.', ',');
  }

  function gram(mg) {
    var g = Math.trunc(mg || 0) / 1000;
    var s = g.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    return s.replace('.', ',') + ' g';
  }

  function keDate(iso) {
    if (!iso) return null;
    var s = String(iso).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s = s + 'T00:00:00'; // tanggal kalender → tengah malam lokal
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) s = s.replace(' ', 'T') + 'Z'; // DB menyimpan UTC
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  function tanggalPendek(iso) {
    var d = keDate(iso);
    if (!d) return '';
    return d.getDate() + ' ' + BULAN_PENDEK[d.getMonth()] + ' ' + d.getFullYear();
  }

  function tanggalWaktu(iso) {
    var d = keDate(iso);
    if (!d) return '';
    var jam = ('0' + d.getHours()).slice(-2) + '.' + ('0' + d.getMinutes()).slice(-2);
    return tanggalPendek(iso) + ' ' + jam;
  }

  function namaBulan(bulan) {
    if (typeof bulan !== 'string' || bulan.length < 7) return 'Bulan ini';
    var i = parseInt(bulan.slice(5, 7), 10) - 1;
    if (i < 0 || i > 11) return 'Bulan ini';
    return BULAN_PANJANG[i] + ' ' + bulan.slice(0, 4);
  }

  function bulanLokal() {
    return hariIni().slice(0, 7);
  }

  function hariIni() {
    // Satu-satunya sumber tanggal "hari ini". Test UI menginjeksi
    // window.__TANGGAL_UJI__ supaya hasil tidak bergantung tanggal sistem.
    if (window.__TANGGAL_UJI__) return String(window.__TANGGAL_UJI__);
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  // ── bridge ───────────────────────────────────────────────────────────────

  var Bridge = {
    ada: function () {
      return !!(window.NativeBridge && typeof window.NativeBridge.call === 'function');
    },
    call: function (method, payload) {
      if (!Bridge.ada()) throw new Error('NativeBridge tidak tersedia');
      var mentah = window.NativeBridge.call(method, JSON.stringify(payload || {}));
      var jawab = null;
      try {
        jawab = JSON.parse(mentah);
      } catch (e) {
        throw new Error('Jawaban bridge bukan JSON');
      }
      if (!jawab || jawab.ok !== true) {
        var err = (jawab && jawab.error) || {};
        var galat = new Error(err.message || 'Panggilan bridge gagal');
        galat.code = err.code || 'DB_ERROR';
        throw galat;
      }
      return jawab.data;
    }
  };

  // ── util DOM ─────────────────────────────────────────────────────────────

  function $(id) {
    return document.getElementById(id);
  }

  function tampil(el, ya) {
    if (el) el.hidden = !ya;
  }

  function kosongkan(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  }

  function el(tag, cls, teks) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (teks !== undefined && teks !== null) e.textContent = teks;
    return e;
  }

  // ── draft form (isi form selamat dari pindah aplikasi / proses dimatikan) ─
  // Android boleh membunuh proses saat app ke background → WebView reload dan
  // state JS hilang. Setiap input form ditulis ke localStorage (kunci per form
  // + id, jadi draft transaksi baru tidak bercampur dengan draft ubah #11),
  // lalu dipulihkan saat form dibuka lagi. Draft lebih tua dari 24 jam dibuang
  // supaya isian kuno tidak muncul mengejutkan. Kunci rute terakhir menyimpan
  // halaman yang sedang dibuka: tanpa itu reload selalu kembali ke Beranda.

  var UMUR_DRAFT_MS = 24 * 60 * 60 * 1000;
  var KUNCI_RUTE = 'keuangan.rute';

  function bacaDraft(kunci) {
    var mentah = null;
    try {
      mentah = localStorage.getItem(kunci);
    } catch (e) {
      return null; // localStorage tidak tersedia: draft dimatikan, app tetap jalan
    }
    if (!mentah) return null;
    var d = null;
    try {
      d = JSON.parse(mentah);
    } catch (e) {
      d = null;
    }
    if (!d || typeof d.waktu !== 'number' || !d.nilai || typeof d.nilai !== 'object' ||
        Date.now() - d.waktu > UMUR_DRAFT_MS) {
      tulisDraft(kunci, null); // rusak atau kedaluwarsa: buang, jangan pulihkan
      return null;
    }
    return d;
  }

  function tulisDraft(kunci, d) {
    try {
      if (d) localStorage.setItem(kunci, JSON.stringify(d));
      else localStorage.removeItem(kunci);
    } catch (e) { /* penyimpanan penuh/dimatikan: abaikan, form tetap bisa dipakai */ }
  }

  function umurTeks(waktu) {
    var menit = Math.floor((Date.now() - waktu) / 60000);
    if (!(menit >= 0)) return '';
    if (menit < 1) return 'baru saja';
    if (menit < 60) return menit + ' menit lalu';
    return Math.floor(menit / 60) + ' jam lalu';
  }

  // Satu draft = satu form. o = { nama, stripId, ambil, pasang, kosongkan? }.
  // ambil() mengumpulkan nilai field (termasuk state chip/segmen yang bukan
  // input); pasang(nilai) mengembalikannya; kosongkan() mereset form saat
  // draft dibuang user.
  function buatDraft(o) {
    // o.nama boleh string atau fungsi: kunci harus mengikuti id form yang
    // sedang dibuka (draft "transaksi baru" ≠ draft "ubah transaksi #11").
    function kunci() {
      return 'keuangan.draft.' + (typeof o.nama === 'function' ? o.nama() : o.nama);
    }
    var d = {
      terakhir: null,
      kunciTerakhir: null,
      buka: function () {
        d.kunciTerakhir = kunci();
        var isi = bacaDraft(d.kunciTerakhir);
        d.terakhir = isi ? JSON.stringify(isi.nilai) : null;
        tampil($(o.stripId), !!isi);
        if (!isi) return;
        $(o.stripId + 'Txt').textContent = 'Draft dipulihkan (' + umurTeks(isi.waktu) + ')';
        o.pasang(isi.nilai);
      },
      catat: function () {
        var nilai = o.ambil();
        // Semua field kosong (form baru / setelah reset) = tidak ada draft.
        var adaIsi = o.penting ? o.penting(nilai) : Object.keys(nilai).some(function (k) {
          var v = nilai[k];
          return v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && !v.length);
        });
        if (!adaIsi) {
          if (d.terakhir !== null) d.hapus();
          return;
        }
        var s = JSON.stringify(nilai);
        if (s === d.terakhir) return; // isi sama: jangan tulis ulang (dan perbarui umur)
        d.terakhir = s;
        tulisDraft(d.kunciTerakhir, { waktu: Date.now(), nilai: nilai });
      },
      hapus: function () {
        d.terakhir = null;
        tulisDraft(d.kunciTerakhir || kunci(), null);
        tampil($(o.stripId), false);
      },
      buang: function () {
        d.hapus();
        if (o.kosongkan) o.kosongkan();
      }
    };
    var strip = $(o.stripId);
    if (strip) {
      strip.querySelector('button').addEventListener('click', function (ev) {
        ev.stopPropagation(); // jangan sampai handler form mencatat ulang draft yang baru dibuang
        d.buang();
      });
    }
    return d;
  }

  function pantauDraft(formId, d) {
    var f = $(formId);
    if (!f) return;
    f.addEventListener('input', d.catat);
    f.addEventListener('change', d.catat);
    // Chip akun / segmen jenis bukan input: klik mereka mengubah state form.
    f.addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('.chip, .seg__btn')) d.catat();
    });
  }

  function bacaRuteTerakhir() {
    var d = bacaDraft(KUNCI_RUTE);
    return d && typeof d.nilai.hash === 'string' ? d.nilai.hash : '';
  }

  function simpanRute(hash) {
    // Rute ikut umur draft: buka app besok dan jangan dilempar ke form kemarin.
    tulisDraft(KUNCI_RUTE, { waktu: Date.now(), nilai: { hash: hash || '' } });
  }

  // ── beranda ──────────────────────────────────────────────────────────────

  var timerMuat = null;
  var ruteSekarang = 'beranda';

  function setBadge(n) {
    var teks = n > 99 ? '99+' : String(n);
    ['bellBadge', 'tabBadge'].forEach(function (id) {
      var b = $(id);
      if (!b) return;
      b.textContent = teks;
      b.hidden = !(n > 0);
    });
  }

  function tampilkanLoading() {
    var total = $('totalKekayaan');
    kosongkan(total);
    total.appendChild(el('span', 'skel skel--xl'));
    $('totalMeta').textContent = 'Memuat…';
    tampil($('totalRincian'), false);
    tampil($('notifStrip'), false);
    tampil($('izinStrip'), false);
    tampil($('berandaLoading'), true);
    tampil($('berandaData'), false);
    tampil($('berandaKosong'), false);
    tampil($('berandaError'), false);
    tampil($('berandaQuick'), false);
    tampil($('berandaUtang'), false);
  }

  function renderBeranda(d) {
    var sp = d.simpanan || {};
    var ut = d.utang || {};
    var adaUtang = (ut.piutang || 0) > 0 || (ut.utang || 0) > 0;
    var kosong = d.total_kekayaan === 0 && d.emas.gram_mg === 0 && (sp.jumlah || 0) === 0 &&
      d.bulan_ini.pemasukan === 0 && d.bulan_ini.pengeluaran === 0 && !adaUtang;

    $('totalKekayaan').textContent = rp(d.total_kekayaan);
    $('totalMeta').textContent = kosong ? 'Dompet, emas, dan simpanan belum diisi' : 'Dompet + emas + simpanan, per ' + tanggalPendek(hariIni());
    // Rincian asal angka total (360 px: boleh wrap, angka utuh).
    var rincian = $('totalRincian');
    rincian.textContent = 'Dompet ' + rp(d.dompet_total) + ' · Emas ' + rp(d.emas.nilai) + ' · Simpanan ' + rp(sp.nilai || 0);
    tampil(rincian, !kosong);

    $('dompetTotal').textContent = rp(d.dompet_total);
    var ul = $('acctRows');
    kosongkan(ul);
    (d.saldo || []).forEach(function (a) {
      var li = el('li', 'acct__row');
      li.appendChild(el('span', 'acct__nama', a.nama));
      li.appendChild(el('span', 'acct__val num', rp(a.saldo)));
      ul.appendChild(li);
    });

    $('emasGram').textContent = gram(d.emas.gram_mg);
    $('emasModal').textContent = rp(d.emas.modal);
    var adaHarga = !!d.harga;
    $('emasNilai').textContent = adaHarga ? rp(d.emas.nilai) : '—';

    var selisih = $('emasSelisih');
    if (adaHarga) {
      var persen = d.emas.persen;
      var persenTeks = '';
      if (persen !== null && persen !== undefined) {
        persenTeks = ' (' + (persen > 0 ? '+' : persen < 0 ? '−' : '') + desimal(Math.abs(persen)) + '%)';
      }
      selisih.textContent = rpTanda(Math.trunc(d.emas.selisih)) + persenTeks;
      selisih.className = 'amt amt--md ' + (d.emas.selisih > 0 ? 'up' : d.emas.selisih < 0 ? 'down' : '');
      tampil(selisih, true);
    } else {
      tampil(selisih, false);
    }

    tampil($('emasHarga'), adaHarga);
    tampil($('emasSumber'), adaHarga);
    tampil($('emasTanpaHarga'), !adaHarga);
    if (adaHarga) {
      $('emasHarga').textContent = 'Beli ' + rp(d.harga.harga_beli) + ', buyback ' + rp(d.harga.harga_buyback) + ' per gram';
      $('emasSumber').textContent = 'Sumber: ' + (d.harga.sumber || 'UBS') +
        (d.harga.diambil_at ? ', ' + tanggalWaktu(d.harga.diambil_at) : '');
    }

    $('simpananNilai').textContent = rp(sp.nilai || 0);
    $('simpananBungaBulan').textContent = rp(sp.bunga_bulan_ini || 0);
    $('simpananPokok').textContent = rp(sp.pokok || 0);
    $('simpananBungaBerjalan').textContent = rp(sp.bunga_bersih || 0);
    var dekat = sp.jatuh_tempo || [];
    tampil($('simpananJatuhStrip'), dekat.length > 0);
    if (dekat.length) {
      $('simpananJatuhTxt').textContent = dekat.map(function (s) {
        return s.nama + ' ' + (s.hari_lagi < 0 ? 'lewat ' + (-s.hari_lagi) + ' hari' : s.hari_lagi + ' hari lagi') +
          (s.tanggal ? ' (' + tanggalPendek(s.tanggal) + ')' : '');
      }).join(' · ');
    }

    // Utang/piutang: bukan kekayaan, jadi hanya kartu terpisah (bila ada).
    tampil($('berandaUtang'), adaUtang);
    if (adaUtang) {
      $('utBerPiutang').textContent = rp(ut.piutang || 0);
      $('utBerUtang').textContent = rp(ut.utang || 0);
      $('utBerMeta').textContent = 'Selisih ' + rpTanda(ut.saldo || 0) +
        (ut.dekat_jatuh_tempo > 0 ? ' · ' + ut.dekat_jatuh_tempo + ' mendekati/lewat jatuh tempo' : '');
    }

    $('bulanJudul').textContent = namaBulan(d.bulan);
    $('sumMasuk').textContent = '+' + rp(d.bulan_ini.pemasukan);
    $('sumKeluar').textContent = '−' + rp(d.bulan_ini.pengeluaran);
    var sisa = d.bulan_ini.sisa;
    var elSisa = $('sumSisa');
    elSisa.textContent = rpTanda(sisa);
    elSisa.className = 'amt ' + (sisa >= 0 ? 'up' : 'down');

    var n = d.notif_menunggu || 0;
    setBadge(n);
    if (n > 0) {
      $('notifStripTxt').textContent = n + ' usulan transaksi dari notifikasi perlu dikonfirmasi';
      tampil($('notifStrip'), true);
    } else {
      tampil($('notifStrip'), false);
    }
    // Banner izin (spec R4): akses notifikasi dicabut/dimatikan → Beranda tetap memberi jalan.
    tampil($('izinStrip'), !izinNotifAktif());

    tampil($('berandaLoading'), false);
    tampil($('berandaData'), !kosong);
    tampil($('berandaKosong'), kosong);
    tampil($('berandaError'), false);
    tampil($('berandaQuick'), true);
  }

  function tampilErrorBeranda(e) {
    $('totalKekayaan').textContent = '—';
    $('totalMeta').textContent = 'Gagal memuat';
    tampil($('totalRincian'), false);
    setBadge(0);
    tampil($('notifStrip'), false);
    tampil($('izinStrip'), false);
    tampil($('berandaLoading'), false);
    tampil($('berandaData'), false);
    tampil($('berandaKosong'), false);
    tampil($('berandaQuick'), false);
    tampil($('berandaUtang'), false);
    tampil($('targetCard'), false);
    $('berandaErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
    tampil($('berandaError'), true);
  }

  function muatBeranda() {
    var d;
    try {
      d = Bridge.call('ringkasan', { bulan: bulanLokal() });
    } catch (e) {
      tampilErrorBeranda(e);
      return;
    }
    renderBeranda(d);
    muatAnggaranRingkas();
    muatTagihanBeranda();
    muatTargetRingkas();
  }

  function bukaBeranda() {
    tampilkanLoading();
    if (timerMuat) clearTimeout(timerMuat);
    // setTimeout supaya state loading sempat ter-render sebelum panggilan sinkron.
    timerMuat = setTimeout(function () {
      timerMuat = null;
      if (ruteSekarang !== 'beranda') return;
      muatBeranda();
    }, 30);
  }

  // ── dompet ──────────────────────────────────────────────────────────────

  var KAT_SARAN = ['Makan', 'Transport', 'Belanja', 'Tagihan', 'Gaji', 'Transfer', 'Hiburan', 'Kesehatan'];
  var dompet = { akun: [], tx: [], bulan: null, akunId: null };
  var form = { id: null, jenis: 'keluar', akunId: null };

  // Draft form transaksi: kunci per id (baru vs ubah #11 terpisah).
  var draftTx = buatDraft({
    nama: function () { return form.id ? 'tx.' + form.id : 'tx.baru'; },
    stripId: 'draftTx',
    ambil: function () {
      return {
        jenis: form.jenis,
        nominal: $('inNominal').value,
        kat: $('inKat').value,
        akun: form.akunId,
        tgl: $('inTgl').value,
        catatan: $('inCatatan').value
      };
    },
    // Tanggal selalu terisi: draft hanya berarti bila ada nominal/kategori/catatan.
    penting: function (n) { return n.nominal !== '' || n.kat !== '' || n.catatan !== ''; },
    pasang: function (n) {
      form.akunId = n.akun != null ? n.akun : null;
      setJenis(n.jenis === 'masuk' ? 'masuk' : 'keluar');
      $('inNominal').value = n.nominal || '';
      $('inKat').value = n.kat || '';
      $('inTgl').value = n.tgl || hariIni();
      $('inCatatan').value = n.catatan || '';
      renderChipAkunForm();
      renderChipKat();
    },
    kosongkan: function () { renderRute(); } // buka ulang rute = form bersih
  });

  function rpJenis(n, jenis) {
    return (jenis === 'masuk' ? '+' : '−') + rp(Math.abs(n));
  }

  function isiChip(wadah, daftar, aktif, onPilih) {
    kosongkan(wadah);
    daftar.forEach(function (x) {
      var b = el('button', 'chip', x.label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(x.value === aktif));
      b.addEventListener('click', function () {
        onPilih(x.value);
      });
      wadah.appendChild(b);
    });
  }

  function muatAkun() {
    dompet.akun = Bridge.call('akunList', {}) || [];
  }

  function renderAkun() {
    var ul = $('dompetAcctRows');
    kosongkan(ul);
    var total = 0;
    dompet.akun.forEach(function (a) {
      total += a.saldo || 0;
      var li = el('li', 'acct__row');
      li.appendChild(el('span', 'acct__nama', a.nama));
      li.appendChild(el('span', 'acct__val num', rp(a.saldo)));
      ul.appendChild(li);
    });
    $('dompetSaldoTotal').textContent = rp(total);
  }

  function daftarAkunChip(tanpaSemua) {
    var d = dompet.akun.map(function (a) {
      return { value: a.id, label: a.nama };
    });
    if (!tanpaSemua) d = [{ value: null, label: 'Semua' }].concat(d);
    return d;
  }

  function renderChipFilter() {
    isiChip($('fAkun'), daftarAkunChip(false), dompet.akunId, function (v) {
      dompet.akunId = v;
      renderChipFilter();
      muatDaftar();
    });
  }

  function renderChipAkunForm() {
    isiChip($('chipsAkun'), daftarAkunChip(true), form.akunId, function (v) {
      form.akunId = v;
      renderChipAkunForm();
    });
  }

  function renderChipKat() {
    var aktif = $('inKat').value.trim();
    isiChip($('chipsKat'), KAT_SARAN.map(function (k) {
      return { value: k, label: k };
    }), aktif, function (v) {
      $('inKat').value = v;
      renderChipKat();
    });
  }

  function renderTx() {
    var box = $('txList');
    kosongkan(box);
    dompet.tx.forEach(function (t) {
      var masuk = t.jenis === 'masuk';
      var a = el('a', 'row');
      a.href = '#/dompet/' + t.id;
      var ic = el('span', 'row__ic ' + (masuk ? 'up' : 'down'));
      ic.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-' + (masuk ? 'masuk' : 'keluar') + '"/></svg>';
      var main = el('span', 'row__main');
      main.appendChild(el('span', 'row__title', t.kategori));
      var meta = el('span', 'row__meta');
      meta.appendChild(el('span', null, t.akun || ''));
      meta.appendChild(el('span', null, tanggalPendek(t.tanggal)));
      main.appendChild(meta);
      a.appendChild(ic);
      a.appendChild(main);
      a.appendChild(el('span', 'row__amt ' + (masuk ? 'up' : 'down'), rpJenis(t.nominal, t.jenis)));
      box.appendChild(a);
    });
    tampil($('txKosong'), dompet.tx.length === 0 && $('dompetError').hidden);
  }

  function tampilErrorDompet(e) {
    $('dompetErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
    tampil($('dompetError'), true);
  }

  function muatDaftar() {
    tampil($('dompetError'), false);
    try {
      dompet.tx = Bridge.call('transaksiList', { bulan: dompet.bulan || null, akun_id: dompet.akunId }) || [];
    } catch (e) {
      dompet.tx = [];
      tampilErrorDompet(e);
    }
    renderTx();
  }

  function setMenuFitur(id, teks, warna) {
    var m = $(id);
    m.textContent = teks || '-';
    m.className = 'va-tile__m' + (warna ? ' ' + warna : '');
  }

  // Angka ringkas kartu menu fitur Dompet (varian A). Non-kritis: sumber gagal
  // atau kosong → kartu tetap tampil dengan "-", tidak memunculkan alert error.
  function muatMenuFitur() {
    var hari = hariIni();
    try {
      var sp = Bridge.call('simpananList', { tanggal: hari });
      setMenuFitur('mfSimpanan', sp && sp.ringkasan ? rp(sp.ringkasan.nilai) : '-', 'gold');
    } catch (e) { setMenuFitur('mfSimpanan', '-', 'gold'); }
    try {
      var st = Bridge.call('statusAnggaran', { bulan: bulanLokal() }) || [];
      if (st.length) {
        var sisa = 0;
        st.forEach(function (s) { sisa += s.sisa || 0; });
        setMenuFitur('mfAnggaran', (sisa < 0 ? 'Lewat ' : 'Sisa ') + rp(Math.abs(sisa)), sisa < 0 ? 'down' : '');
      } else setMenuFitur('mfAnggaran', '-', '');
    } catch (e) { setMenuFitur('mfAnggaran', '-', ''); }
    try {
      var tg = Bridge.call('targetList', { tanggal: hari });
      var nTg = (tg && tg.items ? tg.items : []).filter(function (t) { return t.aktif; }).length;
      setMenuFitur('mfTarget', nTg + ' aktif', '');
    } catch (e) { setMenuFitur('mfTarget', '-', ''); }
    try {
      var br = Bridge.call('berulangList', { tanggal: hari });
      var nBr = (br && br.items ? br.items : []).filter(function (b) { return b.aktif; }).length;
      setMenuFitur('mfBerulang', nBr + ' aktif', '');
    } catch (e) { setMenuFitur('mfBerulang', '-', ''); }
    try {
      var ut = Bridge.call('utangList', { tanggal: hari });
      if (ut && ut.ringkasan) {
        var saldo = ut.ringkasan.saldo || 0;
        setMenuFitur('mfUtang', 'Neto ' + rpTanda(saldo), saldo > 0 ? 'up' : saldo < 0 ? 'down' : '');
      } else setMenuFitur('mfUtang', '-', '');
    } catch (e) { setMenuFitur('mfUtang', '-', ''); }
    setMenuFitur('mfLaporan', namaBulan(bulanLokal()), '');
  }

  function bukaDompet() {
    tampil($('dompetError'), false);
    muatMenuFitur();
    if (dompet.bulan === null) dompet.bulan = bulanLokal();
    try {
      muatAkun();
      isiPilihanBulan();
    } catch (e) {
      dompet.akun = [];
      renderAkun();
      renderChipFilter();
      dompet.tx = [];
      tampilErrorDompet(e);
      renderTx();
      return;
    }
    renderAkun();
    renderChipFilter();
    muatDaftar();
  }

  // Pilihan bulan diturunkan dari data (transaksiList tanpa filter), jadi bulan lama
  // tetap bisa dicapai tanpa API baru.
  function isiPilihanBulan() {
    var set = {};
    try {
      (Bridge.call('transaksiList', { bulan: null, akun_id: null }) || []).forEach(function (t) {
        if (typeof t.tanggal === 'string' && t.tanggal.length >= 7) set[t.tanggal.slice(0, 7)] = true;
      });
    } catch (e) {
      // non-kritis: minimal bulan yang sedang dipilih tetap ada
    }
    set[bulanLokal()] = true;
    if (dompet.bulan) set[dompet.bulan] = true;

    var sel = $('fBulan');
    kosongkan(sel);
    var semua = el('option', null, 'Semua bulan');
    semua.value = '';
    sel.appendChild(semua);
    Object.keys(set).sort().reverse().forEach(function (b) {
      var o = el('option', null, namaBulan(b));
      o.value = b;
      sel.appendChild(o);
    });
    sel.value = dompet.bulan || '';
  }

  // ── form transaksi ──────────────────────────────────────────────────────

  function setJenis(j) {
    form.jenis = j;
    $('segMasuk').setAttribute('aria-pressed', String(j === 'masuk'));
    $('segKeluar').setAttribute('aria-pressed', String(j === 'keluar'));
  }

  function bersihkanErrorTx() {
    ['Nominal', 'Kat', 'Akun'].forEach(function (k) {
      $('fld' + k).classList.remove('is-error');
      $('err' + k).hidden = true;
    });
    tampil($('txFormError'), false);
  }

  function errField(nama, pesan) {
    $('fld' + nama).classList.add('is-error');
    $('err' + nama + 'Txt').textContent = pesan;
    tampil($('err' + nama), true);
  }

  // ── nominal rupiah: satu fungsi normalisasi untuk semua input nominal ────
  // Aturan: titik = pemisah ribuan (hanya bila tiap grup setelahnya 3 digit),
  // koma = desimal (maks 2 digit). Rupiah integer → dibulatkan half up.
  //   "5050000" → 5050000     "5.050.000" → 5050000    "Rp5.050.000" → 5050000
  //   "5.050.000,50" → 5050001 (half up)               "5050000,5" → 5050001
  // Ditolak (NaN): kosong, ada huruf/simbol/negatif, "5.05.0" (grup bukan 3 digit),
  //   "5,000,000" (lebih dari satu koma), "5,123" (desimal > 2 digit).
  function nominalDariTeks(teks) {
    var s = String(teks == null ? '' : teks).trim();
    if (/^rp/i.test(s)) s = s.replace(/^rp\.?\s*/i, '');
    if (/\s/.test(s)) return NaN; // spasi di tengah angka ambigu ("5 000")
    if (!/^\d[\d.,]*$/.test(s)) return NaN; // kosong, huruf, tanda minus, simbol lain
    var bagian = s.split(',');
    if (bagian.length > 2) return NaN; // lebih dari satu koma
    var bulat = bagian[0];
    var desimal = bagian.length === 2 ? bagian[1] : null;
    if (desimal !== null && (!/^\d{1,2}$/.test(desimal))) return NaN; // koma tanpa digit / > 2 digit
    // Titik hanya tiap 3 digit setelah grup pertama; tanpa titik bebas panjang.
    if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(bulat)) return NaN;
    var ringgit = parseInt(bulat.replace(/\./g, ''), 10);
    if (!isFinite(ringgit) || ringgit > 9007199254740991) return NaN; // di luar integer aman JS
    // Half up: ,5 → naik. Digit desimal dihitung sebagai pecahan 2 digit (",5" = 50 sen).
    var sen = desimal ? parseInt((desimal + '0').slice(0, 2), 10) : 0;
    return ringgit + (sen >= 50 ? 1 : 0);
  }

  // Format hidup saat mengetik: digit dikelompokkan dengan titik tiap 3 dari
  // kanan, koma desimal dipertahankan. Bentuk yang memang salah dan bukan lagi
  // sedang diketik ("5.05.0", "5,000,000", "5,123", "-500") TIDAK dirapikan:
  // teks dibiarkan (huruf dibuang) supaya validasi akhir menolaknya dengan pesan.
  function formatNominalTeks(teks) {
    var s = String(teks == null ? '' : teks);
    var neg = /^\s*-/.test(s) ? '-' : '';
    var isi = s.replace(/[^\d.,]/g, '');
    var koma = isi.indexOf(',');
    var bulatTeks = koma >= 0 ? isi.slice(0, koma) : isi;
    var desimal = koma >= 0 ? isi.slice(koma + 1).replace(/\D/g, '') : null;
    // Salah bila ada koma kedua atau desimal lebih dari 2 digit.
    if ((koma >= 0 && isi.indexOf(',', koma + 1) >= 0) || (desimal !== null && desimal.length > 2)) {
      return neg + isi;
    }
    // Salah bila grup titik yang sudah selesai bukan 3 digit (mis. "5.05.0"):
    // grup terakhir dianggap belum selesai (sedang diketik).
    var grup = bulatTeks.split('.');
    for (var i = 0; i < grup.length - 1; i++) {
      var panjangOk = i === 0 ? grup[0].length >= 1 && grup[0].length <= 3 : grup[i].length === 3;
      if (!panjangOk) return neg + isi;
    }
    var out = bulatTeks.replace(/\D/g, '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return neg + (desimal === null ? out : out + ',' + desimal);
  }

  // Pasang format hidup pada satu input nominal. Nilai mentah (digit + koma)
  // tetap yang dibaca ulang oleh nominalDariTeks; posisi kursor dijaga dengan
  // menghitung jumlah digit sebelum kursor.
  function pasangFormatNominal(input) {
    if (!input) return;
    input.addEventListener('input', function () {
      var mulai = input.selectionStart;
      var kiri = input.value.slice(0, mulai);
      var digitKiri = kiri.replace(/\D/g, '').length;
      var komaKiri = kiri.indexOf(',') >= 0;
      var baru = formatNominalTeks(input.value);
      input.value = baru;
      var pos = 0;
      var dilihat = 0;
      while (pos < baru.length && dilihat < digitKiri) {
        if (/\d/.test(baru.charAt(pos))) dilihat++;
        pos++;
      }
      if (komaKiri) {
        var ik = baru.indexOf(',');
        if (ik >= 0) pos = Math.max(pos, ik + 1);
      }
      if (pos > baru.length) pos = baru.length;
      try { input.setSelectionRange(pos, pos); } catch (e) { /* input tanpa dukungan seleksi */ }
    });
  }

  function bacaNominal() {
    return nominalDariTeks($('inNominal').value);
  }

  // Nominal rupiah dari elemen input mana pun (form transaksi, harga emas).
  // (Form emas punya input sendiri; dulu ia salah membaca #inNominal milik form transaksi.)
  function bacaRupiah(id) {
    return nominalDariTeks($(id).value);
  }

  function bukaForm(data) {
    form.id = data.id || null;
    form.akunId = data.akun_id != null ? data.akun_id : null;
    setJenis(data.jenis === 'masuk' ? 'masuk' : 'keluar');
    $('txFormTitle').textContent = form.id ? 'Ubah transaksi' : (form.jenis === 'masuk' ? 'Catat pemasukan' : 'Catat pengeluaran');
    $('inNominal').value = data.nominal != null ? formatNominalTeks(String(data.nominal)) : '';
    $('inKat').value = data.kategori || '';
    $('inTgl').value = data.tanggal || hariIni();
    $('inCatatan').value = data.catatan || '';
    $('txBack').setAttribute('href', '#/dompet');
    tampil($('txHapus'), !!form.id);
    bersihkanErrorTx();
    if (!dompet.akun.length) {
      try {
        muatAkun();
      } catch (e) {
        dompet.akun = [];
        $('txFormErrorTxt').textContent = (e && e.message) ? e.message : 'Gagal memuat akun.';
        tampil($('txFormError'), true);
      }
    }
    renderChipAkunForm();
    renderChipKat();
    draftTx.buka();
  }

  function bukaFormRute(bagian) {
    if (bagian[1] === 'baru') {
      bukaForm({ jenis: bagian[2] === 'masuk' ? 'masuk' : 'keluar' });
      return;
    }
    var id = parseInt(bagian[1], 10);
    var t = null;
    dompet.tx.forEach(function (x) {
      if (x.id === id) t = x;
    });
    if (!t) {
      try {
        var semua = Bridge.call('transaksiList', { bulan: null, akun_id: null }) || [];
        semua.forEach(function (x) {
          if (x.id === id) t = x;
        });
      } catch (e) {
        t = null;
      }
    }
    if (!t) {
      location.hash = '#/dompet';
      return;
    }
    bukaForm(t);
  }

  function simpanTx() {
    bersihkanErrorTx();
    var n = bacaNominal();
    var kat = $('inKat').value.trim();
    var valid = true;
    if (isNaN(n) || n <= 0) {
      errField('Nominal', 'Nominal wajib angka dan lebih dari 0.');
      valid = false;
    }
    if (!kat) {
      errField('Kat', 'Kategori wajib diisi.');
      valid = false;
    } else if (kat.length > 60) {
      errField('Kat', 'Kategori maksimal 60 huruf.');
      valid = false;
    }
    if (!form.akunId) {
      errField('Akun', 'Pilih akun dulu.');
      valid = false;
    }
    if (!valid) return;
    var payload = {
      jenis: form.jenis,
      nominal: n,
      kategori: kat,
      akun_id: form.akunId,
      tanggal: $('inTgl').value || hariIni(),
      catatan: $('inCatatan').value.trim()
    };
    if (form.id) payload.id = form.id;
    try {
      Bridge.call('transaksiSimpan', payload);
    } catch (e) {
      $('txFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('txFormError'), true);
      return;
    }
    draftTx.hapus();
    location.hash = '#/dompet';
  }

  // ── dialog konfirmasi ───────────────────────────────────────────────────

  function bukaDialog(judul, isi, aksi) {
    $('dlgTitle').textContent = judul;
    $('dlgBody').textContent = isi;
    var box = $('dlgActions');
    kosongkan(box);
    aksi.forEach(function (a) {
      var b = el('button', a.kelas, a.label);
      b.type = 'button';
      b.addEventListener('click', a.fn);
      box.appendChild(b);
    });
    tampil($('scrim'), true);
    tampil($('dialog'), true);
    var awal = box.querySelector('.btn--secondary') || box.firstChild;
    if (awal) awal.focus();
  }

  function tutupDialog() {
    tampil($('scrim'), false);
    tampil($('dialog'), false);
  }

  function konfirmasiHapus() {
    if (!form.id) return;
    bukaDialog('Hapus transaksi?', 'Transaksi ini akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: hapusTx }
    ]);
  }

  function hapusTx() {
    try {
      Bridge.call('transaksiHapus', { id: form.id });
    } catch (e) {
      tutupDialog();
      $('txFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('txFormError'), true);
      return;
    }
    tutupDialog();
    form.id = null;
    draftTx.hapus();
    location.hash = '#/dompet';
  }

  // ── emas ────────────────────────────────────────────────────────────────

  var emas = { harga: null, items: [], total: null, basi: false, pesanBasi: '', sibuk: false };
  var emasForm = { id: null, mode: 'total' };

  var draftEmas = buatDraft({
    nama: function () { return emasForm.id ? 'emas.' + emasForm.id : 'emas.baru'; },
    stripId: 'draftEmas',
    ambil: function () {
      return {
        gram: $('inGram').value,
        harga: $('inHargaE').value,
        mode: emasForm.mode,
        tgl: $('inTglE').value,
        catatan: $('inCatE').value
      };
    },
    penting: function (n) { return n.gram !== '' || n.harga !== '' || n.catatan !== ''; },
    pasang: function (n) {
      setModeHarga(n.mode === 'per_gram' ? 'per_gram' : 'total');
      $('inGram').value = n.gram || '';
      $('inHargaE').value = n.harga || '';
      $('inTglE').value = n.tgl || hariIni();
      $('inCatE').value = n.catatan || '';
    },
    kosongkan: function () { renderRute(); }
  });

  function persenTeks(selisih, modal) {
    if (!(modal > 0)) return '';
    var p = Math.round((selisih / modal) * 10000) / 100;
    return ' (' + (p > 0 ? '+' : p < 0 ? '−' : '') + desimal(Math.abs(p)) + '%)';
  }

  function kelasSelisih(n) {
    return n > 0 ? 'up' : n < 0 ? 'down' : '';
  }

  function labelWaktu(harga) {
    if (!harga || !harga.diambil_at) return '';
    return 'Diambil ' + tanggalWaktu(harga.diambil_at);
  }

  function renderHargaEmas() {
    var h = emas.harga;
    $('priceTitle').textContent = emas.basi ? 'Harga UBS terakhir' : 'Harga UBS';
    $('hargaBeli').textContent = h ? rp(h.harga_beli) : '—';
    $('hargaBuyback').textContent = h ? rp(h.harga_buyback) : '—';
    $('hargaSumber').textContent = 'Sumber: ' + (h && h.sumber ? h.sumber : 'UBS Lifestyle');
    $('hargaWaktu').textContent = labelWaktu(h);
    tampil($('priceStale'), emas.basi);
    if (emas.basi) {
      $('priceStaleTxt').textContent = (h ? 'Memakai harga terakhir ' + tanggalWaktu(h.diambil_at) + '. ' : '') +
        (emas.pesanBasi || 'Periksa koneksi lalu coba lagi.');
    }
    $('btnRefreshEmasTxt').textContent = emas.sibuk ? 'Memperbarui…' : (emas.basi ? 'Coba lagi' : 'Perbarui harga');
    $('btnRefreshEmas').disabled = emas.sibuk;
  }

  function renderEmas() {
    renderHargaEmas();

    var t = emas.total || { gram_mg: 0, modal: 0, nilai: 0, selisih: 0, persen: null };
    $('emasTotalGram').textContent = gram(t.gram_mg);
    $('emasTotalNilai').textContent = emas.harga ? rp(t.nilai) : '—';
    $('emasTotalModal').textContent = rp(t.modal);
    var ts = $('emasTotalSelisih');
    if (emas.harga) {
      ts.textContent = rpTanda(Math.trunc(t.selisih)) + persenTeks(t.selisih, t.modal);
      ts.className = 'amt amt--md ' + kelasSelisih(t.selisih);
      tampil(ts, true);
    } else {
      tampil(ts, false);
    }

    var box = $('emasList');
    kosongkan(box);
    emas.items.forEach(function (e) {
      var kartu = el('article', 'card');
      var atas = el('div', 'hold__top');
      atas.appendChild(el('p', 'amt amt--lg', gram(e.gram_mg)));
      var s = el('p', 'amt amt--md ' + kelasSelisih(e.selisih),
        rpTanda(Math.trunc(e.selisih)) + persenTeks(e.selisih, e.modal_total));
      atas.appendChild(s);
      kartu.appendChild(atas);
      kartu.appendChild(el('p', 'card__meta',
        'Harga beli ' + rp(e.harga_per_gram) + '/g, modal ' + rp(e.modal_total)));
      // Nilai sekarang + harga yang dipakai per potongan gram (2,5 g = 2 g + 0,5 g).
      var dipakai = (e.komponen || []).map(function (k) {
        return gram(k.gram_mg) + ' × ' + rp(k.harga_buyback) + (k.pro_rata ? ' (pro-rata)' : '');
      }).join(' + ');
      kartu.appendChild(el('p', 'card__meta',
        'Nilai sekarang ' + (emas.harga ? rp(e.nilai_sekarang) : '—') +
        (dipakai ? ' (' + dipakai + ')' : '') +
        ', dibeli ' + tanggalPendek(e.tanggal_beli) +
        (e.catatan ? ' · ' + e.catatan : '')));
      if (e.pro_rata) {
        kartu.appendChild(el('p', 'card__meta',
          'Sebagian dihitung pro-rata: harga pecahan dari sumber tidak lengkap.'));
      }
      // Ubah: buka form berisi data ini (hapus ada di dalam form).
      var ubah = el('button', 'link', 'Ubah');
      ubah.type = 'button';
      ubah.addEventListener('click', function () {
        location.hash = '#/emas/' + e.id;
      });
      kartu.appendChild(ubah);
      box.appendChild(kartu);
    });

    $('emasRingkas').textContent = emas.items.length
      ? gram(t.gram_mg) + ', ' + emas.items.length + ' catatan'
      : '';
    tampil($('emasKosong'), emas.items.length === 0);
    tampil($('emasList'), emas.items.length > 0);
  }

  function tampilErrorEmas(e) {
    $('emasErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
    tampil($('emasError'), true);
  }

  function muatEmas() {
    tampil($('emasError'), false);
    try {
      var d = Bridge.call('emasList', {}) || {};
      emas.harga = d.harga || null;
      emas.items = d.items || [];
      emas.total = d.total || null;
      if (!emas.basi) emas.pesanBasi = '';
    } catch (e) {
      emas.harga = null;
      emas.items = [];
      emas.total = null;
      tampilErrorEmas(e);
    }
    renderEmas();
  }

  function bukaEmas() {
    muatEmas();
    // Buka layar → hargaEmas {paksa:false}: fetch hanya bila cache kosong/basi (spec §4).
    // State sibuk dirender dulu; panggilan ditunda 30 ms (architecture §4).
    if (!emas.basi) perbaruiHargaEmas(null, null, false);
  }

  // hargaEmas bisa memblokir sampai timeout 8 dtk (architecture §4): render state
  // sibuk dulu, baru panggil lewat setTimeout. paksa=false saat layar dibuka.
  function perbaruiHargaEmas(tombolTxt, tombol, paksa) {
    if (emas.sibuk) return;
    emas.sibuk = true;
    if (tombolTxt) tombolTxt.textContent = 'Memperbarui…';
    if (tombol) tombol.disabled = true;
    renderHargaEmas();
    setTimeout(function () {
      var hasil = null, galat = null;
      try {
        hasil = Bridge.call('hargaEmas', { paksa: paksa !== false });
      } catch (e) {
        galat = e;
      }
      emas.sibuk = false;
      if (galat) {
        emas.basi = true;
        emas.pesanBasi = (galat.message || 'Gagal mengambil harga.');
      } else if (hasil && hasil.status === 'gagal') {
        emas.basi = true;
        emas.pesanBasi = hasil.pesan || 'Gagal mengambil harga baru.';
        if (hasil.harga) emas.harga = hasil.harga;
      } else {
        emas.basi = false;
        emas.pesanBasi = '';
        if (hasil && hasil.harga) emas.harga = hasil.harga;
      }
      if (tombolTxt) tombolTxt.textContent = 'Perbarui harga';
      if (tombol) tombol.disabled = false;
      muatEmas();
      if (ruteSekarang === 'set') renderSet();
    }, 30);
  }

  function setModeHarga(m) {
    emasForm.mode = m;
    $('segTotal').setAttribute('aria-pressed', String(m === 'total'));
    $('segPer').setAttribute('aria-pressed', String(m === 'per_gram'));
    $('hargaEHelp').textContent = m === 'total'
      ? 'Isi total yang dibayar untuk emas ini.'
      : 'Isi harga per gram, mis. 2.293.800.';
  }

  function bersihkanErrorEmasForm() {
    ['fldGram', 'fldHargaE'].forEach(function (f) {
      $(f).classList.remove('is-error');
    });
    tampil($('errGram'), false);
    tampil($('errHargaE'), false);
    tampil($('emasFormError'), false);
  }

  function bukaEmasForm(id) {
    emasForm.id = id || null;
    $('formEmas').reset();
    $('inTglE').value = hariIni();
    setModeHarga('total');
    bersihkanErrorEmasForm();
    $('emasFormTitle').textContent = 'Tambah emas';
    tampil($('emasHapus'), false);
    if (!emasForm.id) {
      draftEmas.buka();
      return;
    }

    // Edit: ambil data terbaru supaya isian tidak basi.
    var e = null;
    try {
      var d = Bridge.call('emasList', {}) || {};
      e = (d.items || []).filter(function (x) { return x.id === emasForm.id; })[0] || null;
    } catch (err) {
      e = null;
    }
    if (!e) {
      emasForm.id = null;
      if (location.hash !== '#/emas') location.hash = '#/emas';
      return;
    }
    $('emasFormTitle').textContent = 'Ubah emas';
    $('inGram').value = String(e.gram_mg / 1000).replace('.', ',');
    $('inHargaE').value = formatNominalTeks(String(e.modal_total));
    $('inTglE').value = e.tanggal_beli;
    $('inCatE').value = e.catatan || '';
    tampil($('emasHapus'), true);
    draftEmas.buka();
  }

  function gramDariTeks(s) {
    var t = String(s).trim().replace(',', '.');
    if (!/^\d+([.]\d{1,3})?$/.test(t)) return NaN;
    return Math.round(parseFloat(t) * 1000) / 1000;
  }

  function simpanEmas() {
    bersihkanErrorEmasForm();
    var g = gramDariTeks($('inGram').value);
    // Bug lama: membaca #inNominal (form transaksi) sehingga modal salah saat
    // input itu masih berisi nominal transaksi sebelumnya.
    var h = bacaRupiah('inHargaE');
    var valid = true;
    if (isNaN(g) || !(g > 0)) {
      $('fldGram').classList.add('is-error');
      $('errGramTxt').textContent = 'Isi gram lebih dari 0, maks 3 angka desimal.';
      tampil($('errGram'), true);
      valid = false;
    }
    if (isNaN(h) || !(h > 0)) {
      $('fldHargaE').classList.add('is-error');
      $('errHargaETxt').textContent = 'Isi harga beli dalam rupiah, mis. 10900000.';
      tampil($('errHargaE'), true);
      valid = false;
    }
    if (!valid) return;
    var payload = {
      gram: String($('inGram').value).trim(),
      mode: emasForm.mode,
      harga: h,
      tanggal_beli: $('inTglE').value || hariIni(),
      catatan: $('inCatE').value.trim()
    };
    if (emasForm.id) payload.id = emasForm.id;
    try {
      Bridge.call('emasSimpan', payload);
    } catch (e) {
      $('emasFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('emasFormError'), true);
      return;
    }
    emasForm.id = null;
    draftEmas.hapus();
    location.hash = '#/emas';
  }

  function konfirmasiHapusEmas() {
    if (!emasForm.id) return;
    bukaDialog('Hapus emas?', 'Kepemilikan emas ini akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: hapusEmas }
    ]);
  }

  function hapusEmas() {
    try {
      Bridge.call('emasHapus', { id: emasForm.id });
    } catch (e) {
      tutupDialog();
      $('emasFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('emasFormError'), true);
      return;
    }
    tutupDialog();
    emasForm.id = null;
    draftEmas.hapus();
    location.hash = '#/emas';
  }

  // ── notifikasi ──────────────────────────────────────────────────────────

  var notif = { tab: 'menunggu', izin: false, daftar: [], usulan: null, form: null, errDlg: null };

  function izinNotifAktif() {
    try {
      var b = window.NativeBridge;
      if (b && typeof b.izinNotifAktif === 'function') return !!b.izinNotifAktif();
    } catch (e) {
      return false;
    }
    return false;
  }

  function bukaPengaturanNotif() {
    try {
      var b = window.NativeBridge;
      if (b && typeof b.bukaPengaturanNotif === 'function') b.bukaPengaturanNotif();
    } catch (e) {
      // tidak ada helper (mis. di headless): tombol tetap tidak memecah halaman
    }
  }

  var TAB_NOTIF = [
    { value: 'menunggu', label: 'Menunggu' },
    { value: 'dicatat', label: 'Dicatat' },
    { value: 'diabaikan', label: 'Diabaikan' }
  ];

  function renderTabNotif() {
    isiChip($('notifTabs'), TAB_NOTIF, notif.tab, function (v) {
      notif.tab = v;
      muatNotif();
    });
  }

  function labelArah(n) {
    if (n.arah === 'masuk') return { teks: 'Masuk', kelas: 'tag--up', tanda: '+' };
    if (n.arah === 'keluar') return { teks: 'Keluar', kelas: 'tag--down', tanda: '−' };
    return { teks: 'Tak diketahui', kelas: '', tanda: '' };
  }

  function monogram(n) {
    var nama = n.app || n.package || '?';
    return nama.charAt(0).toUpperCase();
  }

  // Nama akun dari id (cache; akunList hanya dipanggil sekali per sesi halaman).
  var akunNama = null;
  function namaAkun(id) {
    if (id == null) return 'belum';
    if (akunNama === null) {
      akunNama = {};
      try {
        (Bridge.call('akunList', {}) || []).forEach(function (a) { akunNama[a.id] = a.nama; });
      } catch (e) {
        akunNama = {};
      }
    }
    return akunNama[id] || ('#' + id);
  }

  function renderNotif() {
    $('permWrap').hidden = notif.izin;
    tampil($('permCard'), !notif.izin);
    tampil($('notifWrap'), notif.izin);
    setBadge(notif.tab === 'menunggu' ? notif.daftar.length : (notif.daftar.filter(function (x) {
      return x.status === 'menunggu';
    }).length));
    if (!notif.izin) return;

    renderTabNotif();
    var box = $('notifList');
    kosongkan(box);
    var perId = {};
    notif.daftar.forEach(function (x) { perId[x.id] = x; });
    var sudah = {};
    notif.daftar.forEach(function (n) {
      if (sudah[n.id]) return;
      var p = n.pasangan_id != null ? perId[n.pasangan_id] : null;
      // Sepasang usulan (keluar + masuk) yang sama-sama menunggu = SATU kartu.
      if (n.status === 'menunggu' && p && p.status === 'menunggu' && p.pasangan_id === n.id) {
        sudah[p.id] = true;
        box.appendChild(kartuTransfer(n, p));
        return;
      }
      var kartu = el('article', 'card');
      var atas = el('div', 'notif__app');
      atas.appendChild(el('span', 'monogram', monogram(n)));
      atas.appendChild(el('span', null, n.app || n.package || ''));
      atas.appendChild(el('span', 'notif__time', tanggalWaktu(n.waktu_notif)));
      kartu.appendChild(atas);

      var mentah = el('blockquote', 'notif__raw', n.teks_mentah || n.teks || '');
      kartu.appendChild(mentah);

      var ai = labelArah(n);
      var parse = el('div', 'notif__parse');
      parse.appendChild(el('span', 'tag ' + ai.kelas, ai.teks));
      parse.appendChild(el('span', 'amt amt--md ' + (n.arah === 'masuk' ? 'up' : n.arah === 'keluar' ? 'down' : ''),
        n.nominal != null ? ai.tanda + rp(n.nominal) : 'Nominal tak terbaca'));
      kartu.appendChild(parse);

      kartu.appendChild(el('p', 'card__meta',
        'Akun: ' + namaAkun(n.akun_id) + ' · Kategori: ' + (n.kategori || 'belum') +
        ' · ' + tanggalPendek(n.tanggal_usulan)));

      if (n.status === 'menunggu') {
        var aksi = el('div', 'notif__acts');
        var bAbaikan = el('button', 'btn btn--secondary btn--compact', 'Abaikan');
        bAbaikan.type = 'button';
        bAbaikan.addEventListener('click', function () { abaikanUsulan(n); });
        var bAturan = el('button', 'btn btn--secondary btn--compact', 'Buat aturan');
        bAturan.type = 'button';
        bAturan.addEventListener('click', function () { dialogAturan(null, n); });
        var bCatat = el('button', 'btn btn--primary btn--compact', 'Catat');
        bCatat.type = 'button';
        bCatat.addEventListener('click', function () { dialogCatat(n); });
        aksi.appendChild(bAbaikan);
        aksi.appendChild(bAturan);
        aksi.appendChild(bCatat);
        kartu.appendChild(aksi);
      } else {
        kartu.appendChild(el('p', 'card__meta', 'Status: ' + n.status));
      }
      box.appendChild(kartu);
    });

    tampil($('notifKosong'), notif.daftar.length === 0);
    tampil($('notifList'), notif.daftar.length > 0);
  }

  // Kartu gabungan: satu transfer = notif keluar (sumber) + masuk (tujuan).
  // Nominal pasti sama (dijamin aturan pasangan di Rust); tampil satu kartu saja.
  function kartuTransfer(a, b) {
    var keluar = a.arah === 'keluar' ? a : b;
    var masuk = keluar === a ? b : a;
    var nominal = keluar.nominal != null ? keluar.nominal : masuk.nominal;
    var kartu = el('article', 'card');
    var atas = el('div', 'notif__app');
    atas.appendChild(el('span', 'monogram', '⇄'));
    atas.appendChild(el('span', null, 'Transfer'));
    atas.appendChild(el('span', 'notif__time', tanggalWaktu(keluar.waktu_notif)));
    kartu.appendChild(atas);
    kartu.appendChild(el('p', 'card__title',
      'Transfer: ' + namaAkun(keluar.akun_id) + ' → ' + namaAkun(masuk.akun_id) +
      ' ' + (nominal != null ? rp(nominal) : 'nominal tak terbaca')));
    var rinci = el('div', 'notif__parse');
    [keluar, masuk].forEach(function (x) {
      var ai = labelArah(x);
      rinci.appendChild(el('span', 'tag ' + ai.kelas,
        ai.teks + ' ' + namaAkun(x.akun_id) + ' ' + (x.nominal != null ? ai.tanda + rp(x.nominal) : '—')));
    });
    kartu.appendChild(rinci);
    kartu.appendChild(el('p', 'card__meta', tanggalPendek(keluar.tanggal_usulan) +
      ' · ' + tanggalPendek(masuk.tanggal_usulan)));
    var aksi = el('div', 'notif__acts');
    var bAbaikan = el('button', 'btn btn--secondary btn--compact', 'Abaikan');
    bAbaikan.type = 'button';
    bAbaikan.addEventListener('click', function () { abaikanUsulan(keluar); abaikanUsulan(masuk); });
    var bTerpisah = el('button', 'btn btn--secondary btn--compact', 'Catat terpisah');
    bTerpisah.type = 'button';
    bTerpisah.addEventListener('click', function () {
      try {
        Bridge.call('notif', { aksi: 'lepas', id: keluar.id });
      } catch (e) {
        tampilErrorNotif(e);
        return;
      }
      muatNotif();
    });
    var bTransfer = el('button', 'btn btn--primary btn--compact', 'Catat sebagai transfer');
    bTransfer.type = 'button';
    bTransfer.addEventListener('click', function () { catatTransfer(keluar); });
    aksi.appendChild(bAbaikan);
    aksi.appendChild(bTerpisah);
    aksi.appendChild(bTransfer);
    kartu.appendChild(aksi);
    return kartu;
  }

  function catatTransfer(keluar) {
    try {
      Bridge.call('notif', { aksi: 'transfer', id: keluar.id });
    } catch (e) {
      tampilErrorNotif(e);
      return;
    }
    muatNotif();
  }

  function tampilErrorNotif(e) {
    $('notifErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
    tampil($('notifError'), true);
  }

  function muatNotif() {
    tampil($('notifError'), false);
    notif.izin = izinNotifAktif();
    if (!notif.izin) {
      notif.daftar = [];
      renderNotif();
      return;
    }
    try {
      notif.daftar = Bridge.call('notif', { aksi: 'list', status: notif.tab }) || [];
    } catch (e) {
      notif.daftar = [];
      tampilErrorNotif(e);
    }
    renderNotif();
  }

  function bukaNotif() {
    notif.tab = 'menunggu';
    akunNama = null;
    muatNotif();
  }

  function dialogCatat(n) {
    notif.usulan = n;
    notif.form = { jenis: n.arah || '', nominal: n.nominal != null ? String(n.nominal) : '',
      akunId: n.akun_id != null ? n.akun_id : null, kategori: n.kategori || '' };
    bukaDialog('Catat usulan jadi transaksi?', '', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Catat', kelas: 'btn btn--primary', fn: catatUsulan }
    ]);
    var body = $('dlgBody');
    kosongkan(body);
    // Teks notifikasi asli ditampilkan utuh supaya keputusan Catat bisa dicek.
    body.appendChild(el('blockquote', 'notif__raw', n.teks_mentah || n.teks || ''));
    body.appendChild(el('p', 'field__help',
      'Arah, nominal, akun, dan kategori diisi dari hasil baca notifikasi. Koreksi dulu bila salah — Catat membuat transaksi dan menandai usulan dicatat.'));

    var fldJenis = el('div', 'field');
    fldJenis.appendChild(el('p', 'field__label', 'Arah'));
    var chipsJenis = el('div', 'chips');
    fldJenis.appendChild(chipsJenis);
    body.appendChild(fldJenis);

    var fldNominal = el('div', 'field');
    var lblNominal = el('label', 'field__label', 'Nominal (Rp)');
    lblNominal.setAttribute('for', 'dlgNominal');
    var inNominal = el('input', 'control');
    inNominal.id = 'dlgNominal';
    inNominal.type = 'text';
    inNominal.inputMode = 'numeric';
    inNominal.value = notif.form.nominal;
    inNominal.addEventListener('input', function () { notif.form.nominal = inNominal.value; });
    pasangFormatNominal(inNominal);
    fldNominal.appendChild(lblNominal);
    fldNominal.appendChild(inNominal);
    body.appendChild(fldNominal);

    var fldAkun = el('div', 'field');
    fldAkun.appendChild(el('p', 'field__label', 'Akun'));
    var chipsAkunDlg = el('div', 'chips');
    fldAkun.appendChild(chipsAkunDlg);
    body.appendChild(fldAkun);

    var fldKat = el('div', 'field');
    var lblKat = el('label', 'field__label', 'Kategori');
    lblKat.setAttribute('for', 'dlgKategori');
    var inKat = el('input', 'control');
    inKat.id = 'dlgKategori';
    inKat.type = 'text';
    inKat.value = notif.form.kategori;
    inKat.addEventListener('input', function () { notif.form.kategori = inKat.value; });
    fldKat.appendChild(lblKat);
    fldKat.appendChild(inKat);
    body.appendChild(fldKat);

    var err = el('p', 'field__err');
    err.hidden = true;
    body.appendChild(err);
    notif.errDlg = err;

    function renderJenis() {
      isiChip(chipsJenis, [{ value: 'masuk', label: 'Masuk' }, { value: 'keluar', label: 'Keluar' }],
        notif.form.jenis, function (v) { notif.form.jenis = v; renderJenis(); });
    }
    function renderAkunDlg() {
      isiChip(chipsAkunDlg, daftarAkunChip(true), notif.form.akunId, function (v) {
        notif.form.akunId = v;
        renderAkunDlg();
      });
    }
    renderJenis();
    try {
      if (!dompet.akun.length) muatAkun();
    } catch (e) { /* chip akun kosong; Catat akan menolak akun kosong */ }
    renderAkunDlg();
  }

  function catatUsulan() {
    var n = notif.usulan;
    var f = notif.form;
    if (!n || !f) return;
    var nominal = parseInt(String(f.nominal).replace(/[^0-9]/g, ''), 10);
    var err = notif.errDlg;
    function gagal(teks) {
      err.textContent = teks;
      err.hidden = false;
    }
    if (f.jenis !== 'masuk' && f.jenis !== 'keluar') return gagal('Pilih arah Masuk atau Keluar.');
    if (!(nominal > 0)) return gagal('Nominal wajib diisi, mis. 45000.');
    if (f.akunId == null) return gagal('Pilih akun dulu.');
    try {
      Bridge.call('transaksiSimpan', {
        jenis: f.jenis,
        nominal: nominal,
        kategori: (f.kategori || '').trim() || 'Lainnya',
        akun_id: f.akunId,
        tanggal: n.tanggal_usulan,
        catatan: n.merchant || n.teks || '',
        usul_id: n.id
      });
    } catch (e) {
      gagal((e && e.message) ? e.message : 'Gagal mencatat transaksi.');
      return;
    }
    tutupDialog();
    notif.usulan = null;
    notif.form = null;
    muatNotif();
  }

  function abaikanUsulan(n) {
    try {
      Bridge.call('notif', { aksi: 'abaikan', id: n.id });
    } catch (e) {
      tampilErrorNotif(e);
      return;
    }
    muatNotif();
  }

  // ── pengaturan ─────────────────────────────────────────────────────────

  function renderSet() {
    var on = izinNotifAktif();
    var tag = $('setIzinTag');
    tag.textContent = on ? 'Aktif' : 'Belum aktif';
    tag.className = 'tag ' + (on ? 'tag--up' : 'tag--down');
    $('setIzinTxt').textContent = on
      ? 'Sceatt membaca notifikasi mutasi dari blu, Jago, dan GoPay.'
      : 'Akses notifikasi belum aktif. Aktifkan supaya mutasi blu, Jago, dan GoPay bisa diusulkan otomatis.';
    $('btnSetIzin').textContent = on ? 'Kelola akses notifikasi' : 'Aktifkan akses notifikasi';

    var h = emas.harga;
    if (h) {
      $('setHarga').textContent = 'Beli ' + rp(h.harga_beli) + ', buyback ' + rp(h.harga_buyback) + ' per gram.';
      $('setHargaTime').textContent = 'Sumber: ' + (h.sumber || 'UBS Lifestyle') + ', diambil ' + tanggalWaktu(h.diambil_at) + '.';
    } else {
      $('setHarga').textContent = 'Harga emas belum ada.';
      $('setHargaTime').textContent = 'Tekan Perbarui harga emas untuk mengambil dari UBS Lifestyle.';
    }

    $('setJumlah').textContent = 'Data tersimpan di HP ini. Ekspor membuat satu file CSV untuk semua aset.';
    try {
      var a = Bridge.call('akunList', {}) || [];
      var saldo = a.reduce(function (s, x) { return s + (x.saldo || 0); }, 0);
      $('setJumlah').textContent = a.length + ' akun (' + rp(saldo) + '). Ekspor membuat satu file CSV untuk semua aset.';
    } catch (e) {
      // non-kritis: teks default tetap tampil
    }
  }

  function bukaSet() {
    tampil($('exportOk'), false);
    tampil($('exportError'), false);
    tampil($('backupOk'), false);
    muatBackup();
    muatAturan();
    if (emas.items.length === 0 && !emas.total) {
      try {
        var d = Bridge.call('emasList', {}) || {};
        emas.harga = d.harga || null;
        emas.items = d.items || [];
        emas.total = d.total || null;
      } catch (e) {
        emas.harga = null;
      }
    }
    renderSet();
  }

  function eksporCsv() {
    var btn = $('btnExport');
    var txt = $('btnExportTxt');
    tampil($('exportOk'), false);
    tampil($('exportError'), false);
    btn.disabled = true;
    txt.textContent = 'Mengekspor…';
    setTimeout(function () {
      var hasil = null, galat = null;
      try {
        var dest = (window.NativeBridge && typeof window.NativeBridge.pathExportCsv === 'function')
          ? window.NativeBridge.pathExportCsv()
          : null;
        // Tanpa path dari Java tidak ada tempat menulis yang bisa diakses app:
        // jangan coba akar filesystem, tampilkan error yang jelas.
        if (!dest) throw new Error('Penyimpanan ekspor tidak tersedia di perangkat ini.');
        hasil = Bridge.call('exportCsv', { dest: dest });
      } catch (e) {
        galat = e;
      }
      btn.disabled = false;
      txt.textContent = 'Ekspor CSV';
      if (galat) {
        $('exportErrorTxt').textContent = (galat.message || 'Terjadi kesalahan.');
        tampil($('exportError'), true);
        return;
      }
      var r = (hasil && hasil.rows) || {};
      $('exportCount').textContent = 'CSV tersimpan: ' + (r.transaksi || 0) + ' transaksi, ' +
        (r.emas || 0) + ' kepemilikan emas, ' + (r.akun || 0) + ' akun.';
      $('exportPath').textContent = (hasil && hasil.path) || '';
      tampil($('exportOk'), true);
    }, 30);
  }

  // ── aturan auto-kategori (pola notifikasi → kategori) ───────────────────

  var aturan = { items: [] };

  function muatAturan() {
    tampil($('aturanError'), false);
    try {
      aturan.items = Bridge.call('aturanList', {}) || [];
    } catch (e) {
      aturan.items = [];
      $('aturanErrorTxt').textContent = (e && e.message) ? e.message : 'Gagal membaca aturan.';
      tampil($('aturanError'), true);
    }
    renderAturan();
  }

  function renderAturan() {
    var box = $('aturanList');
    kosongkan(box);
    // List dari Rust sudah urut prioritas tertinggi dulu = urutan evaluasi.
    aturan.items.forEach(function (a) {
      var kartu = el('div', 'card');
      var atas = el('div', 'row2');
      atas.appendChild(el('p', 'card__name', a.pola + ' → ' + a.kategori));
      atas.appendChild(el('span', 'tag ' + (a.aktif ? 'tag--up' : 'tag--down'), a.aktif ? 'Aktif' : 'Nonaktif'));
      kartu.appendChild(atas);
      kartu.appendChild(el('p', 'card__meta', 'Prioritas ' + a.prioritas));
      var aksi = el('div', 'row2');
      var ubah = el('button', 'btn btn--secondary btn--compact', 'Ubah');
      ubah.type = 'button';
      ubah.addEventListener('click', function () { dialogAturan(a); });
      var hapus = el('button', 'btn btn--danger-ghost btn--compact', 'Hapus');
      hapus.type = 'button';
      hapus.addEventListener('click', function () { konfirmasiHapusAturan(a); });
      aksi.appendChild(ubah);
      aksi.appendChild(hapus);
      kartu.appendChild(aksi);
      box.appendChild(kartu);
    });
    tampil($('aturanKosong'), aturan.items.length === 0);
  }

  // Pola awal dari sebuah usulan: merchant bila ada, selain itu teks notifikasi.
  function polaDariUsulan(n) {
    var t = (n.merchant || n.teks || n.teks_mentah || '').split('\n')[0].trim();
    return t.slice(0, 60);
  }

  // Dialog tambah/ubah aturan. `awal` = usulan notifikasi (opsional) untuk prefill.
  function dialogAturan(a, n) {
    var dari = a ? { id: a.id, pola: a.pola, kategori: a.kategori, prioritas: a.prioritas, aktif: a.aktif }
      : { id: null, pola: n ? polaDariUsulan(n) : '', kategori: n && n.kategori ? n.kategori : '',
        prioritas: 0, aktif: true };
    bukaDialog(a ? 'Ubah aturan' : 'Aturan baru', '', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Simpan', kelas: 'btn btn--primary', fn: simpanAturan }
    ]);
    var body = $('dlgBody');
    kosongkan(body);
    body.appendChild(el('p', 'field__help',
      'Pola dicocokkan ke teks notifikasi tanpa peduli huruf besar/kecil. Contoh: "Kopi Kenangan" → Makan.'));

    var fldPola = el('div', 'field');
    var lblPola = el('label', 'field__label', 'Pola teks');
    lblPola.setAttribute('for', 'dlgPola');
    var inPola = el('input', 'control');
    inPola.id = 'dlgPola';
    inPola.type = 'text';
    inPola.maxLength = 60;
    inPola.value = dari.pola;
    inPola.addEventListener('input', function () { dari.pola = inPola.value; });
    fldPola.appendChild(lblPola);
    fldPola.appendChild(inPola);
    body.appendChild(fldPola);

    var fldKat = el('div', 'field');
    var lblKat = el('label', 'field__label', 'Kategori');
    lblKat.setAttribute('for', 'dlgPolaKat');
    var inKat = el('input', 'control');
    inKat.id = 'dlgPolaKat';
    inKat.type = 'text';
    inKat.maxLength = 60;
    inKat.value = dari.kategori;
    inKat.addEventListener('input', function () { dari.kategori = inKat.value; });
    var chipsKat = el('div', 'chips');
    function renderKat() {
      isiChip(chipsKat, KAT_SARAN.map(function (k) { return { value: k, label: k }; }),
        inKat.value.trim(), function (v) { inKat.value = v; dari.kategori = v; renderKat(); });
    }
    renderKat();
    fldKat.appendChild(lblKat);
    fldKat.appendChild(inKat);
    fldKat.appendChild(chipsKat);
    body.appendChild(fldKat);

    var fldPri = el('div', 'field');
    var lblPri = el('label', 'field__label', 'Prioritas (0–9999, besar menang)');
    lblPri.setAttribute('for', 'dlgPrioritas');
    var inPri = el('input', 'control');
    inPri.id = 'dlgPrioritas';
    inPri.type = 'text';
    inPri.inputMode = 'numeric';
    inPri.value = String(dari.prioritas);
    inPri.addEventListener('input', function () { dari.prioritas = inPri.value; });
    fldPri.appendChild(lblPri);
    fldPri.appendChild(inPri);
    body.appendChild(fldPri);

    var fldAktif = el('div', 'field');
    fldAktif.appendChild(el('p', 'field__label', 'Status'));
    var chipsAktif = el('div', 'chips');
    function renderAktif() {
      isiChip(chipsAktif, [{ value: true, label: 'Aktif' }, { value: false, label: 'Nonaktif' }],
        dari.aktif, function (v) { dari.aktif = v; renderAktif(); });
    }
    renderAktif();
    fldAktif.appendChild(chipsAktif);
    body.appendChild(fldAktif);

    var err = el('p', 'field__err');
    err.hidden = true;
    body.appendChild(err);

    aturan.form = dari;
    aturan.errDlg = err;
    inPola.focus();
  }

  function simpanAturan() {
    var f = aturan.form;
    if (!f) return;
    var err = aturan.errDlg;
    function gagal(teks) {
      err.textContent = teks;
      err.hidden = false;
    }
    var pola = String(f.pola || '').trim();
    var kat = String(f.kategori || '').trim();
    if (!pola) return gagal('Pola teks wajib diisi, mis. nama merchant.');
    if (!kat) return gagal('Kategori wajib diisi.');
    var pri = parseInt(String(f.prioritas).replace(/[^0-9]/g, ''), 10);
    if (isNaN(pri)) pri = 0;
    var payload = { pola: pola, kategori: kat, prioritas: pri, aktif: f.aktif !== false };
    if (f.id != null) payload.id = f.id;
    try {
      Bridge.call('aturanSimpan', payload);
    } catch (e) {
      gagal((e && e.message) ? e.message : 'Gagal menyimpan aturan.');
      return;
    }
    tutupDialog();
    aturan.form = null;
    muatAturan();
  }

  function konfirmasiHapusAturan(a) {
    bukaDialog('Hapus aturan?', 'Aturan "' + a.pola + ' → ' + a.kategori + '" akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: function () {
        try {
          Bridge.call('aturanHapus', { id: a.id });
        } catch (e) {
          tutupDialog();
          $('aturanErrorTxt').textContent = (e && e.message) ? e.message : 'Gagal menghapus aturan.';
          tampil($('aturanError'), true);
          return;
        }
        tutupDialog();
        muatAturan();
      } }
    ]);
  }

  // ── simpanan (tabungan/deposito berbunga) ────────────────────────────────

  var simpanan = { items: [], ringkasan: null, hari: '', akun: [] };

  // ── backup lokal (DB di HP) ──────────────────────────────────────────────
  // Backup otomatis dibuat saat app dibuka bila backup terakhir > 24 jam.
  var JEDA_BACKUP = 24 * 60 * 60;
  var backup = { dir: null, items: [], meta: '' };

  function dirBackup() {
    if (backup.dir) return backup.dir;
    var d = (window.NativeBridge && typeof window.NativeBridge.pathBackupDir === 'function')
      ? window.NativeBridge.pathBackupDir()
      : null;
    backup.dir = d || null;
    return backup.dir;
  }

  function ukuranTeks(n) {
    if (!(n > 0)) return '0 B';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace('.', ',') + ' KB';
    return (n / (1024 * 1024)).toFixed(2).replace('.', ',') + ' MB';
  }

  function muatBackup() {
    tampil($('backupError'), false);
    var dir = dirBackup();
    if (!dir) {
      backup.items = [];
      backup.meta = '';
      renderBackup();
      $('backupErrorTxt').textContent = 'Penyimpanan backup tidak tersedia di perangkat ini.';
      tampil($('backupError'), true);
      return;
    }
    try {
      backup.items = Bridge.call('backupDaftar', { dir: dir }) || [];
      backup.meta = dir;
    } catch (e) {
      backup.items = [];
      backup.meta = '';
      $('backupErrorTxt').textContent = (e && e.message) ? e.message : 'Gagal membaca daftar backup.';
      tampil($('backupError'), true);
    }
    renderBackup();
  }

  function renderBackup() {
    var box = $('backupList');
    kosongkan(box);
    backup.items.forEach(function (b) {
      var baris = el('div', 'acct__row');
      baris.appendChild(el('span', 'acct__nama', b.nama));
      baris.appendChild(el('span', 'acct__val', ukuranTeks(b.ukuran)));
      box.appendChild(baris);
      baris.appendChild(el('span', 'card__meta', tanggalWaktu(new Date(b.waktu * 1000).toISOString())));
      var aksi = el('div', 'row2');
      var pulih = el('button', 'btn btn--secondary btn--compact', 'Pulihkan');
      pulih.type = 'button';
      pulih.addEventListener('click', function () { konfirmasiPulihkan(b); });
      var hapus = el('button', 'btn btn--danger-ghost btn--compact', 'Hapus');
      hapus.type = 'button';
      hapus.addEventListener('click', function () { konfirmasiHapusBackup(b); });
      aksi.appendChild(pulih);
      aksi.appendChild(hapus);
      box.appendChild(aksi);
    });
    $('backupMeta').textContent = backup.items.length ? backup.items.length + ' backup · ' + backup.meta : '';
    tampil($('backupKosong'), backup.items.length === 0 && $('backupError').hidden);
  }

  function buatBackup(otomatis) {
    var dir = dirBackup();
    if (!dir) return;
    try {
      // Nama file ditentukan Rust (keuangan-YYYYMMDD-HHMM.db, dijamin unik).
      var b = Bridge.call('backupBuat', { dir: dir });
      if (!otomatis) {
        $('backupOkTxt').textContent = 'Backup dibuat: ' + b.nama + ' (' + ukuranTeks(b.ukuran) + ').';
        $('backupOkPath').textContent = backup.meta || '';
        tampil($('backupOk'), true);
        muatBackup();
      }
    } catch (e) {
      // Backup otomatis tidak boleh mengganggu pembukaan app; kegagalan manual terlihat.
      if (!otomatis) {
        $('backupErrorTxt').textContent = (e && e.message) ? e.message : 'Backup gagal.';
        tampil($('backupError'), true);
      }
    }
  }

  function tombolBuatBackup() {
    var btn = $('btnBackupBuat');
    var txt = $('btnBackupBuatTxt');
    tampil($('backupOk'), false);
    tampil($('backupError'), false);
    btn.disabled = true;
    txt.textContent = 'Membuat backup…';
    setTimeout(function () {
      buatBackup(false);
      btn.disabled = false;
      txt.textContent = 'Buat backup sekarang';
    }, 30);
  }

  function konfirmasiPulihkan(b) {
    bukaDialog('Pulihkan dari backup?', 'Semua data sekarang (' + b.nama + ') akan diganti isi backup ini. Data sekarang disimpan dulu sebagai backup pengaman.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Pulihkan', kelas: 'btn btn--danger', fn: function () { pulihkanBackup(b); } }
    ]);
  }

  function pulihkanBackup(b) {
    tutupDialog();
    try {
      Bridge.call('backupPulihkan', { dir: backup.dir, nama: b.nama });
    } catch (e) {
      $('backupErrorTxt').textContent = (e && e.message) ? e.message : 'Pemulihan gagal.';
      tampil($('backupError'), true);
      return;
    }
    // Semua state layar dibuang: isinya sudah diganti isi backup.
    emas = { harga: null, items: [], total: null, basi: false, pesanBasi: '', sibuk: false };
    simpanan = { items: [], ringkasan: null, hari: '', akun: [] };
    dompet = { akun: [], tx: [], bulan: null, akunId: null };
    $('backupOkTxt').textContent = 'Data dipulihkan dari ' + b.nama + '.';
    $('backupOkPath').textContent = '';
    tampil($('backupOk'), true);
    muatBackup();
  }

  function konfirmasiHapusBackup(b) {
    bukaDialog('Hapus backup?', b.nama + ' akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: function () { hapusBackup(b); } }
    ]);
  }

  function hapusBackup(b) {
    tutupDialog();
    try {
      Bridge.call('backupHapus', { dir: backup.dir, nama: b.nama });
    } catch (e) {
      $('backupErrorTxt').textContent = (e && e.message) ? e.message : 'Backup gagal dihapus.';
      tampil($('backupError'), true);
      return;
    }
    muatBackup();
  }

  // Backup otomatis sekali per pembukaan app: hanya bila backup terakhir > 24 jam.
  var backupOtomatis = false;
  function cekBackupOtomatis() {
    if (backupOtomatis) return;
    backupOtomatis = true;
    var dir = dirBackup();
    if (!dir) return;
    var terakhir = 0;
    try {
      var daftar = Bridge.call('backupDaftar', { dir: dir }) || [];
      daftar.forEach(function (b) { if (b.waktu > terakhir) terakhir = b.waktu; });
    } catch (e) {
      return; // tidak bisa membaca = jangan menebak, coba lagi saat app dibuka berikutnya
    }
    if (Math.floor(Date.now() / 1000) - terakhir > JEDA_BACKUP) {
      setTimeout(function () { buatBackup(true); }, 30);
    }
  }
  var spForm = { id: null, jenis: 'tabungan', akunId: null };

  var draftSp = buatDraft({
    nama: function () { return spForm.id ? 'simpanan.' + spForm.id : 'simpanan.baru'; },
    stripId: 'draftSp',
    ambil: function () {
      return {
        nama: $('inSpNama').value,
        jenis: spForm.jenis,
        akun: spForm.akunId,
        pokok: $('inSpPokok').value,
        bunga: $('inSpBunga').value,
        mulai: $('inSpMulai').value,
        tenor: $('inSpTenor').value,
        catatan: $('inSpCatatan').value
      };
    },
    // Mulai + bunga selalu terisi default: draft berarti bila ada isian nyata.
    penting: function (n) { return n.nama !== '' || n.pokok !== '' || n.tenor !== '' || n.catatan !== ''; },
    pasang: function (n) {
      $('inSpNama').value = n.nama || '';
      setJenisSp(n.jenis === 'deposito' ? 'deposito' : 'tabungan');
      spForm.akunId = n.akun != null ? n.akun : null;
      renderChipAkunSp();
      $('inSpPokok').value = n.pokok || '';
      $('inSpBunga').value = n.bunga || '';
      $('inSpMulai').value = n.mulai || hariIni();
      $('inSpTenor').value = n.tenor || '';
      $('inSpCatatan').value = n.catatan || '';
    },
    kosongkan: function () { renderRute(); }
  });

  // Bunga saran awal (referensi bluSaving/bluDeposit) — hanya prefill, bisa diubah.
  function saranBunga(jenis, pokok) {
    if (jenis === 'deposito') return '4';
    if (pokok >= 500000000) return '3,25';
    if (pokok > 10000000) return '3';
    return '2,75';
  }

  function persen(bp) {
    return desimal((bp / 100).toFixed(2).replace(/\.?0+$/, '') || '0');
  }

  function statusJatuhTempo(s) {
    if (s.hari_ke_jatuh_tempo === null || s.hari_ke_jatuh_tempo === undefined) return null;
    if (s.hari_ke_jatuh_tempo < 0) return { kelas: 'down', teks: 'Lewat jatuh tempo ' + (-s.hari_ke_jatuh_tempo) + ' hari' };
    if (s.hari_ke_jatuh_tempo <= 30) return { kelas: '', teks: 'Jatuh tempo ' + s.hari_ke_jatuh_tempo + ' hari lagi' };
    return null;
  }

  function renderSimpanan() {
    var r = simpanan.ringkasan || {};
    $('spTotalNilai').textContent = rp(r.nilai || 0);
    $('spTotalPokok').textContent = rp(r.pokok || 0);
    $('spTotalBunga').textContent = '+' + rp(r.bunga_bersih || 0);
    $('spBungaBulan').textContent = rp(r.bunga_bulan_ini || 0);

    var box = $('spList');
    kosongkan(box);
    simpanan.items.forEach(function (s) {
      var kartu = el('article', 'card');
      var atas = el('div', 'card__head');
      atas.appendChild(el('h3', 'card__title', s.nama));
      var jenis = el('span', 'card__meta', s.jenis === 'deposito' ? 'Deposito' : 'Tabungan');
      atas.appendChild(jenis);
      kartu.appendChild(atas);

      kartu.appendChild(el('p', 'amt amt--lg', rp(s.nilai_sekarang)));
      kartu.appendChild(el('p', 'card__meta',
        'Pokok ' + rp(s.pokok) + ' · bunga ' + desimal(s.bunga_persen) + '% p.a.' + (s.akun ? ' · ' + s.akun : '')));

      var bunga = el('p', 'card__meta',
        'Bunga berjalan ' + rp(s.bunga_kotor) + ' kotor, pajak ' + rp(s.pajak) +
        ', bersih ' + rp(s.bunga_bersih) + ' (' + s.hari_berjalan + ' hari)');
      kartu.appendChild(bunga);

      var jatuh = statusJatuhTempo(s);
      if (jatuh) {
        var badge = el('p', 'card__meta ' + jatuh.kelas, jatuh.teks + (s.jatuh_tempo ? ' (' + tanggalPendek(s.jatuh_tempo) + ')' : ''));
        kartu.appendChild(badge);
      }
      if (s.catatan) kartu.appendChild(el('p', 'card__meta', s.catatan));

      var ubah = el('button', 'link', 'Ubah / detail bunga');
      ubah.type = 'button';
      ubah.addEventListener('click', function () {
        location.hash = '#/simpanan/' + s.id;
      });
      kartu.appendChild(ubah);
      box.appendChild(kartu);
    });

    $('spRingkas').textContent = simpanan.items.length ? simpanan.items.length + ' simpanan' : '';
    tampil($('spKosong'), simpanan.items.length === 0 && $('spError').hidden);
    tampil($('spList'), simpanan.items.length > 0);
  }

  function muatSimpanan() {
    tampil($('spError'), false);
    try {
      var d = Bridge.call('simpananList', { tanggal: hariIni() }) || {};
      simpanan.hari = d.hari_ini || hariIni();
      simpanan.items = d.items || [];
      simpanan.ringkasan = d.ringkasan || null;
    } catch (e) {
      simpanan.items = [];
      simpanan.ringkasan = null;
      $('spErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('spError'), true);
    }
    renderSimpanan();
  }

  function bukaSimpanan() {
    muatSimpanan();
  }

  function setJenisSp(j) {
    spForm.jenis = j;
    $('segTabungan').setAttribute('aria-pressed', String(j === 'tabungan'));
    $('segDeposito').setAttribute('aria-pressed', String(j === 'deposito'));
  }

  function renderChipAkunSp() {
    isiChip($('chipsSpAkun'), daftarAkunChip(true), spForm.akunId, function (v) {
      spForm.akunId = v;
      renderChipAkunSp();
    });
  }

  function bersihkanErrorSp() {
    ['fldSpPokok', 'fldSpBunga'].forEach(function (f) { $(f).classList.remove('is-error'); });
    tampil($('errSpPokok'), false);
    tampil($('errSpBunga'), false);
    tampil($('spFormError'), false);
  }

  function renderBungaSp(b) {
    tampil($('spBungaCard'), !!b);
    if (!b) return;
    $('spBHari').textContent = String(b.berjalan.hari);
    $('spBNilai').textContent = rp(b.nilai_sekarang);
    $('spBKotor').textContent = rp(b.berjalan.kotor);
    $('spBPajak').textContent = '−' + rp(b.berjalan.pajak);
    $('spBBersih').textContent = rp(b.berjalan.bersih);
    $('spBBulan').textContent = rp(b.bulan_ini.kotor);
    tampil($('spBProyeksiWrap'), !!b.proyeksi);
    if (b.proyeksi) {
      $('spBProyeksi').textContent = rp(b.proyeksi.total);
      $('spBProyeksiMeta').textContent = 'Jatuh tempo ' + tanggalPendek(b.proyeksi.tanggal) +
        ' (' + b.proyeksi.hari + ' hari): bunga kotor ' + rp(b.proyeksi.kotor) +
        ', pajak ' + rp(b.proyeksi.pajak) + ', bersih ' + rp(b.proyeksi.bersih) + '.';
    }
  }

  function bukaSimpananForm(id) {
    spForm.id = id || null;
    // Deep link (#/simpanan/<id> langsung): daftar belum dimuat → muat dulu,
    // form edit membaca data dari simpananList (satu sumber).
    if (spForm.id && !simpanan.items.some(function (x) { return x.id === spForm.id; })) muatSimpanan();
    $('formSimpanan').reset();
    bersihkanErrorSp();
    renderBungaSp(null);
    $('spFormTitle').textContent = 'Tambah simpanan';
    $('btnSimpanSp').textContent = 'Simpan simpanan';
    tampil($('spHapus'), false);
    $('inSpMulai').value = hariIni();
    setJenisSp('tabungan');

    try {
      if (!dompet.akun.length) muatAkun();
    } catch (e) { dompet.akun = []; }
    spForm.akunId = dompet.akun.length ? dompet.akun[0].id : null;
    renderChipAkunSp();

    if (!spForm.id) {
      $('inSpBunga').value = saranBunga('tabungan', 0);
      draftSp.buka();
      return;
    }

    // Edit: data dari simpananList (satu sumber), supaya tidak basi.
    var s = simpanan.items.filter(function (x) { return x.id === spForm.id; })[0] || null;
    if (!s) {
      spForm.id = null;
      if (location.hash !== '#/simpanan') location.hash = '#/simpanan';
      return;
    }
    $('spFormTitle').textContent = 'Ubah simpanan';
    $('btnSimpanSp').textContent = 'Simpan perubahan';
    $('inSpNama').value = s.nama || '';
    setJenisSp(s.jenis === 'deposito' ? 'deposito' : 'tabungan');
    spForm.akunId = s.akun_id;
    renderChipAkunSp();
    $('inSpPokok').value = formatNominalTeks(String(s.pokok));
    $('inSpBunga').value = persen(s.bunga_bp);
    $('inSpMulai').value = s.tanggal_mulai;
    $('inSpTenor').value = s.tenor_bulan != null ? String(s.tenor_bulan) : '';
    $('inSpCatatan').value = s.catatan || '';
    tampil($('spHapus'), true);

    try {
      renderBungaSp(Bridge.call('simpananBunga', { id: spForm.id, tanggal: hariIni() }));
    } catch (e) {
      renderBungaSp(null);
    }
    draftSp.buka();
  }

  function simpanSp() {
    bersihkanErrorSp();
    var pokok = nominalDariTeks($('inSpPokok').value);
    var bunga = String($('inSpBunga').value).trim().replace('.', ',');
    var valid = true;
    if (isNaN(pokok) || !(pokok > 0)) {
      $('fldSpPokok').classList.add('is-error');
      $('errSpPokokTxt').textContent = 'Isi pokok dalam rupiah, mis. 10.000.000.';
      tampil($('errSpPokok'), true);
      valid = false;
    }
    if (!/^\d{1,3}(,\d{1,2})?$/.test(bunga)) {
      $('fldSpBunga').classList.add('is-error');
      $('errSpBungaTxt').textContent = 'Isi bunga persen, mis. 2,75.';
      tampil($('errSpBunga'), true);
      valid = false;
    }
    if (spForm.akunId == null) {
      tampil($('spFormError'), true);
      $('spFormErrorTxt').textContent = 'Pilih akun dulu.';
      valid = false;
    }
    if (!valid) return;

    var tenor = String($('inSpTenor').value).trim();
    var payload = {
      nama: $('inSpNama').value.trim(),
      jenis: spForm.jenis,
      akun_id: spForm.akunId,
      pokok: pokok,
      bunga: bunga,
      tanggal_mulai: $('inSpMulai').value || hariIni(),
      tenor_bulan: tenor === '' ? null : parseInt(tenor, 10),
      catatan: $('inSpCatatan').value.trim()
    };
    if (payload.jenis === 'tabungan' && !(payload.tenor_bulan > 0)) payload.tenor_bulan = null;
    if (spForm.id) payload.id = spForm.id;
    try {
      Bridge.call('simpananSimpan', payload);
    } catch (e) {
      $('spFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('spFormError'), true);
      return;
    }
    spForm.id = null;
    draftSp.hapus();
    location.hash = '#/simpanan';
  }

  function konfirmasiHapusSp() {
    if (!spForm.id) return;
    bukaDialog('Hapus simpanan?', 'Simpanan ini akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: hapusSp }
    ]);
  }

  function hapusSp() {
    try {
      Bridge.call('simpananHapus', { id: spForm.id });
    } catch (e) {
      tutupDialog();
      $('spFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('spFormError'), true);
      return;
    }
    tutupDialog();
    spForm.id = null;
    draftSp.hapus();
    location.hash = '#/simpanan';
  }

  // ── anggaran (batas bulanan per kategori) ────────────────────────────────
  // Sumber angka: statusAnggaran di Rust (terpakai = pengeluaran bulan itu
  // per kategori). UI tidak menghitung ulang; hanya menggambar bar progres.

  var anggaran = { items: [], status: [], bulan: '' };
  var angForm = { id: null };

  function tagStatusAng(s) {
    if (s === 'lewat') return { kelas: 'tag tag--down', teks: 'Lewat batas' };
    if (s === 'peringatan') return { kelas: 'tag tag--warn', teks: 'Hampir penuh' };
    return { kelas: 'tag tag--up', teks: 'Aman' };
  }

  function persenTeksAng(st) {
    return st.persen === null || st.persen === undefined ? '—' : st.persen + '%';
  }

  // Bar progres tanpa animasi. Batas 0 (persen NULL): penuh bila sudah ada
  // pengeluaran, kosong bila belum.
  function barProgresAng(st) {
    var wrap = el('div', 'prog');
    var p = st.persen === null || st.persen === undefined ? (st.terpakai > 0 ? 100 : 0) : st.persen;
    var isi = el('div', 'prog__isi' + (st.status === 'lewat' ? ' prog__isi--lewat' : st.status === 'peringatan' ? ' prog__isi--warn' : ''));
    isi.style.width = Math.max(0, Math.min(100, p)) + '%';
    wrap.appendChild(isi);
    return wrap;
  }

  // Satu baris ringkas: kategori + tag, bar, terpakai/batas.
  function barisAnggaran(st) {
    var b = el('div', 'ang');
    var atas = el('div', 'row2');
    atas.appendChild(el('span', 'ang__kat', st.kategori));
    var tag = tagStatusAng(st.status);
    atas.appendChild(el('span', tag.kelas, tag.teks));
    b.appendChild(atas);
    b.appendChild(barProgresAng(st));
    b.appendChild(el('p', 'card__meta',
      rp(st.terpakai) + ' dari ' + rp(st.batas) + ' · ' + persenTeksAng(st) +
      (st.sisa >= 0 ? ' · sisa ' + rp(st.sisa) : ' · lewat ' + rp(-st.sisa))));
    return b;
  }

  // Kartu ringkas Beranda: non-kritis, gagal muat = kartu disembunyikan.
  function muatAnggaranRingkas() {
    var daftar = [];
    try {
      daftar = Bridge.call('statusAnggaran', { bulan: bulanLokal() }) || [];
    } catch (e) {
      daftar = [];
    }
    var box = $('anggaranRingkas');
    kosongkan(box);
    daftar.forEach(function (st) { box.appendChild(barisAnggaran(st)); });
    tampil($('anggaranCard'), daftar.length > 0);
  }

  function renderAnggaran() {
    $('anggaranBulanMeta').textContent = 'Pemakaian ' + namaBulan(anggaran.bulan) +
      ' dari transaksi pengeluaran. Peringatan mulai 80% batas.';
    var box = $('anggaranList');
    kosongkan(box);
    anggaran.status.forEach(function (st) {
      var kartu = el('article', 'card');
      var atas = el('div', 'card__head');
      atas.appendChild(el('h2', 'card__title', st.kategori));
      var tag = tagStatusAng(st.status);
      atas.appendChild(el('span', tag.kelas, tag.teks));
      kartu.appendChild(atas);
      kartu.appendChild(barProgresAng(st));
      kartu.appendChild(el('p', 'card__meta',
        rp(st.terpakai) + ' dari ' + rp(st.batas) + ' · ' + persenTeksAng(st) +
        (st.sisa >= 0 ? ' · sisa ' + rp(st.sisa) : ' · lewat ' + rp(-st.sisa))));
      if (st.bulan) kartu.appendChild(el('p', 'card__meta', 'Batas khusus ' + namaBulan(st.bulan) + ', menimpa batas umum.'));
      var ubah = el('button', 'link', 'Ubah / hapus');
      ubah.type = 'button';
      ubah.addEventListener('click', function () {
        location.hash = '#/anggaran/' + st.id;
      });
      kartu.appendChild(ubah);
      box.appendChild(kartu);
    });
    var ada = anggaran.status.length > 0;
    tampil($('anggaranList'), ada);
    tampil($('anggaranKosong'), !ada && $('anggaranError').hidden);
  }

  function muatAnggaran() {
    tampil($('anggaranError'), false);
    anggaran.bulan = bulanLokal();
    try {
      anggaran.items = Bridge.call('anggaranList', {}) || [];
      anggaran.status = Bridge.call('statusAnggaran', { bulan: anggaran.bulan }) || [];
    } catch (e) {
      anggaran.items = [];
      anggaran.status = [];
      $('anggaranErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('anggaranError'), true);
    }
    renderAnggaran();
  }

  function bukaAnggaran() {
    muatAnggaran();
  }

  function renderChipAngKat() {
    var aktif = $('inAngKat').value.trim();
    isiChip($('chipsAngKat'), KAT_SARAN.map(function (k) {
      return { value: k, label: k };
    }), aktif, function (v) {
      $('inAngKat').value = v;
      renderChipAngKat();
    });
  }

  function bersihkanErrorAng() {
    ['fldAngKat', 'fldAngBatas', 'fldAngBulan'].forEach(function (f) { $(f).classList.remove('is-error'); });
    ['errAngKat', 'errAngBatas', 'errAngBulan'].forEach(function (f) { tampil($(f), false); });
    tampil($('angFormError'), false);
  }

  function bukaAnggaranForm(id) {
    angForm.id = id || null;
    $('formAnggaran').reset();
    bersihkanErrorAng();
    $('angFormTitle').textContent = 'Tambah anggaran';
    $('btnSimpanAng').textContent = 'Simpan anggaran';
    tampil($('angHapus'), false);

    var a = null;
    if (angForm.id) {
      // Deep link (#/anggaran/<id> langsung): daftar belum dimuat → muat dulu.
      if (!anggaran.items.some(function (x) { return x.id === angForm.id; })) muatAnggaran();
      a = anggaran.items.filter(function (x) { return x.id === angForm.id; })[0] || null;
      if (!a) {
        angForm.id = null;
        if (location.hash !== '#/anggaran') location.hash = '#/anggaran';
        return;
      }
      $('angFormTitle').textContent = 'Ubah anggaran';
      $('btnSimpanAng').textContent = 'Simpan perubahan';
      $('inAngKat').value = a.kategori;
      $('inAngBatas').value = formatNominalTeks(String(a.batas));
      tampil($('angHapus'), true);
    }
    isiPilihanBulanAng(a && a.bulan ? a.bulan : '');
    renderChipAngKat();
  }

  // Pilihan bulan: tiap bulan + bulan yang punya transaksi/anggaran + bulan ini.
  function isiPilihanBulanAng(nilai) {
    var set = {};
    set[bulanLokal()] = true;
    anggaran.items.forEach(function (a) { if (a.bulan) set[a.bulan] = true; });
    try {
      (Bridge.call('transaksiList', { bulan: null, akun_id: null }) || []).forEach(function (t) {
        if (typeof t.tanggal === 'string' && t.tanggal.length >= 7) set[t.tanggal.slice(0, 7)] = true;
      });
    } catch (e) {
      // non-kritis: minimal bulan ini tetap ada
    }
    if (nilai) set[nilai] = true;
    var sel = $('inAngBulan');
    kosongkan(sel);
    var umum = el('option', null, 'Tiap bulan');
    umum.value = '';
    sel.appendChild(umum);
    Object.keys(set).sort().reverse().forEach(function (b) {
      var o = el('option', null, namaBulan(b));
      o.value = b;
      sel.appendChild(o);
    });
    sel.value = nilai || '';
  }

  function simpanAng() {
    bersihkanErrorAng();
    var kat = $('inAngKat').value.trim();
    var batas = nominalDariTeks($('inAngBatas').value);
    var bulan = $('inAngBulan').value || '';
    var valid = true;
    if (!kat) {
      $('fldAngKat').classList.add('is-error');
      $('errAngKatTxt').textContent = 'Isi kategori, mis. Makan.';
      tampil($('errAngKat'), true);
      valid = false;
    }
    if (isNaN(batas) || batas < 0) {
      $('fldAngBatas').classList.add('is-error');
      $('errAngBatasTxt').textContent = 'Isi batas dalam rupiah, mis. 1.500.000 (0 boleh).';
      tampil($('errAngBatas'), true);
      valid = false;
    }
    if (bulan && !/^\d{4}-\d{2}$/.test(bulan)) {
      $('fldAngBulan').classList.add('is-error');
      $('errAngBulanTxt').textContent = 'Bulan harus berformat YYYY-MM.';
      tampil($('errAngBulan'), true);
      valid = false;
    }
    if (!valid) return;

    var payload = { kategori: kat, batas: batas, bulan: bulan === '' ? null : bulan };
    if (angForm.id) payload.id = angForm.id;
    try {
      Bridge.call('anggaranSimpan', payload);
    } catch (e) {
      $('angFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('angFormError'), true);
      return;
    }
    angForm.id = null;
    location.hash = '#/anggaran';
  }

  function konfirmasiHapusAng() {
    if (!angForm.id) return;
    bukaDialog('Hapus anggaran?', 'Batas anggaran kategori ini akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: hapusAng }
    ]);
  }

  function hapusAng() {
    try {
      Bridge.call('anggaranHapus', { id: angForm.id });
    } catch (e) {
      tutupDialog();
      $('angFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('angFormError'), true);
      return;
    }
    tutupDialog();
    angForm.id = null;
    location.hash = '#/anggaran';
  }

  // ── transaksi berulang (tagihan, langganan, cicilan) ─────────────────────
  // Sumber jadwal: Rust (berulangJatuhTempo / berulangCatat). UI hanya
  // menggambar dan meminta konfirmasi; tidak pernah mencatat otomatis.

  var berulang = { items: [], hariIni: '' };
  var brForm = { id: null, arah: 'keluar', akunId: null, jadwal: 'bulanan', aktif: true };

  function labelJadwal(j) {
    return j === 'mingguan' ? 'Mingguan' : j === 'tahunan' ? 'Tahunan' : 'Bulanan';
  }

  function hariLagiTeks(n) {
    if (n < 0) return 'lewat ' + (-n) + ' hari';
    if (n === 0) return 'hari ini';
    return n + ' hari lagi';
  }

  function konfirmasiCatatTagihan(t) {
    bukaDialog('Catat tagihan sekarang?',
      t.nama + ' ' + rp(t.nominal) + ' akan dicatat sebagai transaksi bertanggal ' +
      tanggalPendek(t.tanggal_berikutnya) + '. Jadwal lalu maju satu periode.', [
        { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
        { label: 'Catat', kelas: 'btn btn--primary', fn: function () { catatTagihan(t); } }
      ]);
  }

  function catatTagihan(t) {
    try {
      Bridge.call('berulangCatat', { id: t.id });
    } catch (e) {
      tutupDialog();
      bukaDialog('Gagal mencatat', (e && e.message) ? e.message : 'Terjadi kesalahan.', [
        { label: 'Tutup', kelas: 'btn btn--secondary', fn: tutupDialog }
      ]);
      return;
    }
    tutupDialog();
    if (ruteSekarang === 'beranda') bukaBeranda();
    else muatBerulang();
  }

  function renderTagihan(d) {
    var box = $('tagihanList');
    kosongkan(box);
    var items = (d && d.items) || [];
    items.forEach(function (t) {
      var b = el('div', 'ang');
      var atas = el('div', 'row2');
      atas.appendChild(el('span', 'ang__kat', t.nama));
      atas.appendChild(el('span', 'tag ' + (t.hari_lagi < 0 ? 'tag--down' : t.hari_lagi <= 3 ? 'tag--warn' : 'tag--up'),
        hariLagiTeks(t.hari_lagi)));
      b.appendChild(atas);
      b.appendChild(el('p', 'card__meta', rp(t.nominal) + ' · ' + (t.akun || '') + ' · ' +
        tanggalPendek(t.tanggal_berikutnya) + ' · ' + labelJadwal(t.jadwal)));
      var btn = el('button', 'btn btn--secondary btn--compact', 'Catat sekarang');
      btn.type = 'button';
      btn.addEventListener('click', function () { konfirmasiCatatTagihan(t); });
      b.appendChild(btn);
      box.appendChild(b);
    });
    tampil($('tagihanCard'), items.length > 0);
  }

  // Kartu Beranda: non-kritis, gagal muat = kartu disembunyikan.
  function muatTagihanBeranda() {
    var d = null;
    try {
      d = Bridge.call('berulangJatuhTempo', { tanggal: hariIni() });
    } catch (e) {
      d = null;
    }
    renderTagihan(d);
  }

  function renderBerulang() {
    var box = $('berulangList');
    kosongkan(box);
    berulang.items.forEach(function (b) {
      var kartu = el('article', 'card');
      var atas = el('div', 'card__head');
      atas.appendChild(el('h2', 'card__title', b.nama));
      atas.appendChild(el('span', 'tag ' + (b.aktif ? 'tag--up' : 'tag--down'), b.aktif ? 'Aktif' : 'Nonaktif'));
      kartu.appendChild(atas);
      kartu.appendChild(el('p', 'amt amt--md ' + (b.arah === 'masuk' ? 'up' : 'down'), rpJenis(b.nominal, b.arah)));
      kartu.appendChild(el('p', 'card__meta', labelJadwal(b.jadwal) + ' · ' + b.kategori + ' · ' + (b.akun || '')));
      kartu.appendChild(el('p', 'card__meta', 'Berikutnya ' + tanggalPendek(b.tanggal_berikutnya) +
        ' (' + hariLagiTeks(b.hari_lagi) + ')' +
        (b.terakhir_dibuat ? ' · terakhir dicatat ' + tanggalPendek(b.terakhir_dibuat) : '')));
      var aksi = el('div', 'row2');
      var ubah = el('button', 'btn btn--secondary btn--compact', 'Ubah');
      ubah.type = 'button';
      ubah.addEventListener('click', function () { location.hash = '#/berulang/' + b.id; });
      var hapus = el('button', 'btn btn--danger-ghost btn--compact', 'Hapus');
      hapus.type = 'button';
      hapus.addEventListener('click', function () { konfirmasiHapusBr(b); });
      aksi.appendChild(ubah);
      aksi.appendChild(hapus);
      kartu.appendChild(aksi);
      box.appendChild(kartu);
    });
    var ada = berulang.items.length > 0;
    tampil($('berulangList'), ada);
    tampil($('berulangKosong'), !ada && $('berulangError').hidden);
  }

  function muatBerulang() {
    tampil($('berulangError'), false);
    try {
      var d = Bridge.call('berulangList', { tanggal: hariIni() }) || {};
      berulang.hariIni = d.hari_ini || hariIni();
      berulang.items = d.items || [];
    } catch (e) {
      berulang.items = [];
      $('berulangErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('berulangError'), true);
    }
    renderBerulang();
  }

  function bukaBerulang() {
    muatBerulang();
  }

  function setArahBr(a) {
    brForm.arah = a;
    $('segMasukBr').setAttribute('aria-pressed', String(a === 'masuk'));
    $('segKeluarBr').setAttribute('aria-pressed', String(a === 'keluar'));
  }

  function renderChipBrAkun() {
    isiChip($('chipsBrAkun'), daftarAkunChip(true), brForm.akunId, function (v) {
      brForm.akunId = v;
      renderChipBrAkun();
    });
  }

  function renderChipBrKat() {
    var aktif = $('inBrKat').value.trim();
    isiChip($('chipsBrKat'), KAT_SARAN.map(function (k) {
      return { value: k, label: k };
    }), aktif, function (v) {
      $('inBrKat').value = v;
      renderChipBrKat();
    });
  }

  function renderChipBrJadwal() {
    isiChip($('chipsBrJadwal'), [
      { value: 'bulanan', label: 'Bulanan' },
      { value: 'mingguan', label: 'Mingguan' },
      { value: 'tahunan', label: 'Tahunan' }
    ], brForm.jadwal, function (v) {
      brForm.jadwal = v;
      renderChipBrJadwal();
    });
  }

  function renderChipBrAktif() {
    isiChip($('chipsBrAktif'), [
      { value: true, label: 'Aktif' },
      { value: false, label: 'Nonaktif' }
    ], brForm.aktif, function (v) {
      brForm.aktif = v;
      renderChipBrAktif();
    });
  }

  function bukaBerulangForm(id) {
    brForm.id = id || null;
    $('formBerulang').reset();
    tampil($('brFormError'), false);
    $('brFormTitle').textContent = 'Tambah transaksi berulang';
    $('btnSimpanBr').textContent = 'Simpan template';
    tampil($('brHapus'), false);
    setArahBr('keluar');
    brForm.jadwal = 'bulanan';
    brForm.aktif = true;
    $('inBrTanggal').value = hariIni();

    try {
      if (!dompet.akun.length) muatAkun();
    } catch (e) { dompet.akun = []; }
    brForm.akunId = dompet.akun.length ? dompet.akun[0].id : null;
    renderChipBrAkun();
    renderChipBrKat();
    renderChipBrJadwal();
    renderChipBrAktif();
    if (!brForm.id) return;

    if (!berulang.items.some(function (x) { return x.id === brForm.id; })) muatBerulang();
    var b = berulang.items.filter(function (x) { return x.id === brForm.id; })[0] || null;
    if (!b) {
      brForm.id = null;
      if (location.hash !== '#/berulang') location.hash = '#/berulang';
      return;
    }
    $('brFormTitle').textContent = 'Ubah transaksi berulang';
    $('btnSimpanBr').textContent = 'Simpan perubahan';
    $('inBrNama').value = b.nama;
    $('inBrNominal').value = formatNominalTeks(String(b.nominal));
    setArahBr(b.arah);
    brForm.akunId = b.akun_id;
    renderChipBrAkun();
    $('inBrKat').value = b.kategori;
    renderChipBrKat();
    brForm.jadwal = b.jadwal;
    renderChipBrJadwal();
    brForm.aktif = !!b.aktif;
    renderChipBrAktif();
    $('inBrTanggal').value = b.tanggal_berikutnya;
    tampil($('brHapus'), true);
  }

  function simpanBr() {
    tampil($('brFormError'), false);
    var nama = $('inBrNama').value.trim();
    var nominal = nominalDariTeks($('inBrNominal').value);
    var kat = $('inBrKat').value.trim();
    var tanggal = $('inBrTanggal').value;
    var galat = null;
    if (!nama) galat = 'Isi nama tagihan, mis. Listrik PLN.';
    else if (isNaN(nominal) || !(nominal > 0)) galat = 'Isi nominal dalam rupiah, mis. 285.000.';
    else if (!kat) galat = 'Isi kategori, mis. Tagihan.';
    else if (!tanggal) galat = 'Isi tanggal jatuh tempo berikutnya.';
    else if (brForm.akunId == null) galat = 'Pilih akun dulu.';
    if (galat) {
      $('brFormErrorTxt').textContent = galat;
      tampil($('brFormError'), true);
      return;
    }
    var payload = {
      nama: nama, nominal: nominal, arah: brForm.arah, akun_id: brForm.akunId,
      kategori: kat, jadwal: brForm.jadwal, tanggal_berikutnya: tanggal,
      aktif: brForm.aktif
    };
    if (brForm.id) payload.id = brForm.id;
    try {
      Bridge.call('berulangSimpan', payload);
    } catch (e) {
      $('brFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('brFormError'), true);
      return;
    }
    brForm.id = null;
    location.hash = '#/berulang';
  }

  function konfirmasiHapusBr(b) {
    bukaDialog('Hapus template?', '"' + b.nama + '" akan dihapus permanen. Transaksi yang sudah tercatat tidak ikut terhapus.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: function () { hapusBr(b.id); } }
    ]);
  }

  function hapusBr(id) {
    try {
      Bridge.call('berulangHapus', { id: id });
    } catch (e) {
      tutupDialog();
      $('berulangErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('berulangError'), true);
      return;
    }
    tutupDialog();
    if (ruteSekarang === 'berulangform') location.hash = '#/berulang';
    else muatBerulang();
  }

  // ── laporan bulanan (per kategori, tren, ekspor CSV) ────────────────────
  // Sumber angka: laporanBulan di Rust. UI hanya menggambar, tidak menghitung
  // ulang total/persen. Bulan yang dipilih disimpan di state supaya tombol
  // prev/next tidak perlu mengubah hash.

  var laporan = { bulan: '', data: null };

  function geserBulanJs(bulan, delta) {
    var y = parseInt(bulan.slice(0, 4), 10);
    var m = parseInt(bulan.slice(5, 7), 10) - 1 + delta;
    y += Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    return y + '-' + ('0' + (m + 1)).slice(-2);
  }

  // Tinggi bar tren relatif terhadap nilai terbesar di jendela (min 1 supaya
  // bar nol tetap terlihat sebagai garis tipis).
  function renderTren(tren) {
    var box = $('lapTren');
    kosongkan(box);
    var maks = 1;
    tren.forEach(function (t) { maks = Math.max(maks, t.pemasukan, t.pengeluaran); });
    tren.forEach(function (t) {
      var col = el('div', 'tren__col');
      col.setAttribute('title', namaBulan(t.bulan) + ': masuk ' + rp(t.pemasukan) + ', keluar ' + rp(t.pengeluaran));
      var bars = el('div', 'tren__bars');
      var bMasuk = el('div', 'tren__bar');
      bMasuk.style.height = Math.round(t.pemasukan * 100 / maks) + '%';
      var bKeluar = el('div', 'tren__bar tren__bar--keluar');
      bKeluar.style.height = Math.round(t.pengeluaran * 100 / maks) + '%';
      bars.appendChild(bMasuk);
      bars.appendChild(bKeluar);
      col.appendChild(bars);
      col.appendChild(el('span', 'tren__label', t.bulan.slice(5, 7) + '/' + t.bulan.slice(2, 4)));
      box.appendChild(col);
    });
  }

  // Selisih + persen pembanding dihitung di UI dari angka mentah Rust
  // (satu tempat; Rust hanya kirim angka bulan ini & bulan lalu).
  function persenSelisih(delta, dasar) {
    if (!(dasar > 0)) return '—';
    var v = delta * 100 / dasar;
    var s = Math.abs(v).toFixed(1).replace('.', ',') + '%';
    if (v > 0) return '+' + s;
    if (v < 0) return '−' + s;
    return s;
  }

  function barisBanding(kat, kini, lalu, naikBaik) {
    var delta = kini - lalu;
    var item = el('div', 'banding__item');
    var head = el('div', 'banding__head');
    head.appendChild(el('span', 'banding__kat', kat));
    var panah = delta > 0 ? '▲' : (delta < 0 ? '▼' : '=');
    var kelas = 'banding__delta' + (delta === 0
      ? ' banding__delta--rata'
      : ((delta > 0) === naikBaik ? ' up' : ' down'));
    var d = el('span', kelas, panah + ' ' + rpTanda(delta) + ' · ' + persenSelisih(delta, lalu));
    d.setAttribute('data-arah', delta > 0 ? 'naik' : (delta < 0 ? 'turun' : 'sama'));
    head.appendChild(d);
    item.appendChild(head);
    item.appendChild(el('p', 'card__meta', 'Bulan ini ' + rp(kini) + ' · bulan lalu ' + rp(lalu)));
    return item;
  }

  function renderBanding(d) {
    var s = d.sebelum;
    if (!s) s = { bulan: geserBulanJs(d.bulan, -1), pemasukan: 0, pengeluaran: 0, saldo: 0 };
    $('lapBandingJudul').textContent = 'Vs bulan lalu (' + namaBulan(s.bulan) + ')';
    var list = $('lapBandingList');
    kosongkan(list);
    list.appendChild(barisBanding('Pemasukan', d.pemasukan, s.pemasukan, true));
    list.appendChild(barisBanding('Pengeluaran', d.pengeluaran, s.pengeluaran, false));
    tampil($('lapBandingKosong'), s.pemasukan === 0 && s.pengeluaran === 0);
  }

  function renderLaporan(d) {
    $('lapBulan').textContent = namaBulan(d.bulan);
    $('lapMasuk').textContent = '+' + rp(d.pemasukan);
    $('lapKeluar').textContent = '−' + rp(d.pengeluaran);
    $('lapSaldo').textContent = rp(d.saldo);
    $('lapSaldo').className = 'amt ' + (d.saldo >= 0 ? 'up' : 'down');
    $('lapPersenMeta').textContent = d.persen_keluar === null || d.persen_keluar === undefined
      ? 'Pengeluaran dari pemasukan: — (pemasukan 0)'
      : 'Pengeluaran ' + d.persen_keluar + '% dari pemasukan';

    renderBanding(d);
    renderTren(d.tren || []);

    var list = $('lapKatList');
    kosongkan(list);
    d.kategori.forEach(function (k) {
      var b = el('div', 'ang');
      var atas = el('div', 'row2');
      atas.appendChild(el('span', 'ang__kat', k.kategori));
      atas.appendChild(el('span', 'num', rp(k.jumlah)));
      b.appendChild(atas);
      var wrap = el('div', 'prog');
      var isi = el('div', 'prog__isi');
      isi.style.width = Math.max(0, Math.min(100, k.persen === null || k.persen === undefined ? 100 : k.persen)) + '%';
      wrap.appendChild(isi);
      b.appendChild(wrap);
      b.appendChild(el('p', 'card__meta', k.n + ' transaksi · ' +
        (k.persen === null || k.persen === undefined ? '—' : k.persen + '% dari pemasukan')));
      list.appendChild(b);
    });
    $('lapKatMeta').textContent = d.kategori.length + ' kategori';
    tampil(list, d.kategori.length > 0);
    tampil($('lapKatKosong'), d.kategori.length === 0);
    tampil($('lapData'), true);
    tampil($('laporanError'), false);
  }

  function muatLaporan() {
    tampil($('laporanError'), false);
    tampil($('lapExportOk'), false);
    tampil($('lapExportError'), false);
    try {
      laporan.data = Bridge.call('laporanBulan', { bulan: laporan.bulan });
    } catch (e) {
      laporan.data = null;
      tampil($('lapData'), false);
      $('laporanErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('laporanError'), true);
      return;
    }
    renderLaporan(laporan.data);
  }

  function bukaLaporan() {
    if (!laporan.bulan) laporan.bulan = bulanLokal();
    muatLaporan();
  }

  function geserLaporan(delta) {
    laporan.bulan = geserBulanJs(laporan.bulan || bulanLokal(), delta);
    muatLaporan();
  }

  function eksporLaporan() {
    var btn = $('btnLapExport');
    var txt = $('btnLapExportTxt');
    tampil($('lapExportOk'), false);
    tampil($('lapExportError'), false);
    btn.disabled = true;
    txt.textContent = 'Mengekspor…';
    setTimeout(function () {
      var hasil = null, galat = null;
      try {
        var dest = (window.NativeBridge && typeof window.NativeBridge.pathExportCsv === 'function')
          ? window.NativeBridge.pathExportCsv()
          : null;
        if (!dest) throw new Error('Penyimpanan ekspor tidak tersedia di perangkat ini.');
        hasil = Bridge.call('laporanCsv', { bulan: laporan.bulan, dest: dest });
      } catch (e) {
        galat = e;
      }
      btn.disabled = false;
      txt.textContent = 'Ekspor CSV laporan';
      if (galat) {
        $('lapExportErrorTxt').textContent = (galat.message || 'Terjadi kesalahan.');
        tampil($('lapExportError'), true);
        return;
      }
      $('lapExportCount').textContent = 'CSV tersimpan: ' + ((hasil && hasil.kategori) || 0) +
        ' kategori, ' + ((hasil && hasil.tren) || 0) + ' bulan tren.';
      $('lapExportPath').textContent = (hasil && hasil.path) || '';
      tampil($('lapExportOk'), true);
    }, 30);
  }


  // ── utang/piutang ───────────────────────────────────────────────────────

  var utang = { items: [], ringkasan: null, hari: '', arah: 'piutang' };
  var utForm = { id: null };

  function statusJatuhTempoUt(u) {
    if (u.status_jatuh_tempo === 'lewat') return { kelas: 'down', teks: 'Lewat ' + (-u.hari_ke_jatuh_tempo) + ' hari' };
    if (u.status_jatuh_tempo === 'dekat') return { kelas: '', teks: u.hari_ke_jatuh_tempo + ' hari lagi' };
    return null;
  }

  function renderUtang() {
    var r = utang.ringkasan || {};
    $('utTotalPiutang').textContent = rp(r.piutang || 0);
    $('utTotalUtang').textContent = rp(r.utang || 0);
    var saldo = $('utTotalSaldo');
    saldo.textContent = rpTanda(r.saldo || 0);
    saldo.className = 'amt amt--md ' + ((r.saldo || 0) > 0 ? 'up' : (r.saldo || 0) < 0 ? 'down' : '');

    var box = $('utList');
    kosongkan(box);
    utang.items.forEach(function (u) {
      var kartu = el('article', 'card');
      var atas = el('div', 'card__head');
      atas.appendChild(el('h3', 'card__title', u.nama_pihak));
      atas.appendChild(el('span', 'tag ' + (u.arah === 'piutang' ? 'tag--up' : 'tag--down'),
        u.arah === 'piutang' ? 'Piutang' : 'Utang'));
      kartu.appendChild(atas);

      kartu.appendChild(el('p', 'amt amt--lg ' + (u.lunas ? '' : (u.arah === 'piutang' ? 'up' : 'down')),
        (u.arah === 'piutang' ? '+' : '−') + rp(u.nominal)));
      kartu.appendChild(el('p', 'card__meta', tanggalPendek(u.tanggal) +
        (u.jatuh_tempo ? ' · jatuh tempo ' + tanggalPendek(u.jatuh_tempo) : ' · tanpa jatuh tempo')));
      var jatuh = statusJatuhTempoUt(u);
      if (u.lunas) {
        kartu.appendChild(el('p', 'card__meta', 'Lunas' + (u.tanggal_lunas ? ' ' + tanggalPendek(u.tanggal_lunas) : '')));
      } else if (jatuh) {
        kartu.appendChild(el('p', 'card__meta ' + jatuh.kelas, jatuh.teks));
      }
      if (u.catatan) kartu.appendChild(el('p', 'card__meta', u.catatan));

      var aksi = el('div', 'row2');
      var ubah = el('button', 'btn btn--secondary btn--compact', 'Ubah');
      ubah.type = 'button';
      ubah.addEventListener('click', function () { location.hash = '#/utang/' + u.id; });
      var lunas = el('button', 'btn btn--danger-ghost btn--compact', u.lunas ? 'Batal lunas' : 'Lunas');
      lunas.type = 'button';
      lunas.addEventListener('click', function () { tandaiLunas(u); });
      aksi.appendChild(ubah);
      aksi.appendChild(lunas);
      kartu.appendChild(aksi);
      box.appendChild(kartu);
    });

    var belum = utang.items.filter(function (u) { return !u.lunas; }).length;
    $('utRingkas').textContent = utang.items.length
      ? belum + ' belum lunas dari ' + utang.items.length + ' catatan' : '';
    tampil($('utKosong'), utang.items.length === 0 && $('utError').hidden);
    tampil($('utList'), utang.items.length > 0);
  }

  function muatUtang() {
    tampil($('utError'), false);
    try {
      var d = Bridge.call('utangList', { tanggal: hariIni() }) || {};
      utang.hari = d.hari_ini || hariIni();
      utang.items = d.items || [];
      utang.ringkasan = d.ringkasan || null;
    } catch (e) {
      utang.items = [];
      utang.ringkasan = null;
      $('utErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('utError'), true);
    }
    renderUtang();
  }

  function tandaiLunas(u) {
    try {
      Bridge.call('utangLunasi', { id: u.id, lunas: !u.lunas, tanggal: hariIni() });
    } catch (e) {
      $('utErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('utError'), true);
      return;
    }
    muatUtang();
  }

  function setArahUt(a) {
    utang.arah = a;
    $('segPiutang').setAttribute('aria-pressed', String(a === 'piutang'));
    $('segUtang').setAttribute('aria-pressed', String(a === 'utang'));
  }

  function bersihkanErrorUt() {
    $('fldUtNominal').classList.remove('is-error');
    tampil($('errUtNominal'), false);
    tampil($('utFormError'), false);
  }

  function bukaUtangForm(id) {
    utForm.id = id || null;
    // Deep link langsung ke #/utang/<id>: daftar belum dimuat → muat dulu.
    if (utForm.id && !utang.items.some(function (x) { return x.id === utForm.id; })) muatUtang();
    $('formUtang').reset();
    bersihkanErrorUt();
    $('utFormTitle').textContent = 'Tambah utang';
    $('btnSimpanUt').textContent = 'Simpan';
    tampil($('utHapus'), false);
    $('inUtTanggal').value = hariIni();
    setArahUt('piutang');

    if (!utForm.id) return;
    var u = utang.items.filter(function (x) { return x.id === utForm.id; })[0] || null;
    if (!u) {
      utForm.id = null;
      if (location.hash !== '#/utang') location.hash = '#/utang';
      return;
    }
    $('utFormTitle').textContent = 'Ubah utang';
    $('btnSimpanUt').textContent = 'Simpan perubahan';
    $('inUtPihak').value = u.nama_pihak || '';
    setArahUt(u.arah === 'utang' ? 'utang' : 'piutang');
    $('inUtNominal').value = formatNominalTeks(String(u.nominal));
    $('inUtTanggal').value = u.tanggal || hariIni();
    $('inUtJatuh').value = u.jatuh_tempo || '';
    $('inUtCatatan').value = u.catatan || '';
    tampil($('utHapus'), true);
  }

  function simpanUt() {
    bersihkanErrorUt();
    var nominal = nominalDariTeks($('inUtNominal').value);
    if (isNaN(nominal) || !(nominal > 0)) {
      $('fldUtNominal').classList.add('is-error');
      $('errUtNominalTxt').textContent = 'Isi nominal rupiah, mis. 250.000.';
      tampil($('errUtNominal'), true);
      return;
    }
    var payload = {
      nama_pihak: $('inUtPihak').value.trim(),
      arah: utang.arah,
      nominal: nominal,
      tanggal: $('inUtTanggal').value || hariIni(),
      jatuh_tempo: $('inUtJatuh').value || null,
      catatan: $('inUtCatatan').value.trim()
    };
    if (utForm.id) payload.id = utForm.id;
    try {
      Bridge.call('utangSimpan', payload);
    } catch (e) {
      $('utFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('utFormError'), true);
      return;
    }
    utForm.id = null;
    location.hash = '#/utang';
  }

  function konfirmasiHapusUt() {
    if (!utForm.id) return;
    bukaDialog('Hapus catatan?', 'Catatan utang ini akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: hapusUt }
    ]);
  }

  function hapusUt() {
    try {
      Bridge.call('utangHapus', { id: utForm.id });
    } catch (e) {
      tutupDialog();
      $('utFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('utFormError'), true);
      return;
    }
    tutupDialog();
    utForm.id = null;
    location.hash = '#/utang';
  }

  // ── target tabungan (progres otomatis dari simpanan / setoran manual) ──
  // Sumber angka: targetList di Rust (tersimpan, persen, perkiraan tanggal).
  // UI tidak menghitung ulang; hanya menggambar bar progres dan daftar setoran.

  var target = { items: [] };
  var tgForm = { id: null, sumber: 'manual', aktif: true };

  function persenTg(p) {
    return desimal(p) + '%';
  }

  function tagStatusTg(t) {
    if (t.tercapai) return { kelas: 'tag tag--up', teks: 'Tercapai' };
    if (!t.aktif) return { kelas: 'tag tag--down', teks: 'Nonaktif' };
    return { kelas: 'tag tag--warn', teks: persenTg(t.persen) };
  }

  function barProgresTg(t) {
    var wrap = el('div', 'prog');
    var isi = el('div', 'prog__isi' + (t.tercapai ? '' : ' prog__isi--warn'));
    isi.style.width = Math.max(0, Math.min(100, t.persen)) + '%';
    wrap.appendChild(isi);
    return wrap;
  }

  function barisTargetTg(t, ringkas) {
    var kartu = el('article', ringkas ? 'ang' : 'card');
    if (!ringkas) {
      var atas = el('div', 'card__head');
      atas.appendChild(el('h2', 'card__title', t.nama));
      var tag = tagStatusTg(t);
      atas.appendChild(el('span', tag.kelas, tag.teks));
      kartu.appendChild(atas);
    } else {
      var atasR = el('div', 'row2');
      atasR.appendChild(el('span', 'ang__kat', t.nama));
      var tagR = tagStatusTg(t);
      atasR.appendChild(el('span', tagR.kelas, tagR.teks));
      kartu.appendChild(atasR);
    }
    kartu.appendChild(barProgresTg(t));
    kartu.appendChild(el('p', 'card__meta',
      rp(t.tersimpan) + ' dari ' + rp(t.nominal_target) + ' · ' + persenTg(t.persen) + ' · sisa ' + rp(t.sisa)));
    if (t.terkumpul > t.nominal_target) {
      kartu.appendChild(el('p', 'card__meta',
        'Total setoran ' + rp(t.terkumpul) + ' · kelebihan dihitung sampai target saja'));
    }
    if (t.tanggal_target) kartu.appendChild(el('p', 'card__meta', 'Tenggat rencana ' + tanggalPendek(t.tanggal_target)));
    if (t.simpanan) kartu.appendChild(el('p', 'card__meta', 'Sumber: simpanan ' + t.simpanan));
    if (t.tercapai) {
      kartu.appendChild(el('p', 'card__meta', 'Target tercapai.'));
    } else if (t.perkiraan_tanggal) {
      kartu.appendChild(el('p', 'card__meta',
        'Perkiraan tercapai ' + tanggalPendek(t.perkiraan_tanggal) + ' (' + t.hari_lagi + ' hari lagi) dari laju setoran.'));
    } else if (!t.simpanan) {
      kartu.appendChild(el('p', 'card__meta', 'Belum ada setoran. Perkiraan tanggal belum tersedia.'));
    }
    if (!ringkas) {
      var ubah = el('button', 'link', 'Ubah / setor');
      ubah.type = 'button';
      ubah.addEventListener('click', function () {
        location.hash = '#/target/' + t.id;
      });
      kartu.appendChild(ubah);
    }
    return kartu;
  }

  function renderTarget() {
    var box = $('targetList');
    kosongkan(box);
    target.items.forEach(function (t) { box.appendChild(barisTargetTg(t, false)); });
    var ada = target.items.length > 0;
    tampil(box, ada);
    tampil($('targetKosong'), !ada && $('targetError').hidden);
  }

  function muatTarget() {
    tampil($('targetError'), false);
    try {
      var d = Bridge.call('targetList', { tanggal: hariIni() }) || {};
      target.items = d.items || [];
    } catch (e) {
      target.items = [];
      $('targetErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('targetError'), true);
    }
    renderTarget();
  }

  // Kartu ringkas Beranda: non-kritis, gagal muat = kartu disembunyikan.
  function muatTargetRingkas() {
    var daftar = [];
    try {
      daftar = (Bridge.call('targetList', { tanggal: hariIni() }) || {}).items || [];
    } catch (e) {
      daftar = [];
    }
    daftar = daftar.filter(function (t) { return t.aktif; });
    var box = $('targetRingkas');
    kosongkan(box);
    daftar.forEach(function (t) { box.appendChild(barisTargetTg(t, true)); });
    tampil($('targetCard'), daftar.length > 0);
  }

  function setSumberTg(s) {
    tgForm.sumber = s === 'simpanan' ? 'simpanan' : 'manual';
    $('segTgManual').setAttribute('aria-pressed', String(tgForm.sumber === 'manual'));
    $('segTgSimpanan').setAttribute('aria-pressed', String(tgForm.sumber === 'simpanan'));
    tampil($('fldTgSimpanan'), tgForm.sumber === 'simpanan');
    $('tgSumberHelp').textContent = tgForm.sumber === 'simpanan'
      ? 'Progres = pokok simpanan yang dipilih (bunga tidak dihitung). Perkiraan tanggal tidak dihitung untuk sumber ini.'
      : 'Setoran manual: catat tiap setor; perkiraan tanggal dihitung dari laju rata-rata setoran.';
    renderSetoranTg();
  }

  function setAktifTg(a) {
    tgForm.aktif = !!a;
    $('segTgAktif').setAttribute('aria-pressed', String(tgForm.aktif));
    $('segTgNonaktif').setAttribute('aria-pressed', String(!tgForm.aktif));
  }

  function bersihkanErrorTg() {
    ['fldTgNama', 'fldTgNominal', 'fldTgSimpanan', 'fldTgSetorNominal'].forEach(function (f) {
      $(f).classList.remove('is-error');
    });
    ['errTgNama', 'errTgNominal', 'errTgSimpanan', 'errTgSetorNominal'].forEach(function (e) {
      tampil($(e), false);
    });
    tampil($('tgFormError'), false);
  }

  function isiPilihanSimpananTg(nilai) {
    var sel = $('inTgSimpanan');
    kosongkan(sel);
    var kosong = el('option', null, 'Pilih simpanan');
    kosong.value = '';
    sel.appendChild(kosong);
    var daftar = [];
    try {
      daftar = (Bridge.call('simpananList', { tanggal: hariIni() }) || {}).items || [];
    } catch (e) {
      daftar = [];
    }
    daftar.forEach(function (s) {
      var o = el('option', null, s.nama + ' · ' + rp(s.pokok));
      o.value = String(s.id);
      sel.appendChild(o);
    });
    sel.value = nilai != null ? String(nilai) : '';
  }

  function targetSekarang() {
    return target.items.filter(function (x) { return x.id === tgForm.id; })[0] || null;
  }

  function renderSetoranTg() {
    var t = targetSekarang();
    var tampilSetor = !!(t && t.simpanan_id == null);
    tampil($('tgSetorSec'), tampilSetor);
    if (!tampilSetor) {
      kosongkan($('tgSetoranList'));
      return;
    }
    var setoran = t.setoran || [];
    var box = $('tgSetoranList');
    kosongkan(box);
    setoran.forEach(function (s) {
      var baris = el('div', 'row2');
      baris.appendChild(el('span', 'card__meta', tanggalPendek(s.tanggal) + ' · ' + rp(s.nominal)));
      var x = el('button', 'link', 'Hapus');
      x.type = 'button';
      x.addEventListener('click', function () { konfirmasiHapusSetorTg(s); });
      baris.appendChild(x);
      box.appendChild(baris);
    });
    tampil($('tgSetorKosong'), setoran.length === 0);
  }

  function bukaTargetForm(id) {
    tgForm.id = id || null;
    if (tgForm.id && !target.items.some(function (x) { return x.id === tgForm.id; })) muatTarget();
    $('formTarget').reset();
    bersihkanErrorTg();
    $('tgFormTitle').textContent = 'Tambah target';
    $('btnSimpanTg').textContent = 'Simpan target';
    tampil($('tgHapus'), false);
    tampil($('fldTgAktif'), false);
    setAktifTg(true);
    $('inTgSetorTanggal').value = hariIni();
    setSumberTg('manual');

    var t = tgForm.id ? targetSekarang() : null;
    if (tgForm.id && !t) {
      tgForm.id = null;
      if (location.hash !== '#/target') location.hash = '#/target';
      return;
    }
    if (!t) {
      isiPilihanSimpananTg(null);
      return;
    }
    $('tgFormTitle').textContent = 'Ubah target';
    $('btnSimpanTg').textContent = 'Simpan perubahan';
    tampil($('tgHapus'), true);
    tampil($('fldTgAktif'), true);
    $('inTgNama').value = t.nama || '';
    $('inTgNominal').value = formatNominalTeks(String(t.nominal_target));
    $('inTgTanggal').value = t.tanggal_target || '';
    setAktifTg(t.aktif);
    isiPilihanSimpananTg(t.simpanan_id);
    setSumberTg(t.simpanan_id != null ? 'simpanan' : 'manual');
  }

  function simpanTg() {
    bersihkanErrorTg();
    var nama = $('inTgNama').value.trim();
    var nominal = nominalDariTeks($('inTgNominal').value);
    var valid = true;
    if (!nama) {
      $('fldTgNama').classList.add('is-error');
      $('errTgNamaTxt').textContent = 'Isi nama target, mis. Dana darurat.';
      tampil($('errTgNama'), true);
      valid = false;
    }
    if (!isFinite(nominal) || nominal <= 0) {
      $('fldTgNominal').classList.add('is-error');
      $('errTgNominalTxt').textContent = 'Isi nominal target, mis. 5.000.000.';
      tampil($('errTgNominal'), true);
      valid = false;
    }
    var simpananId = null;
    if (tgForm.sumber === 'simpanan') {
      var v = $('inTgSimpanan').value;
      simpananId = v ? parseInt(v, 10) : null;
      if (!simpananId) {
        $('fldTgSimpanan').classList.add('is-error');
        $('errTgSimpananTxt').textContent = 'Pilih simpanan sumber dulu.';
        tampil($('errTgSimpanan'), true);
        valid = false;
      }
    }
    if (!valid) return;
    var payload = {
      nama: nama,
      nominal_target: nominal,
      tanggal_target: $('inTgTanggal').value || null,
      simpanan_id: simpananId,
      aktif: tgForm.aktif
    };
    if (tgForm.id) payload.id = tgForm.id;
    try {
      Bridge.call('targetSimpan', payload);
    } catch (e) {
      $('tgFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('tgFormError'), true);
      return;
    }
    tgForm.id = null;
    location.hash = '#/target';
  }

  function konfirmasiHapusTg() {
    if (!tgForm.id) return;
    bukaDialog('Hapus target?', 'Target dan riwayat setorannya akan dihapus permanen.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: hapusTg }
    ]);
  }

  function hapusTg() {
    try {
      Bridge.call('targetHapus', { id: tgForm.id });
    } catch (e) {
      tutupDialog();
      $('tgFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('tgFormError'), true);
      return;
    }
    tutupDialog();
    tgForm.id = null;
    location.hash = '#/target';
  }

  function simpanSetorTg() {
    bersihkanErrorTg();
    if (!tgForm.id) return;
    var nominal = nominalDariTeks($('inTgSetorNominal').value);
    if (!isFinite(nominal) || nominal <= 0) {
      $('fldTgSetorNominal').classList.add('is-error');
      $('errTgSetorNominalTxt').textContent = 'Isi nominal setoran, mis. 500.000.';
      tampil($('errTgSetorNominal'), true);
      return;
    }
    try {
      Bridge.call('targetSetor', {
        target_id: tgForm.id,
        nominal: nominal,
        tanggal: $('inTgSetorTanggal').value || hariIni()
      });
    } catch (e) {
      $('tgFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('tgFormError'), true);
      return;
    }
    $('inTgSetorNominal').value = '';
    muatTarget();
    renderSetoranTg();
  }

  function konfirmasiHapusSetorTg(s) {
    bukaDialog('Hapus setoran?', 'Setoran ' + rp(s.nominal) + ' tanggal ' + tanggalPendek(s.tanggal) + ' akan dihapus.', [
      { label: 'Batal', kelas: 'btn btn--secondary', fn: tutupDialog },
      { label: 'Hapus', kelas: 'btn btn--danger', fn: function () { hapusSetorTg(s.id); } }
    ]);
  }

  function hapusSetorTg(id) {
    try {
      Bridge.call('targetSetorHapus', { id: id });
    } catch (e) {
      tutupDialog();
      $('tgFormErrorTxt').textContent = (e && e.message) ? e.message : 'Terjadi kesalahan.';
      tampil($('tgFormError'), true);
      return;
    }
    tutupDialog();
    muatTarget();
    renderSetoranTg();
  }

  // ── router hash ──────────────────────────────────────────────────────────

  function urai(hash) {
    return (hash || '').replace(/^#\/?/, '').split('/').filter(function (s) {
      return s.length > 0;
    });
  }

  function renderRute() {
    simpanRute(location.hash);
    var bagian = urai(location.hash);
    var kepala = bagian[0] || 'beranda';
    var layar, judul, tab = null, kembali = null, ikon = 'wallet';

    if (kepala === 'beranda' && bagian.length <= 1) {
      layar = 'beranda';
      tab = 'beranda';
    } else if (kepala === 'dompet') {
      if (bagian.length === 1) {
        layar = 'dompet'; tab = 'dompet'; judul = 'Dompet'; ikon = 'wallet';
      } else if (bagian[1] === 'baru') {
        layar = 'txform';
        judul = bagian[2] === 'masuk' ? 'Pemasukan' : bagian[2] === 'keluar' ? 'Pengeluaran' : 'Transaksi';
        ikon = 'plus';
        kembali = '#/dompet';
      } else {
        layar = 'txform'; judul = 'Ubah transaksi'; ikon = 'wallet'; kembali = '#/dompet';
      }
    } else if (kepala === 'emas') {
      tab = 'emas';
      if (bagian.length === 1) {
        layar = 'emas'; judul = 'Emas'; ikon = 'coins';
      } else {
        layar = 'emasform';
        judul = bagian[1] === 'baru' ? 'Beli Emas' : 'Detail Emas';
        ikon = 'coins';
        kembali = '#/emas';
      }
    } else if (kepala === 'simpanan') {
      // Sublayar Dompet: tab Dompet tetap aktif di daftar; form tanpa tabbar.
      if (bagian.length === 1) {
        layar = 'simpanan'; tab = 'dompet'; judul = 'Simpanan'; ikon = 'saving';
      } else {
        layar = 'simpananform';
        judul = bagian[1] === 'baru' ? 'Tambah simpanan' : 'Ubah simpanan';
        ikon = 'saving';
        kembali = '#/simpanan';
      }
    } else if (kepala === 'anggaran') {
      // Sublayar Dompet: tab Dompet tetap aktif di daftar; form tanpa tabbar.
      if (bagian.length === 1) {
        layar = 'anggaran'; tab = 'dompet'; judul = 'Anggaran'; ikon = 'target';
      } else {
        layar = 'anggaranform';
        judul = bagian[1] === 'baru' ? 'Tambah anggaran' : 'Ubah anggaran';
        ikon = 'target';
        kembali = '#/anggaran';
      }
    } else if (kepala === 'berulang') {
      // Sublayar Dompet: tab Dompet tetap aktif di daftar; form tanpa tabbar.
      if (bagian.length === 1) {
        layar = 'berulang'; tab = 'dompet'; judul = 'Transaksi berulang'; ikon = 'refresh-cw';
      } else {
        layar = 'berulangform';
        judul = bagian[1] === 'baru' ? 'Tambah transaksi berulang' : 'Ubah transaksi berulang';
        ikon = 'refresh-cw';
        kembali = '#/berulang';
      }
    } else if (kepala === 'laporan') {
      layar = 'laporan'; tab = 'dompet'; judul = 'Laporan'; ikon = 'receipt';
      kembali = '#/dompet';
    } else if (kepala === 'utang') {
      // Sublayar Dompet: tab Dompet tetap aktif di daftar; form tanpa tabbar.
      if (bagian.length === 1) {
        layar = 'utang'; tab = 'dompet'; judul = 'Utang & piutang'; ikon = 'receipt';
      } else {
        layar = 'utangform';
        judul = bagian[1] === 'baru' ? 'Tambah utang' : 'Ubah utang';
        ikon = 'receipt';
        kembali = '#/utang';
      }
    } else if (kepala === 'target') {
      // Sublayar Dompet: tab Dompet tetap aktif di daftar; form tanpa tabbar.
      if (bagian.length === 1) {
        layar = 'target'; tab = 'dompet'; judul = 'Target tabungan'; ikon = 'target';
      } else {
        layar = 'targetform';
        judul = bagian[1] === 'baru' ? 'Tambah target' : 'Ubah target';
        ikon = 'target';
        kembali = '#/target';
      }
    } else if (kepala === 'notifikasi') {
      layar = 'notif'; tab = 'notifikasi'; judul = 'Notifikasi'; ikon = 'bell';
    } else if (kepala === 'pengaturan') {
      layar = 'set'; judul = 'Pengaturan'; ikon = 'settings'; kembali = '#/beranda';
    } else {
      layar = 'beranda';
      tab = 'beranda';
    }

    ruteSekarang = layar;

    tampil($('tabbar'), !!tab);
    var tabEls = document.querySelectorAll('.tab');
    for (var i = 0; i < tabEls.length; i++) {
      if (tabEls[i].getAttribute('data-tab') === tab) tabEls[i].setAttribute('aria-current', 'page');
      else tabEls[i].removeAttribute('aria-current');
    }

    if (layar === 'beranda') {
      tampilSemuaLayar(null);
      tampil($('scr-beranda'), true);
      bukaBeranda();
      return;
    }

    if (timerMuat) { clearTimeout(timerMuat); timerMuat = null; }
    tampilSemuaLayar(layar);
    if (layar === 'dompet') {
      bukaDompet();
      return;
    }
    if (layar === 'txform') {
      bukaFormRute(bagian);
      return;
    }
    if (layar === 'emas') {
      bukaEmas();
      return;
    }
    if (layar === 'emasform') {
      // #/emas/baru = tambah; #/emas/<id> = ubah (dengan tombol hapus).
      var idEmas = bagian[1] && bagian[1] !== 'baru' ? parseInt(bagian[1], 10) : null;
      bukaEmasForm(isNaN(idEmas) ? null : idEmas);
      return;
    }
    if (layar === 'simpanan') {
      bukaSimpanan();
      return;
    }
    if (layar === 'simpananform') {
      // #/simpanan/baru = tambah; #/simpanan/<id> = ubah (dengan tombol hapus).
      var idSp = bagian[1] && bagian[1] !== 'baru' ? parseInt(bagian[1], 10) : null;
      bukaSimpananForm(isNaN(idSp) ? null : idSp);
      return;
    }
    if (layar === 'utang') {
      muatUtang();
      return;
    }
    if (layar === 'utangform') {
      var idUt = bagian[1] && bagian[1] !== 'baru' ? parseInt(bagian[1], 10) : null;
      bukaUtangForm(isNaN(idUt) ? null : idUt);
      return;
    }
    if (layar === 'notif') {
      bukaNotif();
      return;
    }
    if (layar === 'anggaran') {
      bukaAnggaran();
      return;
    }
    if (layar === 'anggaranform') {
      // #/anggaran/baru = tambah; #/anggaran/<id> = ubah (dengan tombol hapus).
      var idAng = bagian[1] && bagian[1] !== 'baru' ? parseInt(bagian[1], 10) : null;
      bukaAnggaranForm(isNaN(idAng) ? null : idAng);
      return;
    }
    if (layar === 'berulang') {
      bukaBerulang();
      return;
    }
    if (layar === 'berulangform') {
      // #/berulang/baru = tambah; #/berulang/<id> = ubah (dengan tombol hapus).
      var idBr = bagian[1] && bagian[1] !== 'baru' ? parseInt(bagian[1], 10) : null;
      bukaBerulangForm(isNaN(idBr) ? null : idBr);
      return;
    }
    if (layar === 'laporan') {
      bukaLaporan();
      return;
    }
    if (layar === 'target') {
      muatTarget();
      return;
    }
    if (layar === 'targetform') {
      // #/target/baru = tambah; #/target/<id> = ubah (dengan tombol hapus).
      var idTg = bagian[1] && bagian[1] !== 'baru' ? parseInt(bagian[1], 10) : null;
      bukaTargetForm(isNaN(idTg) ? null : idTg);
      return;
    }
    if (layar === 'set') {
      bukaSet();
      return;
    }
  }

  var SEMUA_LAYAR = ['scr-beranda', 'scr-dompet', 'scr-txform', 'scr-emas', 'scr-emasform', 'scr-simpanan', 'scr-simpananform', 'scr-anggaran', 'scr-anggaranform', 'scr-berulang', 'scr-berulangform', 'scr-utang', 'scr-utangform', 'scr-target', 'scr-targetform', 'scr-laporan', 'scr-notif', 'scr-set'];

  function tampilSemuaLayar(aktif) {
    SEMUA_LAYAR.forEach(function (id) {
      tampil($(id), id === 'scr-' + aktif);
    });
  }

  // ── awal ────────────────────────────────────────────────────────────────

  $('btnCobaLagi').addEventListener('click', bukaBeranda);
  $('segMasuk').addEventListener('click', function () { setJenis('masuk'); });
  $('segKeluar').addEventListener('click', function () { setJenis('keluar'); });
  $('formTx').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanTx();
  });
  $('txHapus').addEventListener('click', konfirmasiHapus);
  $('fBulan').addEventListener('change', function () {
    dompet.bulan = $('fBulan').value;
    muatDaftar();
  });
  $('btnDompetLagi').addEventListener('click', bukaDompet);
  $('inKat').addEventListener('input', renderChipKat);
  pasangFormatNominal($('inNominal'));
  pasangFormatNominal($('inHargaE'));
  $('scrim').addEventListener('click', tutupDialog);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('dialog').hidden) tutupDialog();
  });
  window.addEventListener('hashchange', renderRute);

  // M3c: Emas, Notifikasi, Pengaturan
  $('btnRefreshEmas').addEventListener('click', function () {
    perbaruiHargaEmas($('btnRefreshEmasTxt'), $('btnRefreshEmas'));
  });
  $('btnEmasLagi').addEventListener('click', bukaEmas);
  $('segTotal').addEventListener('click', function () { setModeHarga('total'); });
  $('segPer').addEventListener('click', function () { setModeHarga('per_gram'); });
  $('formEmas').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanEmas();
  });
  $('emasHapus').addEventListener('click', konfirmasiHapusEmas);
  $('btnOpenPerm').addEventListener('click', function () {
    bukaPengaturanNotif();
    muatNotif();
  });
  $('btnSetIzin').addEventListener('click', function () {
    bukaPengaturanNotif();
    renderSet();
  });
  $('btnSetRefresh').addEventListener('click', function () {
    perbaruiHargaEmas($('btnSetRefreshTxt'), $('btnSetRefresh'));
  });
  $('btnExport').addEventListener('click', eksporCsv);
  $('btnExportLagi').addEventListener('click', eksporCsv);
  $('btnBackupBuat').addEventListener('click', tombolBuatBackup);
  $('btnAturanTambah').addEventListener('click', function () { dialogAturan(null, null); });
  // M4: Simpanan
  $('btnSpLagi').addEventListener('click', bukaSimpanan);
  $('segTabungan').addEventListener('click', function () { setJenisSp('tabungan'); });
  $('segDeposito').addEventListener('click', function () { setJenisSp('deposito'); });
  $('formSimpanan').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanSp();
  });
  $('spHapus').addEventListener('click', konfirmasiHapusSp);
  pasangFormatNominal($('inSpPokok'));
  // M5: Anggaran per kategori
  $('btnAnggaranLagi').addEventListener('click', bukaAnggaran);
  $('formAnggaran').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanAng();
  });
  $('angHapus').addEventListener('click', konfirmasiHapusAng);
  // M6: Laporan bulanan
  $('lapPrev').addEventListener('click', function () { geserLaporan(-1); });
  $('lapNext').addEventListener('click', function () { geserLaporan(1); });
  $('btnLapExport').addEventListener('click', eksporLaporan);
  $('btnLaporanLagi').addEventListener('click', bukaLaporan);
  $('inAngKat').addEventListener('input', renderChipAngKat);
  pasangFormatNominal($('inAngBatas'));
  // Transaksi berulang
  $('btnBerulangLagi').addEventListener('click', bukaBerulang);
  $('formBerulang').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanBr();
  });
  $('brHapus').addEventListener('click', function () {
    var b = berulang.items.filter(function (x) { return x.id === brForm.id; })[0];
    if (b) konfirmasiHapusBr(b);
  });
  $('segMasukBr').addEventListener('click', function () { setArahBr('masuk'); });
  $('segKeluarBr').addEventListener('click', function () { setArahBr('keluar'); });
  $('inBrKat').addEventListener('input', renderChipBrKat);
  pasangFormatNominal($('inBrNominal'));
  // Utang/piutang
  $('btnUtLagi').addEventListener('click', muatUtang);
  $('segPiutang').addEventListener('click', function () { setArahUt('piutang'); });
  $('segUtang').addEventListener('click', function () { setArahUt('utang'); });
  $('formUtang').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanUt();
  });
  $('utHapus').addEventListener('click', konfirmasiHapusUt);
  pasangFormatNominal($('inUtNominal'));
  // Target tabungan
  $('btnTargetLagi').addEventListener('click', muatTarget);
  $('formTarget').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanTg();
  });
  $('tgHapus').addEventListener('click', konfirmasiHapusTg);
  $('segTgManual').addEventListener('click', function () { setSumberTg('manual'); });
  $('segTgSimpanan').addEventListener('click', function () { setSumberTg('simpanan'); });
  $('segTgAktif').addEventListener('click', function () { setAktifTg(true); });
  $('segTgNonaktif').addEventListener('click', function () { setAktifTg(false); });
  $('formSetor').addEventListener('submit', function (e) {
    e.preventDefault();
    simpanSetorTg();
  });
  pasangFormatNominal($('inTgNominal'));
  pasangFormatNominal($('inTgSetorNominal'));
  pantauDraft('formTx', draftTx);
  pantauDraft('formEmas', draftEmas);
  pantauDraft('formSimpanan', draftSp);
  window.onResume = renderRute;

  // Proses bisa dimatikan Android saat app di background → WebView reload tanpa
  // hash dan selalu kembali ke Beranda. Pulihkan layar terakhir supaya draft
  // form yang tersimpan langsung terlihat (replaceState: tanpa hashchange).
  if (!location.hash) {
    var ruteAkhir = bacaRuteTerakhir();
    if (ruteAkhir) {
      try {
        history.replaceState(null, '', ruteAkhir);
      } catch (e) {
        location.hash = ruteAkhir;
      }
    }
  }
  renderRute();
  cekBackupOtomatis();
})();
