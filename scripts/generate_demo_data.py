#!/usr/bin/env python3
"""Generate the VODless DEMO dataset.

Output: app/data/demo-feed.json

The data is 100% synthetic (seeded, deterministic) and is labelled
"DEMO_SYNTHETIC" everywhere. It is *not* real match data. The event shapes
mirror the documented GRID VALORANT feed + ability supplement schema so the
same browser adapter (app/js/grid-adapter.js) can read either:

  * this demo bundle  (app/data/demo-feed.json), or
  * a real export produced by scripts/export_grid_feed.py from the official
    Sky's The Limit 2026 GRID starter repository.

Run:  python3 scripts/generate_demo_data.py
"""
from __future__ import annotations

import datetime as dt
import json
import math
import pathlib
import random
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "app" / "data"
GEO_PATH = DATA_DIR / "map-geometry.json"
OUT_PATH = DATA_DIR / "demo-feed.json"

SCALE = 10.0  # normalized 0-1000 -> GRID centimetres 0-10000
SEED = 20261224

# ---------------------------------------------------------------------------
# Teams, agents, abilities
# ---------------------------------------------------------------------------
TEAMS = {
    "t_c9": {
        "name": "Cloud9",
        "role": "self",
        "players": [
            ("c9_cy", "Kite", "cypher"),
            ("c9_ch", "Vow", "chamber"),
            ("c9_om", "Halo", "omen"),
            ("c9_so", "Drift", "sova"),
            ("c9_je", "Spark", "jett"),
        ],
    },
    "t_nw": {
        "name": "Northwind VG",
        "role": "opponent",
        "players": [
            ("nw_cy", "Bexo", "cypher"),
            ("nw_ch", "Pyro", "chamber"),
            ("nw_om", "Vesper", "omen"),
            ("nw_so", "Kestrel", "sova"),
            ("nw_je", "Lyric", "jett"),
        ],
    },
    "t_su": {
        "name": "Sable Union",
        "role": "opponent",
        "players": [
            ("su_kj", "Mira", "killjoy"),
            ("su_vy", "Nyx", "vyse"),
            ("su_vi", "Opaline", "viper"),
            ("su_sk", "Wren", "skye"),
            ("su_ra", "Brick", "raze"),
        ],
    },
    "t_kp": {
        "name": "Kestrel Prime",
        "role": "opponent",
        "players": [
            ("kp_cy", "Ghostline", "cypher"),
            ("kp_ch", "Zeus", "chamber"),
            ("kp_om", "Hush", "omen"),
            ("kp_br", "Talon", "breach"),
            ("kp_je", "Rook", "jett"),
        ],
    },
}

# ability -> (slot, nominal range in normalized map units, category)
ABILITIES = {
    "trapwire": ("ABILITY_1", 75.0, "placeable"),
    "trademark": ("ABILITY_1", 85.0, "placeable"),
    "alarmbot": ("ABILITY_1", 90.0, "placeable"),
    "nanoswarm": ("GRENADE", 70.0, "placeable"),
    "turret": ("ABILITY_2", 80.0, "placeable"),
    "arc-rose": ("ABILITY_1", 65.0, "placeable"),
    "razorvine": ("GRENADE", 60.0, "placeable"),
    "cyber-cage": ("GRENADE", 45.0, "smoke"),
    "dark-cover": ("ABILITY_2", 60.0, "smoke"),
    "poison-cloud": ("ABILITY_1", 55.0, "smoke"),
    "toxic-screen": ("ABILITY_2", 65.0, "smoke"),
    "sky-smoke": ("GRENADE", 65.0, "smoke"),
    "recon-bolt": ("ABILITY_1", 90.0, "recon"),
    "owl-drone": ("ABILITY_2", 80.0, "recon"),
    "paranoia": ("ABILITY_2", 60.0, "flash"),
    "fault-line": ("ABILITY_1", 70.0, "flash"),
    "aftershock": ("GRENADE", 55.0, "flash"),
    "shear": ("ABILITY_1", 50.0, "wall"),
    "blast-pack": ("ABILITY_1", 30.0, "movement"),
}

AGENT_ABILITIES = {
    "cypher": ["trapwire", "cyber-cage"],
    "chamber": ["trademark"],
    "omen": ["dark-cover", "paranoia"],
    "sova": ["recon-bolt", "owl-drone"],
    "jett": ["blast-pack"],
    "killjoy": ["alarmbot", "nanoswarm", "turret"],
    "vyse": ["arc-rose", "razorvine", "shear"],
    "viper": ["poison-cloud", "toxic-screen"],
    "skye": ["sky-smoke"],
    "raze": [],
    "breach": ["fault-line", "aftershock"],
}

# chance an agent casts the ability in a round, by side
CAST_PROB = {
    "defense": {
        "trapwire": 0.92, "trademark": 0.55, "alarmbot": 0.84, "nanoswarm": 0.72,
        "turret": 0.55, "arc-rose": 0.80, "razorvine": 0.70, "cyber-cage": 0.30,
        "dark-cover": 0.85, "poison-cloud": 0.60, "toxic-screen": 0.50,
        "sky-smoke": 0.80, "recon-bolt": 0.55, "owl-drone": 0.35, "paranoia": 0.45,
        "fault-line": 0.50, "aftershock": 0.30, "shear": 0.35, "blast-pack": 0.20,
    },
    "attack": {
        "trapwire": 0.12, "trademark": 0.30, "alarmbot": 0.15, "nanoswarm": 0.25,
        "turret": 0.12, "arc-rose": 0.35, "razorvine": 0.25, "cyber-cage": 0.40,
        "dark-cover": 0.90, "poison-cloud": 0.65, "toxic-screen": 0.55,
        "sky-smoke": 0.85, "recon-bolt": 0.60, "owl-drone": 0.40, "paranoia": 0.50,
        "fault-line": 0.55, "aftershock": 0.35, "shear": 0.20, "blast-pack": 0.35,
    },
}

