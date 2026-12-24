# Methodology Write-up — VODless

*For the Devpost "Methodology write-up" field. Keep it in sync with DESIGN.md when the build changes.*

## 1. Approach

VODless answers the question coaches actually ask before a match — **"what will this opponent do, and what do we do about it?"** — from round-level match events, without video scrubbing and without a chat prompt.

The pipeline has four deliberate stages:

1. **Ingest** — `scripts/export_grid_feed.py` streams one GRID VALORANT series (events feed + ability supplement) from the official Sky's The Limit 2026 starter repository and writes a compact JSON bundle (`vodless.grid-compatible/1.0`). The licensed data stays on the analyst's machine and is never committed. A seeded synthetic bundle with the same event shapes ships with the app so every feature is explorable offline and is labelled DEMO/SYNTHETIC on every screen.
2. **Reconstruct** — `app/js/grid-adapter.js` rebuilds each round from the events: sides and score (round-start snapshot), post-buy economy (freeze-end team `loadoutValue`), Operator possession (freeze-end `inventory.items`), kills with weapon, first kill and round time, bomb plant/defuse sites, ability casts joined to the supplement by `grid_event_id`.
3. **Aggregate** — `app/js/analytics.js` computes three families of metrics as pure functions of filtered rounds: utility placements per callout, Operator profile, and round-flow (economy tiers, pistol snowball, site conversion, first-blood dependency, clutch, momentum).
4. **Explain** — `app/js/insights.js` converts aggregates into gated "reads": statement → evidence → confidence → counter. `brief.js` composes the coach artifact (Markdown / print).

## 2. Key inference: utility landing zones

GRID records *that* an ability was used and (via the supplement) the caster's interpolated position and aim vector, but **not where the ability landed**. VODless estimates the landing point:

```
landing = cast_position + normalize(view.x, view.y) × nominal_range(ability)
```

using a fixed nominal range per ability (`ABILITY_META.range` in `grid-adapter.js`; e.g. Trapwire 750 cm, Trademark 850 cm, Alarmbot 900 cm). The result is converted into the map's normalized 0–1000 frame using `map.bounds`, then snapped to a callout zone via the map schematic (or to an A1–E5 sector when the map has no calibrated schematic). Every projected point is marked `inferred: true` and the UI states the method. Casts without a supplement record are plotted at the cast position (not inferred).

**Evaluation of the inference on the demo feed:** the synthetic generator places each cast at a sampled distance 0.9–1.1 × nominal range from a target callout point; the projection recovers the intended callout in **3,162 / 3,162 casts (100%)** on the seeded demo feed (the generator stores `target_callout` as metadata for this check only — the app never reads it). This validates the adapter math, not real-world throw physics — stated as a limitation.

## 3. Round reconstruction rules

| Concept | Rule | GRID source |
|---|---|---|
| Buy tier | rounds 1 & 13 pistol; else full ≥ 3300, half ≥ 1800, eco < 1800 (per-player loadout) | `round-ended-freezetime` → team `loadoutValue` / player count |
| Operator holder | player with `operator` (or `odin`) in inventory | freeze-end snapshot `players[].inventory.items[].id` |
| Operator engagement | first kill where the holder is killer or victim; 0–20 s / 20–40 s / 40 s+ | kill `roundTimeMs` |
| Operator posture | callout role of setup position: main/entry → **forward**, site/link → **anchor**, mid → mid | schematic role |
| Kill weapon | single key of `weaponKills` | `actor.stateDelta.game.weaponKills` |
| First kill | earliest kill of the round | sorted `roundTimeMs` (or envelope time − freeze end) |
| Plant site | callout site of the plant position | `player-completed-plantBomb.actor.state.position` |
| Clutch | first moment a team is 1 alive vs ≥ 2; recorded as 1vN and whether it won | kill replay |
| Site conversion (attack) | attack rounds with a plant on site X → won / attempts | plant site + round winner |
| Defense hold | defense rounds where the opponent planted X → won / attempts | plant site + round winner |

