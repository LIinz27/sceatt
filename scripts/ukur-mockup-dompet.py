#!/usr/bin/env python3
"""Screenshot + ukur mockup menu fitur Dompet (docs/mockup-dompet/).

Menjalankan Chromium headless (CDP via websockets), membuka tiap varian di
360x640 & 412x915, menyimpan PNG, lalu mengukur angka (target sentuh,
kontras WCAG, font/radius/warna unik, overflow, tinggi blok menu) ke
docs/mockup-dompet/ukur.json.

Pakai:  python3 scripts/ukur-mockup-dompet.py
"""
import base64
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parent.parent
DIR = ROOT / "docs" / "mockup-dompet"
SCRATCH = Path(os.path.expanduser("~/.hermes/profiles/rupa/cache/scratch"))
CHROME = os.environ.get("CHROME_BIN", "/home/liinz/.hermes/tools/chromium-1208/chrome-linux64/chrome")
PORT = 9347
PROFILE = SCRATCH / "chrome-dompet"

VIEWPORTS = [(360, 640), (412, 915)]

MEASURE_JS = r"""
(() => {
  const T = {
    bg:'#0E1211', surface:'#181F1D', text:'#E9EDE6', muted:'#9CA9A2', border:'#5F6E66',
    primary:'#D8AE4E', cloak:'#5FAE7F', danger:'#FF7C6B', shadow:'#050807'
  };
  const toHex = (s) => {
    const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return s;
    const p = m[1].split(',').map(x => parseFloat(x));
    if (p.length > 3 && p[3] === 0) return 'transparent';
    const h = (n) => Math.round(n).toString(16).padStart(2,'0').toUpperCase();
    return '#' + h(p[0]) + h(p[1]) + h(p[2]);
  };
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); });
    return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2];
  };
  const ratio = (a, b) => { const la = lum(a), lb = lum(b); const hi = Math.max(la,lb), lo = Math.min(la,lb); return (hi+0.05)/(lo+0.05); };
  const vis = (el) => {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return r.width > 0.5 && r.height > 0.5 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const effBg = (el) => {
    let n = el;
    while (n && n !== document.documentElement) {
      const c = toHex(getComputedStyle(n).backgroundColor);
      if (c !== 'transparent') return c;
      n = n.parentElement;
    }
    return T.bg;
  };
  const directText = (el) => Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim().length > 0);

  const all = Array.from(document.querySelectorAll('*'));
  const v = all.filter(vis);
  const uniq = (a) => Array.from(new Set(a)).sort();

  // teks: font + kontras
  const textEls = v.filter(directText);
  const fonts = uniq(textEls.map(e => { const c = getComputedStyle(e); return `${c.fontSize}/${c.fontWeight}/${c.fontFamily.split(',')[0].replace(/"/g,'')}`; }));
  const contrast = textEls.map(e => {
    const c = toHex(getComputedStyle(e).color);
    const b = effBg(e);
    return { sel: e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : ''), txt: e.textContent.trim().slice(0, 40), fg: c, bg: b, r: Math.round(ratio(c, b) * 100) / 100, fs: getComputedStyle(e).fontSize };
  }).filter(x => x.fg !== 'transparent');
  const minContrast = contrast.length ? Math.min(...contrast.map(x => x.r)) : null;
  const lowContrast = contrast.filter(x => x.r < 4.5);

  // warna terpakai (teks, latar, border) + bayangan
  const colorsUsed = {};
  for (const e of v) {
    const cs = getComputedStyle(e);
    [['color', cs.color], ['bg', cs.backgroundColor], ['border', cs.borderTopColor]].forEach(([k, val]) => {
      const h = toHex(val);
      if (h === 'transparent') return;
      colorsUsed[h] = colorsUsed[h] || [];
      if (colorsUsed[h].length < 3) colorsUsed[h].push(k + ':' + e.tagName.toLowerCase() + '.' + String(e.className || '').split(' ')[0]);
    });
  }
  const palette = Object.values(T);
  const offPalette = Object.keys(colorsUsed).filter(h => !palette.includes(h));

  const radii = uniq(v.map(e => getComputedStyle(e).borderTopLeftRadius).filter(r => r !== '0px'));
  const shadows = uniq(v.map(e => getComputedStyle(e).boxShadow).filter(s => s !== 'none'));

  // target sentuh interaktif
  const targets = v.filter(e => ['A', 'BUTTON', 'SELECT', 'INPUT', 'SUMMARY'].includes(e.tagName) || e.getAttribute('role') === 'button');
  const tInfo = targets.map(e => { const r = e.getBoundingClientRect(); return { tag: e.tagName.toLowerCase(), cls: String(e.className || ''), txt: (e.getAttribute('aria-label') || e.textContent).trim().replace(/\s+/g, ' ').slice(0, 36), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; });
  const smallTargets = tInfo.filter(t => t.w < 48 || t.h < 48);

  // luber horizontal + ellipsis
  const frame = document.querySelector('.frame').getBoundingClientRect();
  const outsideX = v.filter(e => { const r = e.getBoundingClientRect(); return r.right > frame.right + 0.5 || r.left < frame.left - 0.5; }).map(e => e.tagName.toLowerCase() + '.' + String(e.className || '').split(' ')[0]);
  const clipped = v.filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' && getComputedStyle(e).textOverflow === 'ellipsis')
    .map(e => ({ cls: String(e.className || ''), txt: e.textContent.trim().slice(0, 40), sw: e.scrollWidth, cw: e.clientWidth }));

  // blok menu: tinggi & posisi relatif konten scroll
  const scroller = document.querySelector('.scroll');
  const sr = scroller.getBoundingClientRect();
  const cotop = (el) => Math.round((el.getBoundingClientRect().top - sr.top + scroller.scrollTop) * 10) / 10;
  const cobot = (el) => Math.round((el.getBoundingClientRect().bottom - sr.top + scroller.scrollTop) * 10) / 10;
  const firstSecs = Array.from(document.querySelectorAll('.sec'));
  const ringkas = document.querySelector('article[aria-labelledby="hRingkas"]');
  let menu = null;
  if (ringkas) menu = { sel: 'article#hRingkas', top: cotop(ringkas), height: Math.round(ringkas.getBoundingClientRect().height * 10) / 10 };
  else {
    const a = cotop(firstSecs[0]), b = cobot(firstSecs[firstSecs.length - 1]);
    menu = { sel: '.sec (semua)', top: a, height: Math.round((b - a) * 10) / 10, sections: firstSecs.length };
  }
  // jumlah baris judul (deteksi wrap) + tabrakan judul vs tombol di kepala kartu C
  const lines = Array.from(document.querySelectorAll('.va-tile__t, .fb-row__t, .card__title')).map(e => {
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    return { cls: String(e.className || '').split(' ')[0], t: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 30), lines: Math.round(r.height / parseFloat(cs.lineHeight)), w: Math.round(r.width * 10) / 10 };
  });
  // biaya menu: posisi transaksi pertama tanpa blok menu (baseline)
  let txTopTanpaMenu = null;
  const firstTxEl = document.querySelector('.row');
  if (firstTxEl) {
    const hid = Array.from(document.querySelectorAll('.sec, article[aria-labelledby="hRingkas"]'));
    hid.forEach(e => { e.dataset.disp = e.style.display; e.style.display = 'none'; });
    txTopTanpaMenu = cotop(firstTxEl);
    hid.forEach(e => { e.style.display = e.dataset.disp || ''; });
  }
  const txs = Array.from(document.querySelectorAll('.row'));
  const firstTx = txs[0];
  const txTop = firstTx ? cotop(firstTx) : null;
  let headGap = null;
  if (ringkas) {
    const h = ringkas.querySelector('.card__title').getBoundingClientRect();
    const b = ringkas.querySelector('.vc-all').getBoundingClientRect();
    headGap = { titleRight: Math.round(h.right * 10) / 10, btnLeft: Math.round(b.left * 10) / 10, gap: Math.round((b.left - h.right) * 10) / 10, btnRight: Math.round(b.right * 10) / 10, cardInnerRight: Math.round((ringkas.getBoundingClientRect().right - 16) * 10) / 10 };
  }
  const menuItems = Array.from(document.querySelectorAll('.va-tile, .fb-card .fb-row:not(.fd-list .fb-row)')).filter(vis).length;
  const cardEl = document.querySelectorAll('.card')[0];
  const menuInFirstView = (menu.top + menu.height) <= scroller.clientHeight;
  const menuCost = txTop !== null ? Math.round((txTop - txTopTanpaMenu) * 10) / 10 : null;

  // ikon pelat
  const plates = v.filter(e => e.classList.contains('plate'));
  const plateInfo = plates.length ? (() => { const r = plates[0].getBoundingClientRect(); const svg = plates[0].querySelector('svg').getBoundingClientRect(); return { plate: [Math.round(r.width), Math.round(r.height)], icon: [Math.round(svg.width), Math.round(svg.height)], count: plates.length }; })() : null;

  // dialog C
  const dlg = document.getElementById('dlgFitur');
  const scrim = document.getElementById('scrim');
  const dlgState = dlg ? {
    dialogHidden: dlg.hidden, scrimHidden: scrim.hidden,
    dialogVisible: vis(dlg),
    rows: dlg.querySelectorAll('.fb-row').length,
    rect: vis(dlg) ? (() => { const r = dlg.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
    expanded: document.getElementById('btnSemuaFitur').getAttribute('aria-expanded')
  } : null;

  return {
    innerWidth: innerWidth, innerHeight: innerHeight,
    docScrollW: document.documentElement.scrollWidth, docScrollH: document.documentElement.scrollHeight,
    scroll: { clientH: scroller.clientHeight, scrollH: scroller.scrollHeight, scrollTop: scroller.scrollTop },
    fonts, radii, shadows: shadows.length, shadowsList: shadows,
    colorsUsed: Object.keys(colorsUsed).sort(), offPalette,
    colorsOffExample: Object.fromEntries(Object.entries(colorsUsed).filter(([h]) => !palette.includes(h))),
    contrast: { pairs: contrast.length, min: minContrast, below45: lowContrast.slice(0, 8), countBelow45: lowContrast.length },
    targets: { count: tInfo.length, minW: Math.min(...tInfo.map(t => t.w)), minH: Math.min(...tInfo.map(t => t.h)), below48: smallTargets, list: tInfo.filter(t => /va-tile|fb-row|vc-all|chip|iconbtn/.test(t.cls)) },
    outsideX, clipped, menu, menuItems, menuInFirstView, txTop, txTopTanpaMenu, menuCost, plateInfo, dlgState, lines, headGap
  };
})()
"""


