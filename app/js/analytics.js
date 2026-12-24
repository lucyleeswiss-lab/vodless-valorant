/**
 * VODless - analytics layer (pure functions over the adapter model)
 */
import { ABILITY_META, PLACEABLE_ABILITIES, abilityMeta, agentLabel } from './grid-adapter.js';

export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
export const fmtPct = (a, b) => `${pct(a, b).toFixed(0)}%`;

export function getScopeRounds(model, scope) {
  const map = scope.map || 'all';
  const side = scope.side || 'all';
  const teamId = String(scope.teamId);
  const out = [];
  for (const r of model.rounds) {
    const t = r.teams.find((x) => x.id === teamId);
    if (!t) continue;
    if (map !== 'all' && r.map !== map) continue;
    if (side !== 'all' && t.side !== side) continue;
    const opp = r.teams.find((x) => x.id !== teamId) || null;
    out.push({
      r, t, opp,
      won: r.winnerTeamId === teamId,
      isPistol: r.number === 1 || r.number === 13,
      fkTeamId: r.firstKill?.killerTeamId || null,
      fkFor: !!r.firstKill && r.firstKill.killerTeamId === teamId,
      fkAgainst: !!r.firstKill && r.firstKill.killerTeamId !== teamId,
    });
  }
  return out;
}

function heatCells(points, cellSize = 50) {
  const m = new Map();
  for (const p of points) {
    const cx = Math.floor(p.x / cellSize) * cellSize + cellSize / 2;
    const cy = Math.floor(p.y / cellSize) * cellSize + cellSize / 2;
    const k = `${cx}|${cy}`;
    m.set(k, (m.get(k) || 0) + 1);
  }
  return Array.from(m.entries()).map(([k, n]) => {
    const [cx, cy] = k.split('|').map(Number);
    return { cx, cy, n };
  });
}

