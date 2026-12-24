#!/usr/bin/env python3
"""End-to-end check of the VODless web app in headless Chromium (Playwright).

Run:
  python3 tests/run_app_check.py            # needs Playwright chromium + system libs
                                          # (in this sandbox: LD_LIBRARY_PATH=/workspace/pwlibs/root/usr/lib/x86_64-linux-gnu)

Checks: every tab renders, filters & hotspot selection work, self-scout works,
brief copy/download work, the real GRID export loads (optional, if
_derived/grid_2748746.json exists), zero console errors, and screenshots are
saved to shots/.
"""
import functools
import http.server
import json
import pathlib
import socketserver
import sys
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
GRID_EXPORT = ROOT.parent / "_grid_local" / "_derived" / "grid_2748746.json"  # local-only real GRID export (not in repo)

RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append({"name": name, "ok": bool(cond), "detail": str(detail)[:300]})
    print(("PASS " if cond else "FAIL ") + name + (f" — {detail}" if detail else ""))
    return bool(cond)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    class Server(socketserver.TCPServer):
        allow_reuse_address = True
    srv = Server(("127.0.0.1", 0), handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, srv.server_address[1]


def main():
    srv, port = serve()
    errors, console_errs = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" else None)

        page.goto(f"http://127.0.0.1:{port}/app/index.html")
        page.wait_for_function("document.querySelector('#navCount-overview') && document.querySelector('#navCount-overview').textContent !== '–'", timeout=20000)
        time.sleep(0.4)

        # ---- overview ----
        check("title", "VODless" in page.title(), page.title())
        check("demo badge", "DEMO" in page.inner_text("#sourceBadge"), page.inner_text("#sourceBadge"))
        reads0 = page.evaluate("window.__vodless.state.reads.length")
        check("reads generated (default Northwind)", reads0 >= 5, f"{reads0} reads")
        check("kpi cards = 6", page.locator(".kpis .kpi").count() == 6, page.locator(".kpis .kpi").count())
        cov = page.evaluate("window.__vodless.state.model.coverage")
        check("coverage 18 games / 397 rounds", cov["games"] == 18 and cov["rounds"] == 397, cov)
        page.screenshot(path=str(SHOTS / "01_read_board_1440.png"))
        page.screenshot(path=str(SHOTS / "01_read_board_1440_full.png"), full_page=True)

        # ---- utility ----
        page.click(".nav-item[data-tab='utility']")
        page.wait_for_selector(".map-svg")
        rows = page.locator(".tbl tr[data-hotspot-row]").count()
        check("utility hotspot rows", rows > 0, f"{rows} rows")
        svg_hotspots = page.locator(".map-svg [data-hotspot]").count()
        check("utility map markers", svg_hotspots > 0, f"{svg_hotspots} markers")
        page.screenshot(path=str(SHOTS / "02_utility_map_1440.png"))

        # filter to trapwire
        page.select_option("select[data-bind='utility.ability']", "trapwire")
        page.wait_for_timeout(150)
        hotspots = page.evaluate("(() => { const s = window.__vodless.state; return document.querySelectorAll('.tbl tr[data-hotspot-row]').length; })()")
        check("trapwire filter rows", hotspots > 0, f"{hotspots} rows")
        # click first hotspot row
        page.locator(".tbl tr[data-hotspot-row]").first.click()
        page.wait_for_timeout(150)
        check("hotspot detail appears", page.locator("#hotspot-detail").count() == 1, page.locator("#hotspot-detail").count())
        det = page.inner_text("#hotspot-detail") if page.locator("#hotspot-detail").count() else ""
        check("hotspot detail has counter", "counter" in det.lower(), det[:120].replace("\n", " "))
        page.screenshot(path=str(SHOTS / "03_utility_selected_1440.png"))
        # map filter
        page.select_option("#mapSelect", "ascent")
        page.wait_for_timeout(200)
        check("map filter -> Ascent", "Ascent" in page.inner_text(".view-head"), page.inner_text(".view-head")[:80].replace("\n", " "))
        # dots mode
        page.click("[data-mode='dots']")
        page.wait_for_timeout(100)
        check("dots mode active", "active" in (page.get_attribute("[data-mode='dots']", "class") or ""))
        page.select_option("#mapSelect", "all")
        page.select_option("select[data-bind='utility.ability']", "placeable")
        page.wait_for_timeout(150)

        # ---- operator ----
        page.click(".nav-item[data-tab='operator']")
        page.wait_for_selector(".donut")
        op_cnt = page.evaluate("window.__vodless.state.reads.length")
        check("operator view renders donut", page.locator(".donut").count() >= 1)
        check("operator KPI cards = 6", page.locator(".kpis .kpi").count() == 6, page.locator(".kpis .kpi").count())
        page.screenshot(path=str(SHOTS / "04_operator_profiler_1440.png"))
        page.screenshot(path=str(SHOTS / "04_operator_profiler_1440_full.png"), full_page=True)
        # holder filter
        opts = page.eval_on_selector_all("select[data-bind='operator.holder'] option", "els => els.map(e => e.value)")
        if len(opts) > 1:
            page.select_option("select[data-bind='operator.holder']", opts[1])
            page.wait_for_timeout(150)
            check("holder filter works", page.locator(".donut").count() >= 1, opts[1])
            page.select_option("select[data-bind='operator.holder']", "all")

        # ---- flow ----
        page.click(".nav-item[data-tab='flow']")
        page.wait_for_timeout(200)
        ftxt = page.inner_text("#view")
        check("flow renders sections", all(k in ftxt for k in ["Buy-tier conversion", "Pistol → bonus snowball", "First-blood dependency", "Site conversion"]))
        check("flow KPI cards = 6", page.locator(".kpis").first.locator(".kpi").count() == 6)
        page.screenshot(path=str(SHOTS / "05_economy_flow_1440.png"))
        page.screenshot(path=str(SHOTS / "05_economy_flow_1440_full.png"), full_page=True)

        # ---- brief ----
        page.click(".nav-item[data-tab='brief']")
        page.wait_for_selector("#briefDoc")
        check("brief title", "Scouting Brief" in page.inner_text("#briefDoc h1"), page.inner_text("#briefDoc h1"))
        check("brief read cards", page.locator("#briefDoc .read").count() >= 5, page.locator("#briefDoc .read").count())
        page.fill("textarea[data-notes]", "Test note: ban A Main default with a flash.")
        page.wait_for_timeout(100)
        page.click("[data-act='copy-brief']")
        page.wait_for_timeout(300)
        clip = page.evaluate("navigator.clipboard.readText()")
        check("copy markdown contains note", "Test note" in clip and "# Pre-Match Scouting Brief" in clip, f"{len(clip)} chars")
        with page.expect_download() as dl:
            page.click("[data-act='download-brief']")
        download = dl.value
        dl_path = SHOTS / "_brief_download.md"
        download.save_as(str(dl_path))
        md = dl_path.read_text(encoding="utf-8")
        check("download markdown", download.suggested_filename.endswith(".md") and "## Top reads" in md and "Test note" in md, download.suggested_filename)
        dl_path.unlink(missing_ok=True)
        page.screenshot(path=str(SHOTS / "06_scouting_brief_1440.png"))
        page.screenshot(path=str(SHOTS / "06_scouting_brief_1440_full.png"), full_page=True)

        # ---- self-scout ----
        team_opts = page.eval_on_selector_all("#teamSelect option", "els => els.map(e => ({v: e.value, t: e.textContent}))")
        c9 = next((o for o in team_opts if "self-scout" in o["t"]), None)
        check("self team option exists", c9 is not None, c9)
        if c9:
            page.select_option("#teamSelect", c9["v"])
            page.wait_for_timeout(300)
            page.click(".nav-item[data-tab='overview']")
            page.wait_for_timeout(250)
            check("self-scout overview", "self-scout" in page.inner_text(".view-head"), page.inner_text(".view-head h1"))
            check("self-scout reads", page.evaluate("window.__vodless.state.reads.length") > 0, page.evaluate("window.__vodless.state.reads.length"))
            page.screenshot(path=str(SHOTS / "07_self_scout_1440.png"))
            page.select_option("#teamSelect", "t_nw")
            page.wait_for_timeout(200)

        # ---- 1280 viewport ----
        page.set_viewport_size({"width": 1280, "height": 800})
        page.click(".nav-item[data-tab='overview']")
        page.wait_for_timeout(200)
        page.screenshot(path=str(SHOTS / "08_read_board_1280.png"))
        page.set_viewport_size({"width": 1440, "height": 900})

        # ---- real GRID export (optional) ----
        if GRID_EXPORT.exists():
            page.click(".nav-item[data-tab='overview']")
            page.set_input_files("#fileInput", str(GRID_EXPORT))
            page.wait_for_function("document.querySelector('#sourceBadge').textContent.includes('GRID EXPORT')", timeout=15000)
            page.wait_for_timeout(400)
            check("GRID export loaded badge", "GRID EXPORT" in page.inner_text("#sourceBadge"), page.inner_text("#sourceBadge"))
            cov2 = page.evaluate("window.__vodless.state.model.coverage")
            check("GRID export coverage", cov2["games"] == 2 and cov2["rounds"] == 49, cov2)
            check("GRID export rounds parsed", page.evaluate("window.__vodless.state.model.rounds.filter(r => r.winnerTeamId && r.teams.every(t => t.tier)).length") == 49)
            check("GRID export teams", page.evaluate("window.__vodless.state.model.teamList.map(t=>t.name).join(',')") == "NRG,Cloud9", page.evaluate("window.__vodless.state.model.teamList.map(t=>t.name).join(',')"))
            page.screenshot(path=str(SHOTS / "09_grid_export_overview.png"))
            page.click(".nav-item[data-tab='utility']")
            page.wait_for_selector(".map-svg")
            page.wait_for_timeout(200)
            check("GRID export utility renders fallback map", "NOT CALIBRATED" in page.inner_text(".map-wrap"))
            page.screenshot(path=str(SHOTS / "10_grid_export_utility.png"))
            page.click(".nav-item[data-tab='operator']")
            page.wait_for_timeout(200)
            check("GRID export operator view", page.locator(".donut").count() >= 1)
            op_txt = page.inner_text("#view")
            check("GRID export operator has rounds", "Operator rounds" in op_txt)
            page.screenshot(path=str(SHOTS / "11_grid_export_operator.png"))
            page.click(".nav-item[data-tab='flow']")
            page.wait_for_timeout(200)
            page.screenshot(path=str(SHOTS / "12_grid_export_flow.png"))
        else:
            print("SKIP GRID export check (no _derived/grid_2748746.json)")

        browser.close()
    srv.shutdown()

    # console errors (ignore favicon)
    real_console = [e for e in console_errs if "favicon" not in e]
    check("no page errors", len(errors) == 0, errors[:3])
    check("no console errors", len(real_console) == 0, real_console[:3])

    failed = [r for r in RESULTS if not r["ok"]]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    (ROOT / "tests" / "last_run.json").write_text(json.dumps({"results": RESULTS, "console_errors": real_console, "page_errors": errors}, indent=2), encoding="utf-8")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