DEFAULT_UTIL = {
    "defense": {
        "placeable": {"a_main": 0.32, "b_main": 0.28, "a_site": 0.12, "b_site": 0.12, "mid": 0.10, "mid_top": 0.06},
        "smoke": {"a_main": 0.30, "b_main": 0.30, "mid": 0.25, "a_entry": 0.075, "b_entry": 0.075},
        "recon": {"mid_top": 0.40, "a_main": 0.25, "b_main": 0.25, "mid": 0.10},
        "flash": {"a_main": 0.35, "b_main": 0.35, "mid": 0.30},
        "wall": {"a_main": 0.35, "b_main": 0.35, "mid": 0.30},
        "movement": {"att_spawn": 1.0},
    },
    "attack": {
        "placeable": {"a_main": 0.30, "b_main": 0.30, "mid": 0.15, "a_entry": 0.10, "b_entry": 0.10, "a_site": 0.025, "b_site": 0.025},
        "smoke": {"a_main": 0.30, "b_main": 0.30, "mid": 0.15, "a_entry": 0.10, "b_entry": 0.10, "a_site": 0.025, "b_site": 0.025},
        "recon": {"mid_top": 0.35, "a_main": 0.25, "b_main": 0.25, "mid": 0.15},
        "flash": {"a_main": 0.30, "b_main": 0.30, "mid": 0.20, "a_entry": 0.10, "b_entry": 0.10},
        "wall": {"a_main": 0.30, "b_main": 0.30, "mid": 0.20, "a_entry": 0.10, "b_entry": 0.10},
        "movement": {"att_spawn": 1.0},
    },
}

# Hand-authored tendencies the demo data is generated from.
UTIL_OVERRIDE = {
    "t_nw": {
        "ascent": {
            "trapwire": {"a_main": 0.74, "b_main": 0.13, "a_entry": 0.07, "mid": 0.06},
            "trademark": {"a_site": 0.55, "mid_top": 0.25, "b_site": 0.20},
            "dark-cover": {"a_main": 0.40, "mid": 0.35, "b_main": 0.25},
            "recon-bolt": {"mid_top": 0.50, "a_main": 0.30, "b_main": 0.20},
        },
        "split": {
            "trapwire": {"b_main": 0.68, "a_main": 0.20, "mid": 0.12},
            "trademark": {"b_site": 0.55, "a_site": 0.25, "mid_top": 0.20},
        },
        "sunset": {
            "trapwire": {"a_main": 0.60, "b_main": 0.24, "a_entry": 0.16},
            "trademark": {"a_site": 0.50, "b_site": 0.30, "mid_top": 0.20},
        },
    },
    "t_su": {
        "ascent": {
            "alarmbot": {"b_site": 0.45, "a_site": 0.35, "b_entry": 0.20},
            "nanoswarm": {"a_site": 0.55, "b_site": 0.45},
            "arc-rose": {"a_link": 0.50, "b_site": 0.30, "mid": 0.20},
            "razorvine": {"a_main": 0.42, "b_main": 0.34, "mid": 0.24},
            "turret": {"mid_top": 0.55, "a_site": 0.45},
        },
        "split": {
            "alarmbot": {"a_site": 0.60, "b_site": 0.30, "mid": 0.10},
            "nanoswarm": {"a_site": 0.50, "b_site": 0.50},
            "arc-rose": {"a_entry": 0.45, "b_site": 0.35, "mid_top": 0.20},
            "razorvine": {"b_main": 0.45, "a_main": 0.35, "mid": 0.20},
            "turret": {"mid": 0.60, "a_site": 0.40},
        },
        "sunset": {
            "alarmbot": {"b_site": 0.50, "a_site": 0.30, "b_entry": 0.20},
            "nanoswarm": {"a_site": 0.60, "b_site": 0.40},
            "arc-rose": {"a_link": 0.45, "b_site": 0.35, "mid": 0.20},
            "razorvine": {"a_main": 0.40, "b_main": 0.35, "mid": 0.25},
        },
    },
    "t_kp": {
        "ascent": {
            "trapwire": {"b_main": 0.64, "a_main": 0.24, "a_link": 0.12},
            "trademark": {"a_site": 0.50, "b_site": 0.50},
            "dark-cover": {"b_main": 0.45, "mid": 0.30, "a_main": 0.25},
        },
        "split": {
            "trapwire": {"a_main": 0.58, "b_main": 0.30, "mid": 0.12},
            "trademark": {"a_site": 0.55, "b_site": 0.45},
        },
        "sunset": {
            "trapwire": {"b_main": 0.66, "a_main": 0.22, "b_link": 0.12},
            "trademark": {"b_site": 0.55, "a_site": 0.45},
        },
    },
    "t_c9": {
        "ascent": {
            "trapwire": {"a_main": 0.62, "b_main": 0.26, "a_site": 0.12},
            "trademark": {"mid_top": 0.50, "a_site": 0.30, "b_site": 0.20},
            "dark-cover": {"a_main": 0.45, "mid": 0.35, "b_main": 0.20},
            "recon-bolt": {"mid_top": 0.55, "a_main": 0.30, "b_main": 0.15},
        },
        "split": {
            "trapwire": {"a_main": 0.55, "b_main": 0.30, "mid": 0.15},
            "trademark": {"a_site": 0.50, "b_site": 0.50},
        },
        "sunset": {
            "trapwire": {"a_main": 0.50, "b_main": 0.35, "a_entry": 0.15},
            "trademark": {"a_site": 0.60, "b_site": 0.40},
        },
    },
}