## 4. Read generation & confidence

A read is emitted only when its evidence clears a threshold; otherwise the pattern is not shown (no thin noise):

| Read type | Gate | Confidence |
|---|---|---|
| Utility hotspot | ≥ 4 casts at a callout, ≥ 40% share (within the map × ability) | STRONG: ≥ 10 casts & ≥ 55% · EMERGING: ≥ 6 & ≥ 40% · THIN: ≥ 3 · else suppressed |
| Site lean | mapped placeable casts ≥ 10, A/B split ≥ 30 pts | n/30/16 scale |
| Operator holder | ≥ 4 Operator rounds, top holder ≥ 60% | rounds ≥ 12 / ≥ 7 / else THIN |
| Operator posture | forward ≥ 55% or anchor ≥ 60% (schematic maps only) | as above |
| Economy throws | ≥ 2 full-buy rounds lost to eco/half | ≥ 4 / ≥ 3 / THIN |
| First-blood dependency | ≥ 6 rounds with and ≥ 6 without the opener; gap ≥ 25 (dependent) or ≤ 10 (resilient) | total ≥ 24 / ≥ 14 |
| Clutch, site skew, side skew, pistol snowball | sample gates per type (see `insights.js`) | sample-based |

**Counter-strats** come from a curated knowledge base keyed by ability (Trapwire, Trademark, Alarmbot, Nanoswarm, Turret, Arc Rose, Razorvine), Operator posture (forward / anchor), and economy pattern (throws, eco stacks, pistol snowball, first-blood dependence, clutch, site/side skew). The observed callout and figures are substituted into the template. The knowledge base is deterministic and reviewable — no LLM is called at runtime.

**Ranking:** reads are sorted by `priority ≈ f(sample size × share)`, with flow/operator reads given fixed weights so a scout always sees the strongest utility pattern, the Operator identity and the biggest economy leak.

## 5. Demo data generation (synthetic)

`scripts/generate_demo_data.py` (seed 20261224) simulates 6 series × 3 maps (18 games, 397 rounds): team profiles hold agent compositions, utility callout distributions, Operator holder shares, buy rates, forward propensity, first-engagement timing, site preferences and first-blood share. Each round simulates credits + retained weapons, buy tiers, a win probability from buy strength/side/edge, Operator purchase from full/half buys, utility casts (cast position sampled at 0.9–1.1 × nominal range from a target callout, aim view pointing at it), a kill sequence with weapons and time stamps, plant/defuse and clutch situations. The output uses GRID event shapes (`series-started-game`, `game-started-round`, `round-ended-freezetime`, `player-used-ability`, `player-killed-player`, `team-won-round`, `team-won-game`) plus `supplement[]` records, so the same adapter analyzes demo and real feeds.

## 6. Verification

* `tests/run_app_check.py` (Playwright headless Chromium): 33 assertions — load, reads, KPIs, utility filters/hotspot selection, map filter, view modes, Operator holder filter, flow sections, brief copy/download, self-scout, 1280 px layout, real GRID export load (2 games / 49 rounds / all rounds have winner & tier), zero console/page errors. Latest: `tests/last_run.json`.
* Real GRID validation: official series `2748746` (NRG vs Cloud9, Fracture + Lotus, 49 rounds, 1,607 ability casts, 4 Operator rounds from inventory). Export file kept outside the repository per license.

## 7. Known limitations

* Landing zones are projected with a nominal range, not a physical throw model; GRID does not provide landings.
* Callout schematics exist only for the three demo maps (Ascent, Split, Sunset, original approximations). Real maps use sector buckets A1–E5 and the UI says the schematic is not calibrated.
* Economy uses team/player loadout values; shield/ability split and weapon drops are not modelled.
* Operator possession is freeze-end inventory only.
* Demo data is synthetic and labelled; numbers illustrate the engine, not real team tendencies.