// ---------------------------------------------------------------------------
// Utility placement analytics
// ---------------------------------------------------------------------------
export function utilityStats(scopeRounds, opts = {}) {
  const ability = opts.ability || 'all';
  const agent = opts.agent || 'all';
  const phase = opts.phase || 'all';
  const teamId = opts.teamId;

  const allCasts = [];
  let roundsWithPlaceable = 0;
  for (const s of scopeRounds) {
    let hasPlaceable = false;
    for (const c of s.r.casts) {
      if (c.teamId !== teamId) continue;
      allCasts.push({ ...c, roundUid: s.r.uid, map: s.r.map, roundNumber: s.r.number, teamSide: s.t.side, won: s.won });
      if (c.kind === 'placeable') hasPlaceable = true;
    }
    if (hasPlaceable) roundsWithPlaceable += 1;
  }

  // ability totals within the scope (per map + ability, ignores agent/phase filters)
  const abilityTotals = {};
  for (const c of allCasts) {
    const k = `${c.map}|${c.ability}`;
    if (!abilityTotals[k]) abilityTotals[k] = { casts: 0, rounds: new Set() };
    abilityTotals[k].casts += 1;
    abilityTotals[k].rounds.add(c.roundUid);
  }

  const kindFilter = ability === 'placeable' ? 'placeable' : null;
  const filtered = allCasts.filter((c) => {
    if (kindFilter) { if (c.kind !== kindFilter) return false; }
    else if (ability !== 'all' && c.ability !== ability) return false;
    if (agent !== 'all' && c.agent !== agent) return false;
    if (phase !== 'all' && c.phase !== phase) return false;
    return true;
  });

  // agent options (respects the ability filter only)
  const agentCounts = {};
  for (const c of allCasts) {
    if (kindFilter && c.kind !== kindFilter) continue;
    if (!kindFilter && ability !== 'all' && c.ability !== ability) continue;
    const k = c.agent || 'unknown';
    if (!agentCounts[k]) agentCounts[k] = { agent: k, casts: 0, abilities: {} };
    agentCounts[k].casts += 1;
    agentCounts[k].abilities[c.ability] = true;
  }
  const agents = Object.values(agentCounts).map((a) => ({ ...a, abilities: Object.keys(a.abilities) })).sort((a, b) => b.casts - a.casts);

  const placements = filtered.map((c) => ({
    x: c.x, y: c.y, castX: c.castX, castY: c.castY, ability: c.ability, abilityName: c.abilityName,
    kind: c.kind, agent: c.agent, playerId: c.playerId, playerName: c.playerName, side: c.side,
    callout: c.callout, calloutId: c.calloutId, site: c.site, role: c.role, timeMs: c.timeMs,
    phase: c.phase, inferred: c.inferred, roundUid: c.roundUid, map: c.map, won: c.won,
  }));

  const groups = new Map();
  for (const c of filtered) {
    const key = `${c.map}|${c.ability}|${c.calloutId || 'unmapped'}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key, map: c.map, ability: c.ability, abilityName: c.abilityName, agent: c.agent, kind: c.kind,
        callout: c.callout || 'Unmapped zone', calloutId: c.calloutId, site: c.site, role: c.role,
        count: 0, rounds: new Set(), sites: new Set(), sx: 0, sy: 0, agents: {}, players: {}, sides: {},
      };
      groups.set(key, g);
    }
    g.count += 1;
    g.rounds.add(c.roundUid);
    if (c.site) g.sites.add(c.site);
    g.sx += c.x; g.sy += c.y;
    g.agents[c.agent] = (g.agents[c.agent] || 0) + 1;
    g.players[c.playerName] = (g.players[c.playerName] || 0) + 1;
    g.sides[c.side] = (g.sides[c.side] || 0) + 1;
  }

  const hotspots = Array.from(groups.values()).map((g) => {
    const tot = abilityTotals[`${g.map}|${g.ability}`]?.casts || g.count;
    return {
      ...g,
      rounds: g.rounds.size,
      sites: Array.from(g.sites),
      shareAbility: pct(g.count, tot),
      shareAll: pct(g.count, filtered.length),
      x: g.sx / g.count, y: g.sy / g.count,
      agents: g.agents, players: g.players, sides: g.sides,
      color: null,
    };
  }).sort((a, b) => b.count - a.count);

  // aggregate callouts across abilities (filtered), per map
  const coMap = new Map();
  for (const c of filtered) {
    const k = `${c.map}|${c.calloutId || 'unmapped'}`;
    let g = coMap.get(k);
    if (!g) {
      g = { map: c.map, calloutId: c.calloutId, callout: c.callout || 'Unmapped zone', site: c.site, count: 0, rounds: new Set(), sx: 0, sy: 0, abilities: {} };
      coMap.set(k, g);
    }
    g.count += 1;
    g.rounds.add(c.roundUid);
    g.sx += c.x; g.sy += c.y;
    g.abilities[c.abilityName] = (g.abilities[c.abilityName] || 0) + 1;
  }
  const byCallout = Array.from(coMap.values()).map((g) => ({
    ...g, rounds: g.rounds.size, share: pct(g.count, filtered.length), x: g.sx / g.count, y: g.sy / g.count,
  })).sort((a, b) => b.count - a.count);

  const byAbility = Object.entries(abilityTotals).map(([k, v]) => {
    const [, ab] = k.split('|');
    return {
      ability: ab, abilityName: abilityMeta(ab).name, agent: abilityMeta(ab).agent, kind: abilityMeta(ab).kind,
      casts: v.casts, rounds: v.rounds.size, share: pct(v.casts, allCasts.length),
    };
  }).sort((a, b) => b.casts - a.casts);

  // per map totals (merge duplicate ability rows across maps)
  const abGlobal = {};
  for (const [k, v] of Object.entries(abilityTotals)) {
    const [, ab] = k.split('|');
    if (!abGlobal[ab]) abGlobal[ab] = { casts: 0, rounds: new Set() };
    abGlobal[ab].casts += v.casts;
    for (const r of v.rounds) abGlobal[ab].rounds.add(r);
  }
  const byAbilityGlobal = Object.entries(abGlobal).map(([ab, v]) => ({
    ability: ab, abilityName: abilityMeta(ab).name, agent: abilityMeta(ab).agent, kind: abilityMeta(ab).kind,
    casts: v.casts, rounds: v.rounds.size, share: pct(v.casts, allCasts.length),
  })).sort((a, b) => b.casts - a.casts);
  const abilityMapTotals = Object.entries(abilityTotals).map(([k, v]) => {
    const [map, ability] = k.split('|');
    return { map, ability, casts: v.casts, rounds: v.rounds.size };
  });

  const sides = { defense: 0, attack: 0 };
  for (const s of scopeRounds) if (s.t.side) sides[s.t.side] += 1;

  return {
    rounds: scopeRounds.length,
    roundsWithPlaceable,
    castsTotal: allCasts.length,
    castsFiltered: filtered.length,
    agents,
    placements,
    hotspots,
    byCallout,
    byAbility: byAbilityGlobal,
    abilityMapTotals,
    heat: heatCells(placements, 50),
    sides,
  };
}

// ---------------------------------------------------------------------------
// Operator profiler
// ---------------------------------------------------------------------------
export function operatorStats(scopeRounds, teamId) {
  const rounds = scopeRounds.length;
  let opRounds = 0, opFull = 0, fullRounds = 0, halfRounds = 0, opHalf = 0;
  const bySide = {
    defense: { rounds: 0, opRounds: 0, fullRounds: 0, opFull: 0 },
    attack: { rounds: 0, opRounds: 0, fullRounds: 0, opFull: 0 },
  };
  const holders = new Map();
  const setups = new Map();
  const roles = { forward: 0, anchor: 0, mid: 0, other: 0 };
  const timing = { early: 0, mid: 0, late: 0, none: 0 };
  const points = [];
  let opKills = 0, holderDeaths = 0, firstKills = 0, odinRounds = 0;

  for (const s of scopeRounds) {
    const { r, t } = s;
    if (t.tier === 'full') fullRounds += 1;
    if (t.tier === 'half') halfRounds += 1;
    const side = t.side;
    if (bySide[side]) {
      bySide[side].rounds += 1;
      if (t.tier === 'full') bySide[side].fullRounds += 1;
    }
    const op = r.op?.[teamId];
    if (op) {
      if (op.weapon === 'odin') odinRounds += 1;
      opRounds += 1;
      if (t.tier === 'full') { opFull += 1; if (bySide[side]) bySide[side].opFull += 1; }
      if (t.tier === 'half') opHalf += 1;
      if (bySide[side]) bySide[side].opRounds += 1;

      const h = holders.get(op.holderId) || { playerId: op.holderId, name: op.holderName, agent: op.agent, rounds: 0 };
      h.rounds += 1;
      holders.set(op.holderId, h);

      const ck = op.callout || 'Unmapped zone';
      const st = setups.get(ck) || { callout: ck, calloutId: op.calloutId || null, site: op.site || null, role: op.role || null, count: 0 };
      st.count += 1;
      setups.set(ck, st);

      if (op.role === 'main' || op.role === 'entry') roles.forward += 1;
      else if (op.role === 'site' || op.role === 'link') roles.anchor += 1;
      else if (op.role === 'mid') roles.mid += 1;
      else roles.other += 1;

      if (op.engagement) {
        if (op.engagement.timeMs <= 20000) timing.early += 1;
        else if (op.engagement.timeMs <= 40000) timing.mid += 1;
        else timing.late += 1;
      } else timing.none += 1;
      points.push({ x: op.x, y: op.y, holderId: op.holderId, holderName: op.holderName, site: op.site, role: op.role, callout: op.callout, weapon: op.weapon, roundUid: r.uid, won: s.won });
    }

    for (const k of r.kills) {
      const killedOp = r.op?.[k.killerTeamId];
      const victimOp = r.op?.[k.victimTeamId];
      if (killedOp && k.killerId === killedOp.holderId && k.isOperator) {
        opKills += 1;
        if (k.firstKill) firstKills += 1;
      }
      if (victimOp && k.victimId === victimOp.holderId) holderDeaths += 1;
    }
  }

  const holderList = Array.from(holders.values()).map((h) => ({ ...h, share: pct(h.rounds, opRounds) })).sort((a, b) => b.rounds - a.rounds);
  const setupList = Array.from(setups.values()).map((s) => ({ ...s, share: pct(s.count, opRounds) })).sort((a, b) => b.count - a.count);
  const knownRole = roles.forward + roles.anchor + roles.mid;
  const withTiming = timing.early + timing.mid + timing.late;

  return {
    rounds, opRounds, opRate: pct(opRounds, rounds),
    fullRounds, opFull, opFullRate: pct(opFull, fullRounds),
    halfRounds, opHalf, opHalfRate: pct(opHalf, halfRounds),
    bySide,
    holders: holderList,
    topHolder: holderList[0] || null,
    setups: setupList,
    roles,
    forwardShare: pct(roles.forward, knownRole || opRounds),
    anchorShare: pct(roles.anchor, knownRole || opRounds),
    midShare: pct(roles.mid, knownRole || opRounds),
    points,
    heat: heatCells(points, 50),
    timing: { ...timing, withTiming, earlyShare: pct(timing.early, withTiming), midShare: pct(timing.mid, withTiming), lateShare: pct(timing.late, withTiming) },
    duels: { opKills, holderDeaths, firstKills, kd: holderDeaths ? Math.round((opKills / holderDeaths) * 100) / 100 : opKills, odinRounds },
    hasGeometry: points.some((p) => p.role != null),
  };
}

// ---------------------------------------------------------------------------
// Economy, momentum & round flow
// ---------------------------------------------------------------------------
export function flowStats(model, scopeRounds, teamId) {
  const byGameNumber = new Map();
  for (const r of model.rounds) byGameNumber.set(`${r.gameId}#${r.number}`, r);

  let wins = 0;
  const bySide = { attack: { rounds: 0, wins: 0 }, defense: { rounds: 0, wins: 0 } };
  const tier = { pistol: { rounds: 0, wins: 0 }, full: { rounds: 0, wins: 0 }, half: { rounds: 0, wins: 0 }, eco: { rounds: 0, wins: 0 } };
  const fullVs = { eco: { rounds: 0, wins: 0 }, half: { rounds: 0, wins: 0 }, full: { rounds: 0, wins: 0 } };
  const throws = [], upsets = [];

  let fkForR = 0, fkForW = 0, fkAgR = 0, fkAgW = 0;
  let clutchAtt = 0, clutchW = 0, clutchConceded = 0;
  let afterWinR = 0, afterWinW = 0, afterLossR = 0, afterLossW = 0;

  const sites = {
    A: { atkAttempts: 0, atkWins: 0, defAttempts: 0, defHolds: 0 },
    B: { atkAttempts: 0, atkWins: 0, defAttempts: 0, defHolds: 0 },
  };
  let plantRounds = 0, attackRounds = 0, postPlantWins = 0;

  for (const s of scopeRounds) {
    const { r, t, opp, won } = s;
    if (won) wins += 1;
    if (bySide[t.side]) { bySide[t.side].rounds += 1; if (won) bySide[t.side].wins += 1; }
    if (tier[t.tier]) { tier[t.tier].rounds += 1; if (won) tier[t.tier].wins += 1; }

    if (t.tier === 'full' && opp && fullVs[opp.tier]) {
      fullVs[opp.tier].rounds += 1;
      if (won) fullVs[opp.tier].wins += 1;
    }
    if (opp && t.tier === 'full' && (opp.tier === 'eco' || opp.tier === 'half') && !won) {
      throws.push({ uid: r.uid, map: r.map, number: r.number, date: r.date, oppTier: opp.tier, ownLoadout: Math.round(t.perPlayerLoadout), oppLoadout: Math.round(opp.perPlayerLoadout) });
    }
    if (opp && (t.tier === 'eco' || t.tier === 'half') && opp.tier === 'full' && won) {
      upsets.push({ uid: r.uid, map: r.map, number: r.number, date: r.date, ownTier: t.tier, ownLoadout: Math.round(t.perPlayerLoadout), oppLoadout: Math.round(opp.perPlayerLoadout) });
    }

    if (s.fkFor) { fkForR += 1; if (won) fkForW += 1; }
    if (s.fkAgainst) { fkAgR += 1; if (won) fkAgW += 1; }

    if (r.clutch) {
      if (r.clutch.teamId === teamId) { clutchAtt += 1; if (r.clutch.won) clutchW += 1; }
      else if (r.clutch.won) clutchConceded += 1;
    }

    const prev = byGameNumber.get(`${r.gameId}#${r.number - 1}`);
    if (prev && prev.number >= 1) {
      const prevWon = prev.winnerTeamId === teamId;
      if (prevWon) { afterWinR += 1; if (won) afterWinW += 1; }
      else { afterLossR += 1; if (won) afterLossW += 1; }
    }

    if (t.side === 'attack') {
      attackRounds += 1;
      const ps = r.plant?.site;
      if (r.plant) plantRounds += 1;
      if (ps && sites[ps]) {
        sites[ps].atkAttempts += 1;
        if (won) { sites[ps].atkWins += 1; postPlantWins += 1; }
      }
    } else if (t.side === 'defense') {
      const ps = r.plant?.site;
      if (ps && sites[ps]) {
        sites[ps].defAttempts += 1;
        if (won) sites[ps].defHolds += 1;
      }
    }
  }

  // pistol snowball: rounds 2/14 (bonus) and 3/15 context
  const pistol = { rounds: 0, wins: 0, bonusRounds: 0, bonusWins: 0, breakRounds: 0, breakWins: 0, resetRounds: 0, resetWins: 0 };
  for (const s of scopeRounds) {
    const { r } = s;
    if (s.isPistol) { pistol.rounds += 1; if (s.won) pistol.wins += 1; continue; }
    if (r.number === 2 || r.number === 14) {
      const p = byGameNumber.get(`${r.gameId}#${r.number - 1}`);
      if (!p) continue;
      if (p.winnerTeamId === teamId) { pistol.bonusRounds += 1; if (s.won) pistol.bonusWins += 1; }
      else { pistol.breakRounds += 1; if (s.won) pistol.breakWins += 1; }
    }
    if (r.number === 3 || r.number === 15) {
      const p1 = byGameNumber.get(`${r.gameId}#${r.number - 2}`);
      if (p1 && p1.winnerTeamId !== teamId) {
        pistol.resetRounds += 1; if (s.won) pistol.resetWins += 1;
      }
    }
  }

  const sitesOut = {};
  for (const k of ['A', 'B']) {
    const v = sites[k];
    sitesOut[k] = {
      attack: { attempts: v.atkAttempts, wins: v.atkWins, rate: pct(v.atkWins, v.atkAttempts) },
      defense: { attempts: v.defAttempts, holds: v.defHolds, rate: pct(v.defHolds, v.defAttempts) },
    };
  }

  return {
    rounds: scopeRounds.length, wins, losses: scopeRounds.length - wins, winRate: pct(wins, scopeRounds.length),
    bySide: Object.fromEntries(Object.entries(bySide).map(([k, v]) => [k, { ...v, rate: pct(v.wins, v.rounds) }])),
    byTier: Object.fromEntries(Object.entries(tier).map(([k, v]) => [k, { ...v, rate: pct(v.wins, v.rounds) }])),
    fullVs: Object.fromEntries(Object.entries(fullVs).map(([k, v]) => [k, { ...v, rate: pct(v.wins, v.rounds) }])),
    throws, upsets,
    pistols: {
      ...pistol, rate: pct(pistol.wins, pistol.rounds),
      bonusRate: pct(pistol.bonusWins, pistol.bonusRounds), breakRate: pct(pistol.breakWins, pistol.breakRounds),
      resetRate: pct(pistol.resetWins, pistol.resetRounds),
    },
    sites: sitesOut,
    firstBlood: {
      forRounds: fkForR, forWins: fkForW, forRate: pct(fkForW, fkForR),
      againstRounds: fkAgR, againstWins: fkAgW, againstRate: pct(fkAgW, fkAgR),
      gap: pct(fkForW, fkForR) - pct(fkAgW, fkAgR),
    },
    clutch: { attempts: clutchAtt, wins: clutchW, rate: pct(clutchW, clutchAtt), conceded: clutchConceded },
    momentum: {
      afterWin: { rounds: afterWinR, wins: afterWinW, rate: pct(afterWinW, afterWinR) },
      afterLoss: { rounds: afterLossR, wins: afterLossW, rate: pct(afterLossW, afterLossR) },
    },
    plants: { attackRounds, plantRounds, plantRate: pct(plantRounds, attackRounds), postPlantWins, postPlantRate: pct(postPlantWins, plantRounds) },
  };
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
export function overviewStats(model, teamId) {
  const games = model.games.filter((g) => g.teams.some((t) => t.id === teamId));
  let gameWins = 0, gameLosses = 0;
  const mapRec = new Map();
  for (const g of games) {
    const won = g.winnerTeamId === teamId;
    if (won) gameWins += 1; else if (g.winnerTeamId) gameLosses += 1;
    const m = mapRec.get(g.map) || { map: g.map, games: 0, wins: 0, losses: 0 };
    m.games += 1;
    if (won) m.wins += 1; else if (g.winnerTeamId) m.losses += 1;
    mapRec.set(g.map, m);
  }
  const rounds = model.rounds.filter((r) => r.teams.some((t) => t.id === teamId));
  let atkR = 0, atkW = 0, defR = 0, defW = 0, pistolR = 0, pistolW = 0, opR = 0, fullR = 0, opFull = 0;
  for (const r of rounds) {
    const t = r.teams.find((x) => x.id === teamId);
    if (!t) continue;
    const won = r.winnerTeamId === teamId;
    if (t.side === 'attack') { atkR += 1; if (won) atkW += 1; } else { defR += 1; if (won) defW += 1; }
    if (r.number === 1 || r.number === 13) { pistolR += 1; if (won) pistolW += 1; }
    if (r.op?.[teamId]) opR += 1;
    if (t.tier === 'full') { fullR += 1; if (r.op?.[teamId]) opFull += 1; }
  }
  return {
    team: model.teams[teamId],
    series: model.seriesList.filter((s) => (s.teams || []).map(String).includes(teamId)).length,
    games: games.length, gameWins, gameLosses,
    mapRecords: Array.from(mapRec.values()).sort((a, b) => a.map.localeCompare(b.map)),
    rounds: rounds.length,
    attack: { rounds: atkR, wins: atkW, rate: pct(atkW, atkR) },
    defense: { rounds: defR, wins: defW, rate: pct(defW, defR) },
    pistol: { rounds: pistolR, wins: pistolW, rate: pct(pistolW, pistolR) },
    op: { rounds: opR, rate: pct(opR, rounds.length), fullRate: pct(opFull, fullR) },
    maps: model.maps,
  };
}