def free(port):
    s = socket.socket()
    try:
        s.connect(("127.0.0.1", port))
        return False
    except OSError:
        return True
    finally:
        s.close()


def launch():
    if not free(PORT):
        raise SystemExit(f"port {PORT} sudah dipakai — tutup chrome lain dulu")
    PROFILE.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen(
        [CHROME, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
         f"--remote-debugging-port={PORT}", f"--user-data-dir={PROFILE}", "--no-first-run",
         "--disable-extensions", "--force-color-profile=srgb", "about:blank"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(60):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/version", timeout=1) as r:
                info = json.loads(r.read())
                return proc, info["webSocketDebuggerUrl"]
        except Exception:
            time.sleep(0.25)
    proc.terminate()
    raise SystemExit("chrome headless tidak siap")


class CDP:
    def __init__(self, ws_url):
        self.ws = connect(ws_url, max_size=64 * 1024 * 1024)
        self.i = 0
        self.events = []

    def send(self, method, **params):
        self.i += 1
        mid = self.i
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})
            if "method" in msg:
                self.events.append(msg)

    def eval(self, expr):
        r = self.send("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in r:
            raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", str(r["exceptionDetails"])))
        return r["result"].get("value")

    def wait_event(self, name, timeout=10):
        end = time.time() + timeout
        while time.time() < end:
            for k, ev in enumerate(self.events):
                if ev.get("method") == name:
                    return self.events.pop(k)
            try:
                self.ws.recv(timeout=0.5)
            except TimeoutError:
                pass
        return None


def main():
    proc, ws_url = launch()
    try:
        browser = CDP(ws_url)
        # satu target, kita navigasi berulang lewat Page.navigate
        tgt = browser.send("Target.createTarget", url="about:blank")
        tid = tgt["targetId"]
        att = browser.send("Target.attachToTarget", targetId=tid, flatten=True)
        sid = att["sessionId"]
        page = CDP.__new__(CDP)
        page.ws = browser.ws
        page.i = 10000
        page.events = browser.events
        sent = browser.send

        def psend(method, **params):
            page.i += 1
            mid = page.i
            page.ws.send(json.dumps({"id": mid, "sessionId": sid, "method": method, "params": params}))
            while True:
                msg = json.loads(page.ws.recv())
                if msg.get("id") == mid:
                    if "error" in msg:
                        raise RuntimeError(f"{method}: {msg['error']}")
                    return msg.get("result", {})
                if "method" in msg:
                    if msg.get("sessionId") == sid:
                        page.events.append(msg)

        def peval(expr):
            r = psend("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
            if "exceptionDetails" in r:
                raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", str(r["exceptionDetails"])))
            return r["result"].get("value")

        psend("Page.enable")
        psend("Runtime.enable")
        page.send = psend
        page.eval = peval

        def goto(url, w, h, mobile=True):
            psend("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=mobile,
                  screenWidth=w, screenHeight=h)
            psend("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5)
            psend("Page.navigate", url=url)
            for _ in range(80):
                time.sleep(0.1)
                try:
                    if peval("document.readyState") == "complete":
                        break
                except Exception:
                    pass
            # tunggu font siap (sistem, langsung)
            try:
                peval("document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true")
            except Exception:
                pass
            time.sleep(0.15)

        def shot(name):
            r = psend("Page.captureScreenshot", format="png", captureBeyondViewport=False, fromSurface=True)
            path = DIR / name
            path.write_bytes(base64.b64decode(r["data"]))
            return path

        def focus_test():
            """Tekan Tab berurutan; catat target menu & apakah :focus-visible + outline tampak."""
            out = []
            seen = set()
            for _ in range(40):
                psend("Input.dispatchKeyEvent", type="rawKeyDown", key="Tab", code="Tab", windowsVirtualKeyCode=9, nativeVirtualKeyCode=9)
                psend("Input.dispatchKeyEvent", type="keyUp", key="Tab", code="Tab", windowsVirtualKeyCode=9, nativeVirtualKeyCode=9)
                info = peval("""(() => {
                  const e = document.activeElement; if (!e) return null;
                  const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
                  return { tag: e.tagName.toLowerCase(), cls: String(e.className || ''), txt: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g,' ').slice(0,30),
                           fv: e.matches(':focus-visible'), ow: cs.outlineWidth, os: cs.outlineStyle, oc: cs.outlineColor, off: cs.outlineOffset,
                           w: Math.round(r.width), h: Math.round(r.height) };
                })()""")
                if not info:
                    break
                key = info["tag"] + "|" + info["cls"] + "|" + info["txt"]
                if key in seen:
                    break
                seen.add(key)
                out.append(info)
            return out

        def interact_c():
            """Uji buka/tutup dialog Semua fitur lewat klik nyata (el.click) + Esc + jebakan fokus."""
            before = peval("({d: document.getElementById('dlgFitur').hidden, s: document.getElementById('scrim').hidden, x: document.getElementById('btnSemuaFitur').getAttribute('aria-expanded')})")
            peval("document.getElementById('btnSemuaFitur').click()")
            time.sleep(0.12)
            opened = peval("({d: document.getElementById('dlgFitur').hidden, s: document.getElementById('scrim').hidden, x: document.getElementById('btnSemuaFitur').getAttribute('aria-expanded'), focus: document.activeElement.id})")
            # Tab 10x: fokus harus tetap di dalam dialog
            trap = []
            for _ in range(10):
                psend("Input.dispatchKeyEvent", type="rawKeyDown", key="Tab", code="Tab", windowsVirtualKeyCode=9, nativeVirtualKeyCode=9)
                psend("Input.dispatchKeyEvent", type="keyUp", key="Tab", code="Tab", windowsVirtualKeyCode=9, nativeVirtualKeyCode=9)
                trap.append(peval("(() => { const e = document.activeElement; return { inDlg: !!e.closest('#dlgFitur'), txt: (e.textContent || e.id || '').trim().replace(/\\s+/g,' ').slice(0,22), fv: e.matches(':focus-visible') }; })()"))
            psend("Input.dispatchKeyEvent", type="rawKeyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27, nativeVirtualKeyCode=27)
            psend("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27, nativeVirtualKeyCode=27)
            time.sleep(0.12)
            closed = peval("({d: document.getElementById('dlgFitur').hidden, s: document.getElementById('scrim').hidden, x: document.getElementById('btnSemuaFitur').getAttribute('aria-expanded'), focus: document.activeElement.id})")
            return {"before": before, "opened": opened, "trapAllInDialog": all(t["inDlg"] for t in trap), "trapFocusVisible": all(t["fv"] for t in trap), "trap": trap, "afterEsc": closed}

        report = {}
        for k in ("a", "b", "c"):
            for (w, h) in VIEWPORTS:
                url = (DIR / f"varian-{k}.html").as_uri()
                goto(url, w, h)
                peval("document.querySelector('.scroll').scrollTop = 0")
                # screenshot layar dulu (sebelum uji fokus)
                shot(f"varian-{k}-{w}.png")
                m = peval(MEASURE_JS)
                report[f"varian-{k}-{w}"] = m

                if k == "c":
                    # state dialog terbuka: ?buka=1
                    goto(url + "?buka=1", w, h)
                    shot(f"varian-c-buka-{w}.png")
                    report[f"varian-c-buka-{w}"] = peval(MEASURE_JS)
                    goto(url, w, h)
                    report[f"varian-c-interaksi-{w}"] = interact_c()

                # gulir supaya blok menu terlihat penuh (hanya 360)
                if w == 360:
                    peval("""(() => {
                      const sc = document.querySelector('.scroll');
                      const first = document.querySelector('.sec') || document.querySelector('article[aria-labelledby="hRingkas"]');
                      const sr = sc.getBoundingClientRect(), mr = first.getBoundingClientRect();
                      sc.scrollTop += (mr.top - sr.top) - 8;
                    })()""")
                    time.sleep(0.1)
                    shot(f"varian-{k}-360-menu.png")
                    report[f"varian-{k}-360-menu"] = {"scrollTopMenu": peval("document.querySelector('.scroll').scrollTop")}

                # uji fokus keyboard (setelah semua screenshot)
                if w == 360:
                    peval("document.querySelector('.scroll').scrollTop = 0")
                    report[f"varian-{k}-360"].update({"tabOrder": focus_test()})

        (DIR / "ukur.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

        # ringkasan
        for key, m in report.items():
            if "contrast" not in m:
                continue
            print(f"{key}: fonts={len(m['fonts'])} radii={m['radii']} shadows={m['shadows']} "
                  f"offPal={m['offPalette']} targets={m['targets']['count']} minWH={m['targets']['minW']}x{m['targets']['minH']} <48={len(m['targets']['below48'])} "
                  f"kontrasMin={m['contrast']['min']} <4.5={m['contrast']['countBelow45']} menuH={m['menu']['height']} txTop={m['txTop']} "
                  f"clip={len(m['clipped'])} outX={len(m['outsideX'])} items={m['menuItems']}")
            if m.get("dlgState"):
                print("   dialog:", m["dlgState"])
            if "tabOrder" in m:
                fv = [t for t in m["tabOrder"] if t["tag"] in ("a", "button", "select")]
                print("   tab:", len(m["tabOrder"]), "target; fv false:", [t["txt"] for t in m["tabOrder"] if not t["fv"]], "menu fv:", [(t["txt"], t["ow"], t["os"]) for t in m["tabOrder"] if "va-tile" in t["cls"] or "fb-row" in t["cls"] or "vc-all" in t["cls"]][:8])
        for key in [k for k in report if k.startswith("varian-c-interaksi")]:
            print(key, report[key])
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    main()