PROFILES = {
    "t_nw": {
        "strength": 0.000,
        "fb_win_share": 0.84,
        "op_holders": [("nw_ch", 0.93), ("nw_je", 0.07)],
        "op_buy": {"defense": 0.64, "attack": 0.26},
        "op_forward": 0.70,
        "op_timing": [0.60, 0.26, 0.14],
        "op_site": {"A": 0.64, "B": 0.36},
        "site_pref": {"ascent": {"A": 0.68, "B": 0.32}, "split": {"A": 0.42, "B": 0.58}, "sunset": {"A": 0.55, "B": 0.45}},
        "site_edge": {"ascent": {"A": 0.06, "B": -0.05}, "split": {"A": -0.04, "B": 0.04}, "sunset": {"A": 0.02, "B": -0.02}},
    },
    "t_su": {
        "strength": 0.010,
        "fb_win_share": 0.64,
        "op_holders": [("su_sk", 0.55), ("su_ra", 0.45)],
        "op_buy": {"defense": 0.55, "attack": 0.22},
        "op_forward": 0.26,
        "op_timing": [0.22, 0.50, 0.28],
        "op_site": {"A": 0.50, "B": 0.50},
        "site_pref": {"ascent": {"A": 0.48, "B": 0.52}, "split": {"A": 0.55, "B": 0.45}, "sunset": {"A": 0.50, "B": 0.50}},
        "site_edge": {"ascent": {"A": -0.02, "B": 0.03}, "split": {"A": 0.05, "B": -0.05}, "sunset": {"A": 0.0, "B": 0.0}},
    },
    "t_kp": {
        "strength": 0.030,
        "fb_win_share": 0.74,
        "op_holders": [("kp_ch", 0.88), ("kp_je", 0.12)],
        "op_buy": {"defense": 0.60, "attack": 0.40},
        "op_forward": 0.48,
        "op_timing": [0.40, 0.38, 0.22],
        "op_site": {"A": 0.45, "B": 0.55},
        "site_pref": {"ascent": {"A": 0.50, "B": 0.50}, "split": {"A": 0.45, "B": 0.55}, "sunset": {"A": 0.55, "B": 0.45}},
        "site_edge": {"ascent": {"A": 0.0, "B": 0.0}, "split": {"A": -0.03, "B": 0.05}, "sunset": {"A": 0.04, "B": -0.04}},
    },
    "t_c9": {
        "strength": 0.020,
        "fb_win_share": 0.78,
        "op_holders": [("c9_ch", 0.95), ("c9_je", 0.05)],
        "op_buy": {"defense": 0.62, "attack": 0.25},
        "op_forward": 0.60,
        "op_timing": [0.55, 0.28, 0.17],
        "op_site": {"A": 0.60, "B": 0.40},
        "site_pref": {"ascent": {"A": 0.55, "B": 0.45}, "split": {"A": 0.50, "B": 0.50}, "sunset": {"A": 0.45, "B": 0.55}},
        "site_edge": {"ascent": {"A": 0.04, "B": -0.04}, "split": {"A": 0.03, "B": -0.03}, "sunset": {"A": -0.03, "B": 0.03}},
    },
}

# schedule: 3 opponents x 2 series (bo3) vs Cloud9 = 6 series, 18 games
SCHEDULE = []
_series_no = 910101
_base = dt.datetime(2026, 11, 3, 10, 0, 0, tzinfo=dt.timezone.utc)
for opp in ("t_nw", "t_su", "t_kp"):
    for s in range(2):
        maps = ["ascent", "split", "sunset"] if s == 0 else ["split", "sunset", "ascent"]
        SCHEDULE.append({
            "seriesId": str(_series_no),
            "date": (_base + dt.timedelta(days=len(SCHEDULE) * 4)).strftime("%Y-%m-%d"),
            "event": "Demo Circuit 2026 - Pre-Season" if s == 0 else "Demo Circuit 2026 - Showcase",
            "format": "bo3",
            "teams": ["t_c9", opp],
            "maps": maps,
        })
        _series_no += 1

# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------
GEO = json.loads(GEO_PATH.read_text(encoding="utf-8"))
CALLOUT_RECTS = {}

for mname, m in GEO["maps"].items():
    CALLOUT_RECTS[mname] = {c["id"]: c for c in m["callouts"]}


def callout_center(mname, cid):
    x0, y0, x1, y1 = CALLOUT_RECTS[mname][cid]["rect"]
    return ((x0 + x1) / 2.0, (y0 + y1) / 2.0)


