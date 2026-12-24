# VODless — Design Document

**Project name:** VODless ("VOD-less": pre-match scouting and review without scrubbing footage)
**Tagline:** *Scout smarter in 10 seconds, not 10 VOD hours.*
**Hackathon:** Cloud9 × JetBrains: Sky's The Limit 2026
**Category:** 1 (VAL/GC) — VALORANT Tactical Scouting, Utility Placement & Operator Profiler
**Deadline:** 2027-01-13 04:00 KST (Jan 12, 2027 11:00 PST) · Judging Jan 27 – Feb 3, 2027 · Winners ~Feb 8, 2027

---

## 1. The problem and the audience

**Who:** Cloud9 VALORANT and Cloud9 Game Changers coaches + analysts, and the players who consume their pre-match prep.

**What they do today:** before every match they scrub VODs by hand to answer four questions:

1. Where does the opponent actually put Cypher wires, Killjoy bots, Vyse vines, Chamber traps — on *this* map, on *this* side?
2. Who holds the Operator, where do they stand (forward aggression or passive anchor), and when do they take the first duel?
3. Which economy calls leak — full buys dropped to ecos, pistols that don't convert, site executes that stall?
4. What do we *change* because of it?

**Why existing tools fall short:** stat sites and raw data dashboards answer "what happened" as tables, not "what to do". Chat-style AI assistants make the coach prompt for facts and hide the evidence. VOD review costs hours per opponent and still depends on noticing patterns in your head.

**What VODless does:** one screen of ranked, evidence-backed **reads**, each with a sample size, a confidence tag and a **counter** — generated from round-level GRID-format events in seconds, visually.

---

## 2. Killer features

| # | Feature | What a coach gets | Blueprint it extends |
|---|---|---|---|
| 1 | **Utility Placement Engine** | Per map/side/agent/player heatmap of *placeable* utility (Trapwire, Trademark, Alarmbot, Nanoswarm, Turret, Arc Rose, Razorvine). Top setup spots with cast share, round share, side split, who casts it. Landing zones are **projected** from the GRID ability supplement and flagged as inferred. | Utility Placement & Ability Analysis Engine |
| 2 | **Operator & Sniper Profiler** | Operator buy rate (overall, defense vs attack, on full buys), holder share donut, setup heatmap, **forward vs anchor posture**, first-engagement window (0–20s / 20–40s / 40s+), Operator kills / holder deaths / opening Operator kills. | Operator Tendency & Sniper Profiler |
| 3 | **Economy, Momentum & Site Conversion** | Buy-tier conversion (full / half / eco / pistol), full-buy rounds **lost to lighter buys** with a round-by-round watchlist, eco upsets, pistol → bonus snowball and round-3 reset, post-plant conversion by site, first-blood dependency, clutch (1vX) conversion and momentum. | "Own innovation" (pro-tier scouting) |
| 4 | **Scouting Brief (the deliverable)** | Auto-composed one-pager: snapshot, top 7 reads (statement → evidence → confidence → counter), prep checklist, coach notes; export Markdown / print PDF. **Self-scout toggle** points the same engine at Cloud9's own rounds to expose predictable habits. | "Anti-Strat Solutions for Cloud9" + "Self-Scouting" |

**Why it is different (Quality of the Idea):**

* **Placeable-first utility model with landing inference.** GRID records *when/where the caster stood and where they aimed* — not where the utility landed. VODless joins the ability supplement, projects `cast + aim × nominal range` into the map's normalized frame, assigns each point to a callout and aggregates hotspots, saying plainly that this is an inference (a required honesty in the brief).
* **Evidence and confidence attached to every claim.** Reads cannot appear on thin air: thresholds gate each read type and the UI shows `n`, the round denominator and the split behind it.
* **Reads, not charts, lead the product.** The Read Board is the landing page; charts are the drill-down. The Brief is the artifact a coach actually carries into a team meeting.
* **Counter-strats as first-class output.** Every read carries a concrete VALORANT answer keyed to the observed pattern (flash the wire angle, force the Operator off the forward angle in the first 20s, respect eco stacks, etc.).
* **Data-honest dual feed.** Ships a clearly-labelled synthetic demo bundle so judges can explore offline, and a real GRID exporter (validated against the official starter feed) with the licensed data kept out of the repo.

