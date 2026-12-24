#!/usr/bin/env python3
"""Export one GRID VALORANT series into the VODless feed bundle.

Reads the official Sky's The Limit 2026 GRID starter data (never copied into
this repo - point --data-dir at your own clone) and writes a single JSON
bundle that the VODless web app can load from the "Load GRID export" button:

  python3 scripts/export_grid_feed.py \
      --data-dir ../stl-hackathon-2026-grid-starter \
      --series 2748746 \
      --out app/data/grid-2748746.json

The output has the same schema as app/data/demo-feed.json (VODless
"grid-compatible/1.0"), so the same browser adapter reads both.

What is kept from each GRID envelope (everything else is dropped to keep the
bundle small):
  * series-started-game         -> map, bounds, team names, starting sides
  * game-started-round          -> round number, sides, score
  * round-ended-freezetime      -> post-buy loadoutValue/money per team,
                                   player inventory (Operator detection),
                                   character, position
  * player-used-ability         -> caster, agent, position, ability id
  * player-killed-player        -> killer/victim, weapon (weaponKills key),
                                   firstKill flag, roundTimeMs (time since
                                   the barriers dropped)
  * player-completed-plantBomb / -defuseBomb -> planter/defuser + position
  * team-won-round / team-won-game
  * ability supplement          -> cast position + aim view vector
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import pathlib
import subprocess
import sys

SCHEMA = "vodless.grid-compatible/1.0"

# weapon-ish inventory ids worth keeping (skip melee, shields, spike, abilities)
KEEP_ITEM = lambda item_id: item_id in (
    "operator", "odin", "vandal", "phantom", "spectre", "bulldog", "guardian",
    "outlaw", "marshal", "sheriff", "ghost", "classic", "shorty", "judge",
    "stinger", "frenzy", "bucky", "ares", "heavy-shields", "light-shields", "spike",
)


def open_jsonl(path: pathlib.Path):
    """Yield decoded JSON objects from .jsonl or .jsonl.zst (streaming)."""
    if path.suffix == ".zst":
        try:
            from compression import zstd  # Python 3.14+
            with zstd.open(str(path), "rt", encoding="utf-8") as f:
                for line in f:
                    if line.strip():
                        yield json.loads(line)
            return
        except ImportError:
            pass
        try:
            import zstandard  # type: ignore
            dctx = zstandard.ZstdDecompressor()
            with open(path, "rb") as fh:
                with dctx.stream_reader(fh) as reader:
                    text = io.TextIOWrapper(reader, encoding="utf-8")
                    for line in text:
                        if line.strip():
                            yield json.loads(line)
            return
        except ImportError:
            pass
        # last resort: zstd CLI
        proc = subprocess.Popen(["zstd", "-dc", str(path)], stdout=subprocess.PIPE, text=True, encoding="utf-8")
        assert proc.stdout is not None
        for line in proc.stdout:
            if line.strip():
                yield json.loads(line)
        proc.wait()
        return
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def parse_dt(s: str):
    try:
        return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return None


def slim_player_state(st: dict) -> dict:
    out = {
        "id": st.get("id"),
        "name": st.get("name"),
        "teamId": st.get("teamId"),
    }
    if st.get("side"):
        out["side"] = st["side"]
    ch = st.get("character")
    if isinstance(ch, dict):
        out["character"] = {"name": ch.get("name"), "id": ch.get("id")}
    # real GRID: position lives in state.game.position
    pos = st.get("position")
    if pos is None and isinstance(st.get("game"), dict):
        pos = st["game"].get("position")
    if isinstance(pos, dict) and "x" in pos and "y" in pos:
        out["position"] = {"x": round(float(pos["x"]), 1), "y": round(float(pos["y"]), 1)}
    return out


def game_id_of(event: dict):
    ssd = event.get("seriesStateDelta")
    if isinstance(ssd, dict):
        games = ssd.get("games")
        if isinstance(games, list) and games:
            return games[0].get("id")
    return None


def export_series(feed_path: pathlib.Path, supp_path: pathlib.Path | None, series_id: str | None):
    envelopes_out = []
    supplement = {}
    teams = {}
    series_meta = {"id": series_id, "date": None, "event": None, "format": None, "teams": [], "maps": []}
    event_no = 0

    round_no = {}       # game_id -> current round sequence number
    round_t0 = {}       # game_id -> datetime when barriers dropped
    game_ids_seen = []
    player_character = {}   # (game_id, player_id) -> agent name (from round snapshots)

    if supp_path is not None and supp_path.exists():
        for c in open_jsonl(supp_path):
            if not c.get("in_grid"):
                continue
            interp = c.get("interpolated") or {}
            pos = interp.get("position") or {}
            view = interp.get("view") or {}
            supplement[c.get("grid_event_id")] = {
                "grid_event_id": c.get("grid_event_id"),
                "ability": c.get("ability"),
                "slot": c.get("slot"),
                "in_grid": True,
                "quality": c.get("quality"),
                "position": {"x": round(float(pos.get("x", 0)), 1), "y": round(float(pos.get("y", 0)), 1),
                             "z": round(float(pos.get("z", 0)), 1)} if pos else None,
                "view": {"x": round(float(view.get("x", 0)), 5), "y": round(float(view.get("y", 0)), 5),
                         "z": round(float(view.get("z", 0)), 5)} if view else None,
            }

    last_ts = None
    for env in open_jsonl(feed_path):
        occurred = env.get("occurredAt")
        if occurred and series_meta["date"] is None:
            series_meta["date"] = occurred[:10]
        if env.get("seriesId") and series_id is None:
            series_id = env["seriesId"]
            series_meta["id"] = series_id
        out_events = []
        for e in env.get("events", []):
            etype = e.get("type", "")
            if "!" in etype or etype in ("grid-started-feed", "grid-ended-feed", "grid-sampled-feed",
                                         "player-damaged-player", "game-set-gameClock",
                                         "game-started-gameClock", "game-stopped-gameClock",
                                         "round-started-freezetime", "game-ended-round",
                                         "player-completed-beginDefuseBomb", "player-completed-stopDefuseBomb",
                                         "player-completed-reachDefuseBombCheckpoint", "player-completed-explodeBomb",
                                         "player-pickedUp-item", "player-dropped-item",
                                         "player-completed-captureUltimateOrb", "series-ended-game",
                                         "tournament-started-series", "tournament-ended-series", "series-ended-game"):
                continue

            full = e.get("includesFullState") and isinstance(e.get("seriesState"), dict)

            if etype == "series-started-game" and full:
                st = e["seriesState"]
                for t in st.get("teams", []):
                    teams[t.get("id")] = t.get("name")
                gid = (e.get("target") or {}).get("id") or e.get("actor", {}).get("id")
                game = next((g for g in st.get("games", []) if g.get("id") == gid), None)
                if game is None:
                    continue
                if gid not in game_ids_seen:
                    game_ids_seen.append(gid)
                    series_meta["maps"].append((game.get("map") or {}).get("name"))
                mp = game.get("map") or {}
                bounds = mp.get("bounds") or {}
                out_events.append({
                    "id": e.get("id"), "type": "series-started-game",
                    "actor": {"type": "game", "id": gid}, "action": "started",
                    "target": {"type": "series", "id": series_id},
                    "includesFullState": True,
                    "seriesState": {
                        "id": series_id,
                        "teams": [{"id": t.get("id"), "name": t.get("name")} for t in st.get("teams", [])],
                        "games": [{
                            "id": gid,
                            "map": {"name": mp.get("name"), "bounds": bounds},
                            "teams": [{"id": t.get("id"), "name": t.get("name"), "side": t.get("side")}
                                      for t in game.get("teams", [])],
                        }],
                    },
                })

            elif etype == "game-started-round" and full:
                st = e["seriesState"]
                want_gid = e.get("actor", {}).get("id")
                game = next((g for g in st.get("games", []) if g.get("id") == want_gid), None) or (st.get("games") or [{}])[-1]
                gid = game.get("id") or want_gid
                segs = game.get("segments") or []
                rseq = None
                for seg in segs:
                    if seg.get("type") == "round":
                        rseq = seg.get("sequenceNumber")
                if rseq is None:
                    rseq = round_no.get(gid, 0) + 1
                round_no[gid] = rseq
                mp = game.get("map") or {}
                out_events.append({
                    "id": e.get("id"), "type": "game-started-round",
                    "actor": {"type": "game", "id": gid}, "action": "started",
                    "target": {"type": "round", "id": f"round-{rseq}"},
                    "includesFullState": True,
                    "seriesState": {
                        "id": series_id,
                        "games": [{
                            "id": gid,
                            "map": {"name": mp.get("name"), "bounds": mp.get("bounds")},
                            "segments": [{"id": f"round-{rseq}", "type": "round", "sequenceNumber": rseq, "started": True}],
                            "teams": [{"id": t.get("id"), "name": t.get("name"), "side": t.get("side"),
                                       "score": t.get("score"), "money": t.get("money", 0),
                                       "loadoutValue": 0} for t in game.get("teams", [])],
                        }],
                    },
                })

            elif etype == "round-ended-freezetime" and full:
                st = e["seriesState"]
                want_gid = game_id_of(e) or (e.get("target") or {}).get("id")
                game = next((g for g in st.get("games", []) if g.get("id") == want_gid), None) or (st.get("games") or [{}])[-1]
                gid = game.get("id")
                rseq = round_no.get(gid)
                t0 = parse_dt(occurred)
                if t0 is not None:
                    round_t0[gid] = t0
                slim_teams = []
                for t in game.get("teams", []):
                    players = []
                    for p in t.get("players", []):
                        items = []
                        inv = p.get("inventory") or {}
                        for it in inv.get("items", []):
                            iid = it.get("id")
                            if iid and KEEP_ITEM(iid):
                                items.append({"id": iid})
                        pos = p.get("position") or {}
                        chname = (p.get("character") or {}).get("name")
                        if chname:
                            player_character[(gid, p.get("id"))] = chname
                        players.append({
                            "id": p.get("id"), "name": p.get("name"),
                            "character": (p.get("character") or {}),
                            "inventory": {"items": items},
                            "position": {"x": round(float(pos.get("x", 0)), 1), "y": round(float(pos.get("y", 0)), 1)},
                            "alive": bool(p.get("alive", True)),
                        })
                    slim_teams.append({
                        "id": t.get("id"), "name": t.get("name"), "side": t.get("side"),
                        "score": t.get("score"), "money": t.get("money", 0),
                        "loadoutValue": t.get("loadoutValue", 0), "players": players,
                    })
                out_events.append({
                    "id": e.get("id"), "type": "round-ended-freezetime",
                    "actor": {"type": "round", "id": f"round-{rseq}"}, "action": "ended",
                    "target": {"type": "game", "id": gid}, "includesFullState": True,
                    "seriesState": {"id": series_id, "games": [
                        {"id": gid, "segments": [{"id": f"round-{rseq}", "type": "round", "sequenceNumber": rseq}],
                         "teams": slim_teams}]},
                })

            elif etype == "player-used-ability":
                gid = game_id_of(e)
                actor = e.get("actor") or {}
                target = e.get("target") or {}
                ast = slim_player_state(actor.get("state") or {})
                if "character" not in ast and player_character.get((gid, actor.get("id"))):
                    ast["character"] = {"name": player_character[(gid, actor.get("id"))]}
                out_events.append({
                    "id": e.get("id"), "type": etype,
                    "actor": {"type": "player", "id": actor.get("id"), "state": ast},
                    "action": "used",
                    "target": {"type": "ability", "id": target.get("id"),
                               "state": {"id": target.get("id"), "name": target.get("id")}},
                    "includesFullState": False,
                    "_gameId": gid,
                })

            elif etype == "player-killed-player":
                gid = game_id_of(e)
                actor = e.get("actor") or {}
                target = e.get("target") or {}
                sd = actor.get("stateDelta") or {}
                gdelta = sd.get("game") or sd.get("round") or {}
                wk = gdelta.get("weaponKills") or {}
                weapon = next(iter(wk.keys()), None)
                t0 = round_t0.get(gid)
                t_kill = parse_dt(occurred)
                rt_ms = int((t_kill - t0).total_seconds() * 1000) if (t0 and t_kill) else None
                ast_k = slim_player_state(actor.get("state") or {})
                vst_k = slim_player_state((target.get("state") or {}))
                if "character" not in ast_k and player_character.get((gid, actor.get("id"))):
                    ast_k["character"] = {"name": player_character[(gid, actor.get("id"))]}
                if "character" not in vst_k and player_character.get((gid, target.get("id"))):
                    vst_k["character"] = {"name": player_character[(gid, target.get("id"))]}
                out_events.append({
                    "id": e.get("id"), "type": etype,
                    "actor": {"type": "player", "id": actor.get("id"),
                              "state": ast_k,
                              "stateDelta": {"game": {"weaponKills": {weapon: 1} if weapon else {},
                                                       "firstKill": bool(gdelta.get("firstKill")),
                                                       "roundTimeMs": rt_ms}}},
                    "action": "killed",
                    "target": {"type": "player", "id": target.get("id"),
                               "state": slim_player_state(target.get("state") or {})},
                    "includesFullState": False,
                    "_gameId": gid,
                })

            elif etype in ("player-completed-plantBomb", "player-completed-defuseBomb"):
                gid = game_id_of(e)
                actor = e.get("actor") or {}
                rseq = round_no.get(gid)
                out_events.append({
                    "id": e.get("id"), "type": etype,
                    "actor": {"type": "player", "id": actor.get("id"),
                              "state": slim_player_state(actor.get("state") or {})},
                    "action": "completed",
                    "target": {"type": "round", "id": f"round-{rseq}",
                               "state": {"id": f"round-{rseq}", "sequenceNumber": rseq}},
                    "includesFullState": False, "_gameId": gid,
                })

            elif etype == "team-won-round":
                gid = game_id_of(e)
                actor = e.get("actor") or {}
                winner_id = actor.get("id")
                win_type = None
                sdelta = actor.get("stateDelta") or {}
                if isinstance(sdelta.get("round"), dict):
                    win_type = sdelta["round"].get("winType")
                tgt = e.get("target") or {}
                tstate = tgt.get("state") or {}
                if win_type is None:
                    for tt in tstate.get("teams", []):
                        if tt.get("won"):
                            win_type = tt.get("winType")
                rseq = round_no.get(gid)
                out_events.append({
                    "id": e.get("id"), "type": etype,
                    "actor": {"type": "team", "id": winner_id,
                              "state": {"id": winner_id, "name": (actor.get("state") or {}).get("name")}},
                    "action": "won",
                    "target": {"type": "round", "id": f"round-{rseq}",
                               "state": {"id": f"round-{rseq}", "sequenceNumber": rseq, "winType": win_type}},
                    "includesFullState": False, "_gameId": gid,
                })

            elif etype == "team-won-game":
                gid = game_id_of(e) or (e.get("target") or {}).get("id")
                actor = e.get("actor") or {}
                out_events.append({
                    "id": e.get("id"), "type": etype,
                    "actor": {"type": "team", "id": actor.get("id"),
                              "state": {"id": actor.get("id"), "name": (actor.get("state") or {}).get("name")}},
                    "action": "won",
                    "target": {"type": "game", "id": gid},
                    "includesFullState": False, "_gameId": gid,
                })

        if out_events:
            event_no += len(out_events)
            envelopes_out.append({
                "id": env.get("id"), "occurredAt": occurred, "seriesId": series_id,
                "sequenceNumber": env.get("sequenceNumber"), "events": out_events,
            })
        last_ts = occurred

    series_meta["event"] = "GRID export"
    series_meta["format"] = "series"
    series_meta["teams"] = list(teams.keys())

    bundle = {
        "schema": SCHEMA,
        "source": "GRID_EXPORT",
        "sourceLabel": "GRID official esports data (Sky's The Limit 2026 starter feed) - local export, not redistributable",
        "generatedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        "series": [series_meta],
        "envelopes": envelopes_out,
        "supplement": list(supplement.values()),
    }
    return bundle


def main():
    ap = argparse.ArgumentParser(description="Export a GRID VALORANT series into a VODless feed bundle")
    ap.add_argument("--data-dir", help="Path to a clone of stl-hackathon-2026-grid-starter")
    ap.add_argument("--series", help="GRID series id, e.g. 2748746")
    ap.add_argument("--feed", help="Direct path to events_{id}_grid.jsonl[.zst]")
    ap.add_argument("--supplement", help="Direct path to ability supplement {id}.jsonl[.zst]")
    ap.add_argument("--out", required=True, help="Output bundle JSON path")
    args = ap.parse_args()

    if args.feed:
        feed_path = pathlib.Path(args.feed)
        supp_path = pathlib.Path(args.supplement) if args.supplement else None
    else:
        if not args.data_dir or not args.series:
            ap.error("provide --feed or both --data-dir and --series")
        dd = pathlib.Path(args.data_dir)
        feed_path = dd / "val" / f"events_{args.series}_grid.jsonl.zst"
        supp_path = dd / "val-ability-supplements" / f"{args.series}.jsonl.zst"

    bundle = export_series(feed_path, supp_path, args.series)
    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")
    games = sum(1 for e in bundle["envelopes"] for ev in e["events"] if ev["type"] == "series-started-game")
    rounds = sum(1 for e in bundle["envelopes"] for ev in e["events"] if ev["type"] == "team-won-round")
    print(f"wrote {out} ({out.stat().st_size/1024:.0f} KB) games={games} rounds={rounds} "
          f"envelopes={len(bundle['envelopes'])} supplement={len(bundle['supplement'])}")


if __name__ == "__main__":
    main()