def sample_point(mname, cid, rng, inset=0.16):
    x0, y0, x1, y1 = CALLOUT_RECTS[mname][cid]["rect"]
    w, h = x1 - x0, y1 - y0
    return (x0 + w * (inset + (1 - 2 * inset) * rng.random()),
            y0 + h * (inset + (1 - 2 * inset) * rng.random()))


def weighted_choice(rng, weights: dict):
    items = list(weights.items())
    total = sum(w for _, w in items)
    r = rng.random() * total
    acc = 0.0
    for k, w in items:
        acc += w
        if r <= acc:
            return k
    return items[-1][0]


def cm(p):
    return {"x": round(p[0] * SCALE, 1), "y": round(p[1] * SCALE, 1)}


def iso(base: dt.datetime, seconds: float):
    t = base + dt.timedelta(seconds=seconds)
    return t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"


# ---------------------------------------------------------------------------
# Event builder
# ---------------------------------------------------------------------------
class Feed:
    def __init__(self):
        self.envelopes = []
        self.supplement = []
        self.seq = {}

    def emit(self, series_id, when, events):
        self.seq[series_id] = self.seq.get(series_id, 0) + 1
        self.envelopes.append({
            "id": f"{series_id}-env-{self.seq[series_id]:05d}",
            "occurredAt": when,
            "seriesId": series_id,
            "sequenceNumber": self.seq[series_id],
            "events": events,
        })


feed = Feed()
_evt_counter = [0]


def next_event_id():
    _evt_counter[0] += 1
    return f"e{_evt_counter[0]:06d}"


def player_obj(pid, name, agent, team_id, side=None, pos=None):
    st = {"id": pid, "name": name, "teamId": team_id, "character": {"name": agent, "id": agent}}
    if side:
        st["side"] = side
    if pos is not None:
        st["position"] = pos
    return st


def team_players(team_id):
    return TEAMS[team_id]["players"]


def player_agent(team_id, pid):
    for p in TEAMS[team_id]["players"]:
        if p[0] == pid:
            return p[2]
    raise KeyError(pid)


def player_name(team_id, pid):
    for p in TEAMS[team_id]["players"]:
        if p[0] == pid:
            return p[1]
    raise KeyError(pid)