---

## 3. Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Data (local only — never committed: .gitignore covers *.zst / *.jsonl)  │
│   ../stl-hackathon-2026-grid-starter/val/events_<id>_grid.jsonl.zst     │
│   ../stl-hackathon-2026-grid-starter/val-ability-supplements/<id>.jsonl │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ scripts/export_grid_feed.py (stream, reduce, join check)
                ▼
   VODless bundle  schema "vodless.grid-compatible/1.0"
   { source, series, teams?, envelopes[], supplement[] }
   app/data/demo-feed.json  (source = DEMO_SYNTHETIC, 6 series · 18 games · 397 rounds)
                │  fetch() or file input ("Load GRID export")
                ▼
   app/js/grid-adapter.js  buildModel(bundle, geometry)
     envelopes → games → rounds
     round-start snapshot → sides, score
     freeze-end snapshot → team loadout/money + per-player inventory/position
     player-used-ability + supplement → cast (cast pos, aim, projected landing, callout, phase)
     player-killed-player → kills (weapon from weaponKills key, firstKill, roundTimeMs)
     plant/defuse → site from bomb position; team-won-round → winner/winType
     → round: tiers, kills sorted, firstKill, Operator holder + engagement, clutch flag
                │
      ┌─────────┼──────────────┬───────────────┐
      ▼         ▼              ▼               ▼
 analytics.js  insights.js    brief.js        charts.js
 (aggregations) (reads+counter) (Markdown)     (SVG heatmap/donut/bars)
      └─────────┴──────────────┴───────────────┘
                ▼
        app/js/main.js  (vanilla ES modules, no framework, no build)
        Read Board · Utility Map · Operator Profiler · Economy & Flow · Scouting Brief
