# VODless — VALORANT pre-match scouting & read board

> **Scout smarter in 10 seconds, not 10 VOD hours.**
> VODless turns GRID-format VALORANT match events into coach-ready tactical reads — where opponents place utility, how they hold the Operator, which economy calls leak — each with sample size, confidence and a concrete counter.

**Category 1 (VAL/GC): VALORANT Tactical Scouting, Utility Placement, & Operator Profiler** — Cloud9 × JetBrains: Sky's The Limit 2026.

**Demo video (2:37):** https://youtu.be/K3K1szSNb2o

![VODless Read Board](shots/01_read_board_1440.png)

---

## What it does (30 seconds)

1. **Utility Placement Engine** — heatmap of *placeable* utility (Cypher Trapwire, Chamber Trademark, Killjoy Alarmbot/Nanoswarm/Turret, Vyse Arc Rose/Razorvine) per map, side, agent and player. Landing zones are projected from the GRID ability supplement (cast position + aim × nominal range) and clearly marked as an inference. → [screenshot](shots/02_utility_map_1440.png)
2. **Operator & Sniper Profiler** — Operator buy rate by side, who holds it, setup map, **forward vs anchor posture**, first-engagement window (0–20s / 20–40s / 40s+) and duel output. → [screenshot](shots/04_operator_profiler_1440.png)
3. **Economy, Momentum & Site Conversion** — buy-tier conversion, full-buy rounds dropped to eco/half buys ("economy watchlist"), pistol → bonus snowball, post-plant site conversion, first-blood dependency and clutch resilience. → [screenshot](shots/05_economy_flow_1440.png)
4. **Scouting Brief** — one page of ranked reads with evidence + **counter-strats**, a prep checklist and coach notes; copy as Markdown, download `.md`, or print to PDF. Self-scout mode runs the same engine on Cloud9's own demo rounds. → [screenshot](shots/06_scouting_brief_1440.png)

Every read carries a **confidence tag (STRONG / EMERGING / THIN)** and its sample (`n=18 casts · 17 rounds · 135 rounds in scope`). Not a chatbot: coaches read it visually.

## Try it in 20 seconds

Zero dependencies, zero build step, zero billing.

```bash
# from the repository root
python3 -m http.server 8080
# open http://localhost:8080/app/
```

The app boots on a **DEMO / SYNTHETIC** bundle (`app/data/demo-feed.json`, seed 20261224, 6 series · 18 games · 397 rounds) that uses the same event shapes as GRID. It is labelled synthetic in the header, on every view and in the brief — it is *not* real match data.

### Run it on real GRID data (optional, licensed feed stays local)

The official starter repo is **never copied into this repository** (its license forbids redistribution). Clone it next to this project:

```bash
git clone https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git ../stl-hackathon-2026-grid-starter

# export one series (reads the .jsonl.zst feed + ability supplement)
python3 scripts/export_grid_feed.py \
  --data-dir ../stl-hackathon-2026-grid-starter \
  --series 2748746 \
  --out ../grid-2748746.json
```

Then click **"Load GRID export (.json)"** in the sidebar. The same adapter analyzes it. Real series `2748746` (NRG vs Cloud9, Fracture + Lotus) was verified this way: 2 games, 49 rounds, 1,607 ability casts joined to the supplement, 4 Operator rounds detected from freeze-end inventory. Screenshots: [overview](shots/09_grid_export_overview.png) · [utility](shots/10_grid_export_utility.png) · [operator](shots/11_grid_export_operator.png).

> Maps without a calibrated callout schematic (here Fracture/Lotus) still plot every cast on a normalized coordinate board split into sectors A1–E5; the UI states that the schematic is not calibrated rather than guessing callouts.

## How it works

```
 GRID feed (.jsonl.zst)  +  ability supplement (.jsonl.zst)
            │
            ▼  scripts/export_grid_feed.py           (Python: stream, reduce, keep license-safe subset)
 VODless bundle  "grid-compatible/1.0"  (same schema as the DEMO bundle)
            │
            ▼  app/js/grid-adapter.js                (events → rounds, kills, casts, buys, op holds)
 Internal match model (rounds · kills · casts · economy tiers · Operator holders · clutches)
            │
            ├─ app/js/analytics.js   utility / operator / flow aggregations (pure functions)
            ├─ app/js/insights.js    rule engine → reads with evidence, confidence, counter-strats
            ├─ app/js/brief.js       Scouting Brief (Markdown + structured sections)
            └─ app/js/charts.js      SVG heatmap, donut, bars (no external libraries)
```

* **Economy tiers** come from GRID's post-buy team `loadoutValue` (per player): full ≥ 3300, half ≥ 1800, else eco; rounds 1 & 13 are pistol.
* **Operator possession** comes from each player's freeze-end `inventory.items` (`operator` / `odin`) in the round snapshot — the same source GRID uses.
* **Landing inference**: `landing = cast_position + normalize(view_xy) × range(ability)` using the supplement's interpolated aim vector. Range table lives in `grid-adapter.js` (`ABILITY_META`). GRID does not record landing points; VODless flags every projected point as inferred.
* **Reads**: utility clusters need ≥ 6 casts and ≥ 40% share to surface (≥ 10 & 55% for STRONG); flow/operator reads carry their own round samples. Thresholds are in `insights.js`.
* **Counters**: a curated VALORANT knowledge base keyed by ability / posture / economy pattern, filled with the observed callout and figures.

Full design, GRID field mapping, judging-criteria alignment and video storyboard: **[DESIGN.md](DESIGN.md)** · Method write-up: **[docs/METHODOLOGY.md](docs/METHODOLOGY.md)**.

## Repository layout

| Path | What |
|---|---|
| `app/index.html`, `app/styles.css`, `app/js/*.js` | Working MVP (static site, ES modules, no dependencies) |
| `app/data/demo-feed.json` | DEMO/SYNTHETIC feed bundle in GRID-compatible schema (seed 20261224) |
| `app/data/map-geometry.json` | Original schematic floorplans for Ascent / Split / Sunset (approximate, not Riot artwork) |
| `scripts/generate_demo_data.py` | Deterministic generator for the demo bundle |
| `scripts/export_grid_feed.py` | Real GRID feed + supplement → VODless bundle exporter |
| `tests/run_app_check.py` | Headless Chromium end-to-end check (33 assertions, screenshots) |
| `shots/` | Screenshots at 1440 & 1280 + real GRID export views |
| `DESIGN.md`, `docs/METHODOLOGY.md` | Design rationale, schema mapping, methodology |

## Tests

```bash
python3 tests/run_app_check.py     # needs Playwright Chromium
```

Last run: **33/33 checks passed**, 0 console errors, 0 page errors — every tab, filters, hotspot selection, self-scout, brief copy/download and the real GRID export load. See `tests/last_run.json`.

## Honest limits

* Demo numbers are synthetic (by design) — they illustrate the engine, not real team tendencies.
* Landing zones are projected, not recorded (GRID limitation); the projection uses a fixed nominal range per ability.
* Callout schematics exist only for the three demo maps. Real GRID maps need a one-time calibration (the pipeline to do it is described in DESIGN.md); until then the app uses sectors and says so.
* Operator detection reads `inventory.items` at freeze-end; weapons dropped mid-round are not tracked.

## License

MIT (see [LICENSE](LICENSE)). VALORANT and League of Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games. GRID data is © GRID eSports GmbH / Riot Games and is used only through the hackathon starter repository; no data files are redistributed here.