# ---------------------------------------------------------------------------
# Round simulation
# ---------------------------------------------------------------------------
def simulate_game(series, game_no, mapname, team_a, team_b, when_base, rng):
    """team_a starts on defense on rounds 1-12."""
    series_id = series["seriesId"]
    game_id = f"g_{series_id}_{game_no}"
    initial_def, initial_att = team_a, team_b
    teams = [team_a, team_b]
    prof = {t: PROFILES[t] for t in teams}

    # --- series-started-game snapshot -------------------------------------
    feed.emit(series_id, iso(when_base, 0), [{
        "id": next_event_id(),
        "type": "series-started-game",
        "actor": {"type": "game", "id": game_id},
        "action": "started",
        "target": {"type": "series", "id": series_id},
        "includesFullState": True,
        "seriesState": {
            "id": series_id,
            "teams": [{"id": t, "name": TEAMS[t]["name"]} for t in teams],
            "games": [{
                "id": game_id,
                "map": {"name": mapname, "bounds": {"min": {"x": 0, "y": 0}, "max": {"x": 10000, "y": 10000}}},
                "teams": [
                    {"id": team_a, "name": TEAMS[team_a]["name"], "side": "defense"},
                    {"id": team_b, "name": TEAMS[team_b]["name"], "side": "attack"},
                ],
            }],
        },
    }])

    score = {team_a: 0, team_b: 0}
    credits = {t: 800 for t in teams}
    gear = {t: 0 for t in teams}          # weapon value carried into the next round
    prev_lost_full = {t: False for t in teams}
    loss_streak = {t: 0 for t in teams}
    prev_winner = None
    round_no = 0
    clock = 30.0  # seconds after series-started-game; freeze time counted inside rounds
    winner_team = None

    while True:
        round_no += 1
        r_start = clock
        freeze = 20.0
        r_end = r_start + freeze  # barriers drop (round clock t0)
        # --- sides (swap after round 12) ---------------------------------
        if round_no <= 12:
            sides = {initial_def: "defense", initial_att: "attack"}
        else:
            sides = {initial_def: "attack", initial_att: "defense"}
        atk = next(t for t in teams if sides[t] == "attack")
        dfn = next(t for t in teams if sides[t] == "defense")
        is_pistol = round_no in (1, 13)
        if round_no == 13:
            credits = {t: 800 for t in teams}
            gear = {t: 0 for t in teams}
            prev_lost_full = {t: False for t in teams}
            loss_streak = {t: 0 for t in teams}

        # --- economy (credits + retained weapons) -----------------------------
        loadout, tier, spend = {}, {}, {}
        for t in teams:
            c = credits[t]
            g = gear[t]
            bp = c + g
            if is_pistol:
                target = min(c, rng.randint(620, 800))
            elif prev_lost_full[t] and bp < 3900:
                target = min(bp, rng.randint(300, 800))      # reset / save after a lost full buy
            elif bp >= 3900:
                target = rng.randint(3900, 4300)
            elif bp >= 2100:
                target = rng.randint(2100, 3200)
            else:
                target = rng.randint(300, 800)
            target = min(target, bp if not is_pistol else c)
            sp = max(0, int(round((target - g) / 50.0) * 50))
            sp = min(sp, c)
            loadout[t] = g + sp if not is_pistol else sp
            spend[t] = sp
            credits[t] -= sp
            if is_pistol:
                tier[t] = "pistol"
            elif loadout[t] >= 3300:
                tier[t] = "full"
            elif loadout[t] >= 1800:
                tier[t] = "half"
            else:
                tier[t] = "eco"

        # --- execute site ---------------------------------------------------
        pref = prof[atk]["site_pref"][mapname]
        site = weighted_choice(rng, pref)

        # --- win probability ------------------------------------------------
        strength = {"pistol": 0.50, "full": 1.00, "half": 0.70, "eco": 0.42}
        p_atk = 0.5 + (strength[tier[atk]] - strength[tier[dfn]]) * 0.55 - 0.035
        p_atk += prof[atk]["strength"] - prof[dfn]["strength"]
        p_atk += prof[atk]["site_edge"][mapname].get(site, 0.0)
        p_atk += 0.015 if prev_winner == atk else (-0.010 if prev_winner == dfn else 0.0)
        p_atk = max(0.06, min(0.94, p_atk))
        atk_wins = rng.random() < p_atk
        winner = atk if atk_wins else dfn
        loser = dfn if atk_wins else atk
        score[winner] += 1

        if atk_wins:
            r = rng.random()
            win_type = "bombExploded" if r < 0.58 else ("timeExpired" if r < 0.61 else "opponentEliminated")
        else:
            win_type = "bombDefused" if rng.random() < 0.36 else "opponentEliminated"

        planted = win_type in ("bombExploded", "bombDefused") or (not atk_wins and rng.random() < 0.22)
        defused = win_type == "bombDefused"

        # --- operator purchase ---------------------------------------------
        op = {}  # team_id -> holder player id
        op_pos = {}  # team_id -> normalized (x, y)
        for t in teams:
            if tier[t] == "defense" or True:
                side = sides[t]
                if tier[t] == "pistol":
                    continue
                base = prof[t]["op_buy"][side]
                p = base if tier[t] == "full" else (base * 0.22 if tier[t] == "half" else 0.0)
                if rng.random() < p:
                    holder = weighted_choice(rng, {h: w for h, w in prof[t]["op_holders"]})
                    op[t] = holder
                    osite = weighted_choice(rng, prof[t]["op_site"])
                    forward = rng.random() < prof[t]["op_forward"]
                    if side == "defense":
                        if rng.random() < 0.08:
                            cid = "mid_top"
                        elif forward:
                            cid = weighted_choice(rng, {"a_main" if osite == "A" else "b_main": 0.65,
                                                        "a_entry" if osite == "A" else "b_entry": 0.35})
                        else:
                            cid = weighted_choice(rng, {
                                ("a_site" if osite == "A" else "b_site"): 0.60,
                                ("a_link" if osite == "A" else "b_link"): 0.40})
                    else:
                        if forward:
                            cid = "a_main" if osite == "A" else "b_main"
                        else:
                            cid = weighted_choice(rng, {
                                ("a_site" if osite == "A" else "b_site"): 0.65,
                                ("a_entry" if osite == "A" else "b_entry"): 0.35})
                    op_pos[t] = sample_point(mapname, cid, rng)

        # --- utility casts (planned before snapshot so cast happens right after buy) --
        casts = []  # dicts
        for t in teams:
            side = sides[t]
            agent_ab = {}
            for pid, pname, agent in TEAMS[t]["players"]:
                for ab in AGENT_ABILITIES.get(agent, []):
                    agent_ab[ab] = (pid, pname, agent)
            for ab, (pid, pname, agent) in agent_ab.items():
                slot, rng_n, cat = ABILITIES[ab]
                prob = CAST_PROB[side].get(ab, 0.0)
                if rng.random() > prob:
                    continue
                ov = UTIL_OVERRIDE.get(t, {}).get(mapname, {})
                if ab in ov:
                    dist = ov[ab]
                else:
                    dist = DEFAULT_UTIL[side][cat]
                dist = {k: v for k, v in dist.items() if k in CALLOUT_RECTS[mapname]}
                if not dist:
                    dist = DEFAULT_UTIL[side][cat]
                target_cid = weighted_choice(rng, dist)
                landing = sample_point(mapname, target_cid, rng)
                # pick a cast direction: unit vector pointing from cast pos to landing
                ang = rng.uniform(0, 2 * math.pi)
                d = rng_n * (0.90 + 0.20 * rng.random())
                cast_pt = (landing[0] - math.cos(ang) * d, landing[1] - math.sin(ang) * d)
                vx, vy = math.cos(ang), math.sin(ang)
                if cat == "placeable":
                    t_ms = rng.uniform(0.4, 4.2) if rng.random() < 0.82 else rng.uniform(5, 26)
                elif cat == "movement":
                    t_ms = rng.uniform(1, 12)
                elif cat == "smoke":
                    t_ms = rng.uniform(0.8, 14) if side == "defense" else rng.uniform(4, 38)
                elif cat == "recon":
                    t_ms = rng.uniform(1.0, 9)
                else:
                    t_ms = rng.uniform(2.0, 34)
                casts.append({
                    "team": t, "pid": pid, "pname": pname, "agent": agent, "ab": ab, "slot": slot,
                    "t": t_ms, "cast": cast_pt, "landing": landing, "view": (vx, vy), "target": target_cid,
                })
        casts.sort(key=lambda c: c["t"])

        # --- kill sequence ---------------------------------------------------
        winner_kills = 5
        loser_kills = rng.randint(0, 4) if win_type == "opponentEliminated" else rng.randint(0, 4)
        fk_team = winner if rng.random() < prof[winner]["fb_win_share"] else loser
        if fk_team == loser:
            loser_kills = max(loser_kills, 1)
        pool = [winner] * (winner_kills - (1 if fk_team == winner else 0)) + \
               [loser] * (loser_kills - (1 if fk_team == loser else 0))
        rng.shuffle(pool)
        seq = [fk_team] + pool

        alive = {t: [p[0] for p in TEAMS[t]["players"]] for t in teams}
        kills = []
        for idx, kteam in enumerate(seq):
            vteam = loser if kteam == winner else winner
            if not alive[vteam] or not alive[kteam]:
                break
            # killer weighted towards the operator holder
            holder = op.get(kteam)
            kw = {p: (3.2 if p == holder else 1.0) for p in alive[kteam]}
            killer_pid = weighted_choice(rng, kw)
            # victim weighted slightly towards the operator holder
            vholder = op.get(vteam)
            vw = {p: (1.25 if p == vholder else 1.0) for p in alive[vteam]}
            victim_pid = weighted_choice(rng, vw)
            alive[kteam].remove(killer_pid) if False else None
            alive[vteam].remove(victim_pid)

            is_op_kill = (killer_pid == holder) and (rng.random() < 0.84)
            if is_op_kill:
                weapon = "operator"
            elif is_pistol:
                weapon = rng.choice(["classic", "classic", "sheriff", "ghost"])
            elif tier[kteam] == "eco":
                weapon = rng.choice(["classic", "sheriff", "spectre"])
            else:
                weapon = rng.choice(["vandal", "vandal", "phantom", "phantom", "spectre", "sheriff"])
            if is_op_kill:
                kpos = op_pos[kteam]
            else:
                kcid = rng.choice(list(CALLOUT_RECTS[mapname].keys()))
                kpos = sample_point(mapname, kcid, rng)
            vcid = rng.choice(list(CALLOUT_RECTS[mapname].keys()))
            vpos = sample_point(mapname, vcid, rng)
            kills.append({
                "kteam": kteam, "killer": killer_pid, "vteam": vteam, "victim": victim_pid,
                "weapon": weapon, "kpos": kpos, "vpos": vpos,
            })
        n_kills = len(kills)

        # --- kill timing -----------------------------------------------------
        times = []
        t_cur = rng.uniform(6.5, 26.0)
        for i in range(n_kills):
            times.append(t_cur)
            t_cur += rng.uniform(5.0, 13.0)

        # operator holder first engagement timing skew
        for t, holder in op.items():
            idx = next((i for i, k in enumerate(kills) if k["killer"] == holder or k["victim"] == holder), None)
            if idx is None:
                continue
            buckets = prof[t]["op_timing"]
            b = weighted_choice(rng, {"early": buckets[0], "mid": buckets[1], "late": buckets[2]})
            if b == "early":
                T = rng.uniform(5.0, 20.0)
            elif b == "mid":
                T = rng.uniform(20.0, 40.0)
            else:
                T = rng.uniform(40.0, 72.0)
            times[idx] = T
            for j in range(idx + 1, n_kills):
                times[j] = max(times[j], times[j - 1] + rng.uniform(1.5, 4.0))
            for j in range(idx - 1, -1, -1):
                times[j] = min(times[j], times[j + 1] - rng.uniform(1.0, 2.5))
            if times and times[0] < 4.0:
                shift = 4.0 - times[0]
                times = [x + shift for x in times]

        # first kill flag (earliest kill = kills[0])
        if kills:
            kills[0]["firstKill"] = True

        # --- clutch detection --------------------------------------------------
        al = {t: 5 for t in teams}
        clutch = None
        for k in kills:
            al[k["vteam"]] -= 1
            for ct in teams:
                opp_alive = al[loser if ct == winner else winner]
                if al[ct] == 1 and opp_alive >= 2 and clutch is None:
                    clutch = {"teamId": ct, "won": ct == winner, "situation": f"1v{opp_alive}"}
        # only keep the first recorded situation (may be either team)

        # --- update credits + retained gear ---------------------------------------
        credits[winner] += 3000
        if win_type == "bombExploded":
            credits[atk] += 300
        if planted and not atk_wins:
            credits[atk] += 300
        loss_streak[loser] += 1
        loss_streak[winner] = 0
        credits[loser] += 1900 + 500 * (min(loss_streak[loser], 3) - 1)
        for t in teams:
            credits[t] = min(credits[t], 12000)
            if t == winner:
                gear[t] = int(round(min(4300, loadout[t] * 0.72) / 50.0) * 50)
            elif tier[t] in ("eco", "pistol"):
                gear[t] = int(round(loadout[t] * 0.5 / 50.0) * 50)
            else:
                gear[t] = 0
            prev_lost_full[t] = (t != winner and tier[t] == "full")
        prev_winner = winner

        # =====================================================================
        # Emit round events
        # =====================================================================
        r_id = f"round-{round_no}"
        # game-started-round (full state)
        feed.emit(series_id, iso(when_base, r_start), [{
            "id": next_event_id(),
            "type": "game-started-round",
            "actor": {"type": "game", "id": game_id},
            "action": "started",
            "target": {"type": "round", "id": r_id},
            "includesFullState": True,
            "seriesState": {
                "id": series_id,
                "games": [{
                    "id": game_id,
                    "map": {"name": mapname, "bounds": {"min": {"x": 0, "y": 0}, "max": {"x": 10000, "y": 10000}}},
                    "segments": [{"id": r_id, "type": "round", "sequenceNumber": round_no, "started": True}],
                    "teams": [{"id": t, "name": TEAMS[t]["name"], "side": sides[t], "score": score[t],
                               "money": credits[t], "loadoutValue": 0} for t in teams],
                }],
            },
        }])

        # round-started-freezetime (pre-buy money)
        feed.emit(series_id, iso(when_base, r_start + 0.001), [{
            "id": next_event_id(),
            "type": "round-started-freezetime",
            "actor": {"type": "round", "id": r_id},
            "action": "started",
            "target": {"type": "game", "id": game_id},
            "includesFullState": True,
            "seriesState": {
                "id": series_id,
                "games": [{
                    "id": game_id,
                    "segments": [{"id": r_id, "type": "round", "sequenceNumber": round_no}],
                    "teams": [{"id": t, "name": TEAMS[t]["name"], "side": sides[t],
                               "money": credits[t] + spend[t], "loadoutValue": 0} for t in teams],
                }],
            },
        }])

        # round-ended-freezetime (post-buy loadout + inventories + positions)
        snap_teams = []
        for t in teams:
            plist = []
            for pid, pname, agent in TEAMS[t]["players"]:
                if pid == op.get(t):
                    items = [{"id": "operator"}]
                    pos = op_pos[t]
                else:
                    if tier[t] == "full":
                        items = [{"id": rng.choice(["vandal", "phantom"])}, {"id": "heavy-shields"}]
                    elif tier[t] in ("half", "pistol"):
                        items = [{"id": rng.choice(["spectre", "sheriff", "bulldog"])}, {"id": "light-shields"}]
                    else:
                        items = [{"id": "classic"}]
                    if sides[t] == "defense":
                        pos = sample_point(mapname, rng.choice(["def_spawn", "a_site", "b_site", "mid_top", "mid"]), rng)
                    else:
                        pos = sample_point(mapname, rng.choice(["att_spawn", "a_main", "b_main", "mid"]), rng)
                plist.append({
                    "id": pid, "name": pname, "character": {"name": agent},
                    "inventory": {"items": items},
                    "position": cm(pos),
                    "alive": True,
                })
            snap_teams.append({
                "id": t, "name": TEAMS[t]["name"], "side": sides[t], "score": score[t],
                "money": credits[t], "loadoutValue": loadout[t] * len(plist), "players": plist,
            })
        feed.emit(series_id, iso(when_base, r_start + 0.002), [{
            "id": next_event_id(),
            "type": "round-ended-freezetime",
            "actor": {"type": "round", "id": r_id},
            "action": "ended",
            "target": {"type": "game", "id": game_id},
            "includesFullState": True,
            "seriesState": {"id": series_id, "games": [{"id": game_id, "teams": snap_teams}]},
        }])

        # utility casts
        for c in casts:
            evt_id = next_event_id()
            feed.emit(series_id, iso(when_base, r_end + c["t"]), [{
                "id": evt_id,
                "type": "player-used-ability",
                "actor": {
                    "type": "player", "id": c["pid"],
                    "state": player_obj(c["pid"], c["pname"], c["agent"], c["team"], sides[c["team"]], cm(c["cast"])),
                },
                "action": "used",
                "target": {"type": "ability", "id": c["ab"], "state": {"id": c["ab"], "name": c["ab"]}},
                "includesFullState": False,
            }])
            vx, vy = c["view"]
            feed.supplement.append({
                "grid_event_id": evt_id,
                "series_id": series_id,
                "game_id": game_id,
                "player_id": c["pid"],
                "round_sequence": round_no,
                "ability": c["ab"],
                "slot": c["slot"],
                "target_callout": c["target"],
                "occurred_at": iso(when_base, r_end + c["t"]),
                "in_grid": True,
                "charges_consumed": 1,
                "position": {"x": round(c["cast"][0] * SCALE, 1), "y": round(c["cast"][1] * SCALE, 1), "z": 70.0},
                "view": {"x": round(vx, 5), "y": round(vy, 5), "z": -0.03},
                "quality": "ok",
            })

        # plant
        if planted:
            psite_cid = "a_site" if site == "A" else "b_site"
            ppos = sample_point(mapname, psite_cid, rng)
            planter = rng.choice([p[0] for p in TEAMS[atk]["players"]])
            feed.emit(series_id, iso(when_base, r_end + rng.uniform(38, 82)), [{
                "id": next_event_id(),
                "type": "player-completed-plantBomb",
                "actor": {"type": "player", "id": planter,
                          "state": player_obj(planter, player_name(atk, planter), player_agent(atk, planter), atk, sides[atk], cm(ppos))},
                "action": "completed",
                "target": {"type": "round", "id": r_id, "state": {"id": r_id, "sequenceNumber": round_no}},
                "includesFullState": False,
            }])

        # kills
        for k, tm in zip(kills, times):
            feed.emit(series_id, iso(when_base, r_end + tm), [{
                "id": next_event_id(),
                "type": "player-killed-player",
                "actor": {
                    "type": "player", "id": k["killer"],
                    "state": player_obj(k["killer"], player_name(k["kteam"], k["killer"]),
                                        player_agent(k["kteam"], k["killer"]), k["kteam"], sides[k["kteam"]], cm(k["kpos"])),
                    "stateDelta": {"game": {
                        "weaponKills": {k["weapon"]: 1},
                        "firstKill": bool(k.get("firstKill")),
                        "roundTimeMs": int(tm * 1000),
                    }},
                },
                "action": "killed",
                "target": {"type": "player", "id": k["victim"],
                           "state": player_obj(k["victim"], player_name(k["vteam"], k["victim"]),
                                               player_agent(k["vteam"], k["victim"]), k["vteam"], sides[k["vteam"]], cm(k["vpos"]))},
                "includesFullState": False,
            }])

        # defuse
        if defused:
            defuser = rng.choice([p[0] for p in TEAMS[dfn]["players"]])
            dpos = sample_point(mapname, "a_site" if site == "A" else "b_site", rng)
            feed.emit(series_id, iso(when_base, r_end + rng.uniform(38, 88)), [{
                "id": next_event_id(),
                "type": "player-completed-defuseBomb",
                "actor": {"type": "player", "id": defuser,
                          "state": player_obj(defuser, player_name(dfn, defuser), player_agent(dfn, defuser), dfn, sides[dfn], cm(dpos))},
                "action": "completed",
                "target": {"type": "round", "id": r_id, "state": {"id": r_id, "sequenceNumber": round_no}},
                "includesFullState": False,
            }])

        # team-won-round
        feed.emit(series_id, iso(when_base, r_end + 100), [{
            "id": next_event_id(),
            "type": "team-won-round",
            "actor": {"type": "team", "id": winner, "state": {"id": winner, "name": TEAMS[winner]["name"], "side": sides[winner]}},
            "action": "won",
            "target": {"type": "round", "id": r_id, "state": {"id": r_id, "sequenceNumber": round_no, "winType": win_type}},
            "includesFullState": False,
        }])

        clock = r_end + 120.0

        # --- end conditions ----------------------------------------------------
        if (max(score.values()) >= 13 and abs(score[team_a] - score[team_b]) >= 2):
            winner_team = team_a if score[team_a] > score[team_b] else team_b
            break
        if round_no >= 28:
            winner_team = team_a if score[team_a] > score[team_b] else team_b
            break

    # team-won-game
    feed.emit(series_id, iso(when_base, clock + 5), [{
        "id": next_event_id(),
        "type": "team-won-game",
        "actor": {"type": "team", "id": winner_team, "state": {"id": winner_team, "name": TEAMS[winner_team]["name"]}},
        "action": "won",
        "target": {"type": "game", "id": game_id},
        "includesFullState": False,
    }])
    return {"game_id": game_id, "map": mapname, "winner": winner_team,
            "score": {team_a: score[team_a], team_b: score[team_b]}, "rounds": round_no}