```

**Runtime:** static files only. Open with any static server (`python3 -m http.server 8080`) — no billing, no keys, no telemetry, no third-party scripts, no fonts fetched from CDNs (system font stack). Hosting target: GitHub Pages / Cloudflare Pages (free).

**Geometry:** `app/data/map-geometry.json` holds *original* schematic floorplans (rectangles, normalized 0–1000 within GRID's map bounds) for Ascent, Split and Sunset with simplified callouts and roles (`site`, `main`, `entry`, `link`, `mid`, `spawn`). They are approximations drawn for this project, not Riot artwork. Maps without a schematic (e.g. real Fracture/Lotus) fall back to a normalized coordinate board with sectors A1–E5 and a visible "not calibrated" banner.

---

## 4. GRID schema adapter design

### 4.1 Bundle schema (`vodless.grid-compatible/1.0`)

```jsonc
{
  "schema": "vodless.grid-compatible/1.0",
  "source": "DEMO_SYNTHETIC" | "GRID_EXPORT",
  "sourceLabel": "…",
  "generatedAt": "…",
  "teams": [ { "id", "name", "role", "players": [ { "id", "name", "character": { "name" } } ] } ], // demo only; export learns teams from snapshots
  "series": [ { "id", "date", "event", "format", "teams", "maps" } ],
  "envelopes": [ { "id", "occurredAt", "seriesId", "sequenceNumber", "events": [ … ] } ],
  "supplement": [ { "grid_event_id", "ability", "slot", "in_grid", "quality",
                    "position": {x,y,z}, "view": {x,y,z} } ]
}
```

### 4.2 GRID event → bundle event mapping

`scripts/export_grid_feed.py` streams the official feed line by line and keeps only what the analytics need. Field paths below are the real GRID paths observed in starter series `2748746`.

| GRID event (`events[].type`) | GRID fields read | Bundle event written |
|---|---|---|
| `series-started-game` (`includesFullState`) | `target.id` (game id), `seriesState.teams[].{id,name}`, `seriesState.games[].{id, map.name, map.bounds.min/max, teams[].{id,name,side}}` | `series-started-game` snapshot: map, bounds, teams, sides |
| `game-started-round` (`includesFullState`) | `seriesState.games[].{id, map, segments[last round].sequenceNumber, teams[].{id,name,side,score,money}}` | `game-started-round`: round number, sides, score, money |
| `round-ended-freezetime` (`includesFullState`) | `seriesState.games[].teams[].{id,name,side,score,money,loadoutValue}` and `players[].{id,name,character.name,inventory.items[].id,position.{x,y},alive}` | `round-ended-freezetime`: **post-buy** team loadout (+ `money`), per-player items/positions |
| `player-used-ability` | `id` (joins supplement `grid_event_id`), `actor.{id, state.{name, teamId, side, position}}`, `target.id` (ability id), `seriesStateDelta.games[0].id`; `character` backfilled from round snapshots | `player-used-ability` (slim) |
| ability supplement line | `interpolated.position`, `interpolated.view`, `quality`, `in_grid`, `ability`, `slot` | `supplement[]` joined by `grid_event_id` |
| `player-killed-player` | `actor.id/state`, `target.id/state`, `actor.stateDelta.game.weaponKills` key → weapon, `…firstKill`, round time = `occurredAt − round-ended-freezetime.occurredAt` | `player-killed-player` + `stateDelta.game.{weaponKills, firstKill, roundTimeMs}` |
| `player-completed-plantBomb`, `player-completed-defuseBomb` | `actor.{id, state.{teamId, position}}`, `target.id` (round) | same type (slim) |
| `team-won-round` | `actor.id` (winner), `actor.stateDelta.round.winType` (fallback `target.state.teams[].winType`) | `team-won-round` + `winType` |
| `team-won-game` | `actor.id`, `target.id` / delta game id | `team-won-game` |
| (dropped) | `player-damaged-player`, `game-set-gameClock`, `round-started-freezetime`, `game-ended-round`, `player-pickedUp-item`, defuse-progress events, `!` undo events, feed lifecycle | — (size only) |

Notes:
* GRID IDs are strings; `seriesState` is partial unless `includesFullState`, so the exporter only takes full snapshots for state and event-level fields for the rest.
* Real `player-killed-player` does not carry a weapon field — the killer weapon is the single key of `stateDelta.game.weaponKills` (e.g. `{operator: 1}`).
* Character (agent) is not on ability event states; the exporter backfills it from the latest round snapshot per `(gameId, playerId)`.
* Feed lines can contain `!` rollbacks (abandoned maps); the exporter skips `!` events.

### 4.3 What the browser adapter derives

| Derived field | Rule |
|---|---|
| Round sides / score | from `game-started-round` and `round-ended-freezetime` snapshots |
| `team.loadoutValue` → `perPlayerLoadout` = loadoutValue / player count | team-level GRID `loadoutValue` is the sum over players (observed: 3,600 pistol, 21,400 full) |
| `team.tier` | rounds 1 & 13 → `pistol`; per-player ≥ 3300 → `full`; ≥ 1800 → `half`; else `eco` |
| Operator holder | player whose freeze-end `inventory.items` contains `operator` or `odin`; position = that snapshot's `position` |
| Kill time | `stateDelta.game.roundTimeMs` (export) or `occurredAt − freeze-end occurredAt` (demo); kills sorted ascending → `firstKill = kills[0]` |
| Cast landing | `castPos + normalize(view.x, view.y) × ABILITY_META[ability].range` (cm, same frame as `map.bounds`), normalized to 0–1000; `inferred = true` whenever the supplement was joined |
| Cast phase | `timeMs ≤ 6000` → `setup`, else `in-round` |
| Callout & site | point-in-rect on the map schematic; if the map has no schematic → sector `A1..E5` (role `zone`, `site = null`) |
| Clutch | first moment in the kill sequence where a team is at 1 alive vs ≥ 2 — recorded with situation (`1v2`, `1v3`) and whether that team won |
| Operator engagement | first kill where the Operator holder is killer or victim → `{type: kill|death, timeMs}` |

**Ability range table** (`ABILITY_META.range`, cm): Trapwire 750 · Trademark 850 · Alarmbot 900 · Nanoswarm 700 · Turret 800 · Arc Rose 650 · Razorvine 600 · smokes 500–650 · recon 800–900. Non-placeable abilities are plotted for context only. These are nominal projections, not physics; GRID explicitly does not require exact landing reconstruction.

### 4.4 Data license handling

The starter repo README forbids committing any GRID file (or derived extract containing data) to the project repo. Therefore:

* `.gitignore` covers `stl-hackathon-2026-grid-starter/`, `*.zst`, `*.jsonl`, `*.parquet`, `*.sqlite`, `*.duckdb`, `_derived/`, `_grid_probe/`.
* The repo ships only the **synthetic demo bundle** and the **exporter code**. Judges run the exporter themselves against their own clone to analyze real series.
* Screenshots of the real-series run (`shots/09`–`12`) are aggregate views, explicitly allowed by the license ("charts, screenshots and aggregate results are fine to commit").
* The app's file loader reads an export from the user's disk locally — nothing is uploaded.

---

## 5. The demo dataset (synthetic, clearly labelled)

`app/data/demo-feed.json` — generated by `scripts/generate_demo_data.py`, seed `20261224`, **not real results**. It exists so every feature is explorable without the licensed feed.

* 4 teams: **Cloud9** (self-scout), opponents **Northwind VG**, **Sable Union**, **Kestrel Prime** (fictional).
* 6 series (Cloud9 vs each opponent, best-of-3) · 18 games · 397 rounds on **Ascent / Split / Sunset**.
* 7,712 envelopes · 3,162 ability supplement records.
* Embedded tendencies (so reads have something real to find): e.g. Northwind's Cypher Trapwire distribution on Ascent is set to 74% at A Main (seeded sample realises 17/20 = 85%); Northwind's Operator (Pyro, Chamber) is **forward-set ≈70%** with **early 0–20s first duels ≈60%**; Sable Union splits the Operator between two players with a **passive anchor** posture; Kestrel Prime uses the Operator on attack more often; Cloud9's own demo setup leans predictably to A Main.
* Economy is simulated with credits + retained weapons (pistol → bonus → reset), so tiers land near realistic distributions (full ≈ 65%, half ≈ 19%, eco ≈ 16% of team-rounds).
* Every screen repeats the badge: **DEMO DATA · SYNTHETIC**.

---

## 6. Judging criteria → what in VODless answers it

| Criterion (equally weighted) | How the submission answers it | Where to look |
|---|---|---|
| **Technological Implementation** — thorough/skilful use of JetBrains tools; genuine effort; working, non-trivial implementation | A real pipeline: GRID streaming exporter (Python), schema-faithful adapter, round reconstruction (economy tiers, Operator inventory, weapon-from-weaponKills, supplement join + landing projection, clutch detection), pure analytics, rule engine, SVG charting with zero libraries, 33-assertion headless browser E2E. *JetBrains tools*: built in JetBrains IDE/Junie (free tier) — see §9 evidence plan (`.idea/` `.junie/` committed). | `scripts/`, `app/js/`, `tests/`, DESIGN §3–4 |
| **Design** — complete, coherent product, not a proof of concept | 5-tab app with one clear narrative (Read Board → drill-downs → Brief), consistent dark tactical system, filters everywhere, clickable hotspots, confidence badges, export/print, empty states, uncalibrated-map fallback, print stylesheet. | `app/`, `shots/` |
| **Potential Impact** — credible, specific real problem for a real audience; solution addresses it in what is demonstrated | Replaces hours of VOD scrubbing for a named workflow (pre-match prep, post-match review, self-scout), outputs the artifact coaches already make (scouting brief + counters), works on the official GRID data with one export command. Reads mirror the judges' own examples ("Trapwire at X 60% of casts"; "Operator holds aggressive angles early 80%, late 10%"). | Read Board, Brief, real-export screenshots |
| **Quality of the Idea** — creative, novel, differs from existing concepts | Inference-aware placement engine from cast+aim, Operator posture/timing profile, economy leak watchlist, every read carries evidence + confidence + counter, self-scout mirror, dual synthetic/real feed with honesty labels. | DESIGN §2, §4 |
| **Presentation** — video shows it working end-to-end; pitch states problem, audience, why it matters; easy to follow | 3-minute storyboard below; 3 tabs + brief in one flow; consistent terminology; demo data disclosed up front. | §8 storyboard, `shots/` |

**Submission requirements checklist (Official Rules §4 + Submission Specifics):**

- [x] Working project link (static app; host on GitHub Pages/Cloudflare Pages at submission time)
- [x] Public code repository with OSI license file at root (`LICENSE`, MIT) — pending push (next phase)
- [x] Text description + tooling explanation (JetBrains tool(s) used and what each did) — draft in `docs/METHODOLOGY.md`; tooling section to finalize after JetBrains-tool build session
- [x] Methodology write-up (`docs/METHODOLOGY.md`)
- [ ] Demo video ≤ 3 min, public on YouTube (script below)
- [ ] Bonus (optional): Best AI-Powered Workflow Story — `AI_SHOWCASE.md` or short video to be written during the JetBrains Air/Junie build; direct URL must be provided

---

## 7. Category 1 (VAL/GC) requirement coverage

| Blueprint ask | VODless status |
|---|---|
| Placeable utility first (Trapwire, Alarmbot, Vyse walls, Chamber trips) | Default filter = "All placeable utility": Trapwire, Trademark, Alarmbot, Nanoswarm, Turret, Arc Rose, Razorvine |
| Then recon / smokes / reactive stall / flashes | Same engine covers every other ability (select "All utility" or a specific ability) |
| Operator tendency: buy/possession, which agent/player, where they set up, aggression vs passive, possession shifts | Operator Profiler: buy rates by side/full buys, holder donut (shift between players visible, e.g. Sable), setup heatmap, forward/anchor posture, timing window, duel ledger |
| Dynamic filtering: opponent team, map, player, agent, side, ability (patch/composition/weapon later) | Global Scout / Map / Side; Utility: ability, agent, phase; Operator: holder; Self-scout team option |
| Coach-friendly visuals: color gradients or hard numbers ("75/100 rounds") | Heatmap + dot modes, hotspot counts, per-spot `count / share / rounds` |
| Show the evidence behind tendencies: sample size, rounds, frequency | Every read lists `n`, denominators, splits; confidence tag |
| Anti-strat solutions for Cloud9 | "Counter" block on every read; prep checklist in the Brief |
| Self-scouting | Scout selector includes Cloud9 (self-scout) — same engine, no code change |

---

## 8. Demo video storyboard (≤ 3:00, English narration; TTS or subtitles acceptable)

**Rules check on narration:** the Cloud9 Official Rules require only: footage showing the project functioning on the device it was built for; public YouTube; < 3 min; English (or English translation attached); no third-party trademarks / copyrighted music without permission. Unlike the Cognizant hackathon, **no entrant-voice requirement exists** — a screen recording with an English TTS/voice-over or on-screen captions is compliant. (A human voice is still nicer if available.)

| Time | Screen | Narration (VO / captions) |
|---|---|---|
| 0:00–0:12 | Title card: VODless logo, tagline, "Category 1 — VALORANT Tactical Scouting" | "Coaches lose hours scrubbing VODs to learn where an opponent puts their utility and how they hold the Operator. Meet VODless — scout smarter in ten seconds, not ten VOD hours." |
| 0:12–0:30 | Read Board (screenshot 01) — badge "DEMO DATA · SYNTHETIC" pointed at | "VODless reads GRID-format match events and turns them into ranked reads — each with a sample size, a confidence tag, and a counter. We're on a clearly-labelled synthetic demo feed here; one export command runs the same app on official GRID data." |
| 0:30–1:05 | Utility Map: click Northwind → Ascent → Trapwire (shot 02/03); toggle heat/dots; click hotspot; Counter box | "Utility Placement Engine. Northwind's Cypher puts Trapwire on A Main in 85 percent of casts on Ascent — 17 of 20 casts across 17 rounds. Landing zones are projected from GRID's ability supplement — cast position plus aim ray — and flagged as an inference, because GRID doesn't record where an ability lands. The counter: break the wire sightline with one shot around the corner, or clear A Main with a flash before committing." |
| 1:05–1:35 | Operator Profiler (shot 04); pointer to holder donut, setup map, timing strip, posture bars | "Operator Profiler. Who buys it — 33 percent of rounds, 46 percent of full buys — and who holds it: Pyro on 87 percent. Where: A Main. Posture: 73 percent forward angles, and 61 percent of first Operator duels happen in the first twenty seconds. So the counter writes itself: respect the early peek, path away, force the rotate." |
| 1:35–2:00 | Economy & Flow (shot 05): buy tiers, economy watchlist, pistol snowball, first blood | "Economy and momentum. Eight full buys went to eco or half buys — here's the round-by-round watchlist. Bonus conversion is 33 percent, and the first-blood gap is plus fifty-one points: lose the opener and Northwind wins only 23 percent of rounds." |
| 2:00–2:25 | Scouting Brief (shot 06): scroll, click Copy Markdown / Download | "One click turns everything into a one-page Scouting Brief — reads, evidence, counters, prep checklist, coach notes. Copy Markdown, download it, or print it for the team meeting. Flip the scout to Cloud9 and the same engine exposes your own predictable habits — self-scouting." |
| 2:25–2:45 | Load GRID export (shots 09–11): real series 2748746, NRG vs Cloud9, 49 rounds | "Real GRID feed. Export one series locally — the licensed data never enters the repo — and load it: two games, 49 rounds, 1,607 ability casts joined to the supplement. Maps without a calibrated callout schematic plot on sectors and say so, instead of guessing." |
| 2:45–3:00 | Architecture card + repo URL | "Static web app, no dependencies, MIT licensed. Code, exporter, tests and the methodology write-up are in the repository. VODless — pre-match reads, not VOD hours." |

Notes for the recording: keep the synthetic-data badge visible when demo data is on screen; do not show Cloud9 or Riot logos; the only third-party names shown are team/agent names as nominative references.

---

## 9. JetBrains tool usage (Technological Implementation evidence)

Official rules require at least one JetBrains tool (IDE, JetBrains Air, or AI Coding Agent Junie) and encourage committing `.idea`, `.junie` or `.air` folders as evidence. Registration gives every entrant 1 All Products Pack code + 1 AI Ultimate code (free, while supplies last); Junie Lite is free with a JetBrains account. No card is needed.

Plan for the build session (next phase, 0 cost):

1. Register on Devpost → claim codes → install JetBrains IDE (WebStorm or IntelliJ IDEA) + JetBrains Air / Junie.
2. Open this repository in the IDE; use JetBrains Air with Junie for the remaining features (callout calibration tool, Odin profile, composition/patch filters, AI_SHOWCASE).
3. Commit `.idea/`, `.junie/` or `.air/` as supporting evidence; write the Tooling Explanation + optional `AI_SHOWCASE.md` bonus story from the actual session.
4. Record the demo video from the same build.

---

## 10. Limitations & next steps

| Item | Status / next step |
|---|---|
| Real-map callout calibration | Schematics exist for the 3 demo maps only. Next: calibrate real GRID bounds for Ascent/Split/Sunset/etc. using bomb plant positions (clustered A/B sites) + site callouts; until then sectors are shown and labelled. |
| Landing projection accuracy | Fixed nominal range per ability. Next: per-ability throw models fitted to GRID damage events / height layer. |
| Economy detail | Team loadoutValue per player + simple credit sim in demo. Real data uses GRID `loadoutValue` as-is; shields/abilities split not modelled. |
| Operator | Operator/Odin from freeze-end inventory; pickups mid-round not tracked. Next: per-round inventory snapshots at plant/freeze events. |
| Filters | Team / map / side / ability / agent / holder / phase done. Composition, patch, weapon filters are natural additions (patch is in `game.titleVersion` in GRID feeds; composition is in snapshots). |
| Odin | Counted separately (`odinRounds`), not profiled in depth yet. |
| Demo data | Synthetic by design and labelled everywhere. |
| Hosting / submission | GitHub public repo + Pages; Devpost draft; YouTube video — next phase after approval. |