def main():
    rng = random.Random(SEED)
    series_meta = []
    summary = []
    for s in SCHEDULE:
        t1, t2 = s["teams"]
        date = dt.datetime.strptime(s["date"], "%Y-%m-%d").replace(tzinfo=dt.timezone.utc)
        when = date + dt.timedelta(hours=10)
        series_meta.append({
            "id": s["seriesId"], "date": s["date"], "event": s["event"], "format": s["format"],
            "teams": s["teams"], "maps": s["maps"],
        })
        for gi, mapname in enumerate(s["maps"]):
            # alternate which team starts on defense
            if (gi + int(s["seriesId"][-1])) % 2 == 0:
                team_a, team_b = t1, t2
            else:
                team_a, team_b = t2, t1
            res = simulate_game(s, gi + 1, mapname, team_a, team_b, when + dt.timedelta(hours=gi), rng)
            summary.append(res)

    bundle = {
        "schema": "vodless.grid-compatible/1.0",
        "source": "DEMO_SYNTHETIC",
        "sourceLabel": "DEMO / Synthetic match data (GRID-compatible schema) - not real match results",
        "generatedAt": "2026-12-24T00:00:00.000Z",
        "generator": "scripts/generate_demo_data.py (seed %d)" % SEED,
        "teams": [
            {"id": tid, "name": t["name"], "role": t["role"],
             "players": [{"id": p[0], "name": p[1], "character": {"name": p[2]}} for p in t["players"]]}
            for tid, t in TEAMS.items()
        ],
        "series": series_meta,
        "envelopes": feed.envelopes,
        "supplement": feed.supplement,
    }
    OUT_PATH.write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")
    total_rounds = sum(x["rounds"] for x in summary)
    print(f"wrote {OUT_PATH} ({OUT_PATH.stat().st_size/1024:.0f} KB)")
    print(f"series={len(series_meta)} games={len(summary)} rounds={total_rounds} "
          f"envelopes={len(feed.envelopes)} supplement={len(feed.supplement)}")
    for r in summary:
        print(" ", r["game_id"], r["map"], r["score"], "winner", r["winner"])


if __name__ == "__main__":
    main()
