/**
 * VODless - GRID-compatible feed adapter
 * ---------------------------------------------------------------------------
 * Converts a VODless "grid-compatible/1.0" bundle into the internal match
 * model used by the analytics + UI. The bundle is either:
 *
 *   - app/data/demo-feed.json        (DEMO_SYNTHETIC: seeded synthetic feed
 *                                     with the same event shapes as GRID), or
 *   - a JSON export written by scripts/export_grid_feed.py from the official
 *     GRID VALORANT feed + ability supplement (see DESIGN.md for the exact
 *     GRID field -> bundle field mapping).
 *
 * Event types consumed (GRID event type names):
 *   series-started-game, game-started-round, round-ended-freezetime,
 *   player-used-ability (joined with the ability supplement by event id),
 *   player-killed-player, player-completed-plantBomb,
 *   player-completed-defuseBomb, team-won-round, team-won-game
 */

// Ability metadata. `range` is the nominal cast distance (cm) used for the
// "inferred landing zone" projection (cast position + aim vector x range).
// GRID does not record where an ability lands, so this is an explicit
// inference, shown as such in the UI.
export const ABILITY_META = {
  // placeable utility (Category 1 priority)
  trapwire: { name: 'Trapwire', agent: 'cypher', range: 750, kind: 'placeable' },
  trademark: { name: 'Trademark', agent: 'chamber', range: 850, kind: 'placeable' },
  alarmbot: { name: 'Alarmbot', agent: 'killjoy', range: 900, kind: 'placeable' },
  nanoswarm: { name: 'Nanoswarm', agent: 'killjoy', range: 700, kind: 'placeable' },
  turret: { name: 'Turret', agent: 'killjoy', range: 800, kind: 'placeable' },
  'arc-rose': { name: 'Arc Rose', agent: 'vyse', range: 650, kind: 'placeable' },
  razorvine: { name: 'Razorvine', agent: 'vyse', range: 600, kind: 'placeable' },
  'steel-garden': { name: 'Steel Garden', agent: 'vyse', range: 600, kind: 'other' },
  'boom-bot': { name: 'Boom Bot', agent: 'raze', range: 700, kind: 'other' },
  'cyber-cage': { name: 'Cyber Cage', agent: 'cypher', range: 500, kind: 'smoke' },
  'dark-cover': { name: 'Dark Cover', agent: 'omen', range: 600, kind: 'smoke' },
  'poison-cloud': { name: 'Poison Cloud', agent: 'viper', range: 550, kind: 'smoke' },
  'toxic-screen': { name: 'Toxic Screen', agent: 'viper', range: 650, kind: 'smoke' },
  'sky-smoke': { name: 'Sky Smoke', agent: 'skye', range: 650, kind: 'smoke' },
  'recon-bolt': { name: 'Recon Bolt', agent: 'sova', range: 900, kind: 'recon' },
  'owl-drone': { name: 'Owl Drone', agent: 'sova', range: 800, kind: 'recon' },
  paranoia: { name: 'Paranoia', agent: 'omen', range: 600, kind: 'flash' },
  'fault-line': { name: 'Fault Line', agent: 'breach', range: 700, kind: 'flash' },
  aftershock: { name: 'Aftershock', agent: 'breach', range: 550, kind: 'flash' },
  shear: { name: 'Shear', agent: 'vyse', range: 500, kind: 'other' },
  'blast-pack': { name: 'Blast Pack', agent: 'jett', range: 300, kind: 'other' },
};

export const PLACEABLE_ABILITIES = Object.keys(ABILITY_META).filter((k) => ABILITY_META[k].kind === 'placeable');

export const AGENT_LABEL = {
  cypher: 'Cypher', chamber: 'Chamber', killjoy: 'Killjoy', vyse: 'Vyse', omen: 'Omen', sova: 'Sova',
  jett: 'Jett', viper: 'Viper', skye: 'Skye', raze: 'Raze', breach: 'Breach', fade: 'Fade', tejo: 'Tejo',
  deadlock: 'Deadlock', clove: 'Clove', brimstone: 'Brimstone', neon: 'Neon', sage: 'Sage', reyna: 'Reyna',
  phoenix: 'Phoenix', raze2: 'Raze', yoru: 'Yoru', astra: 'Astra', harbor: 'Harbor', iso: 'Iso', gekko: 'Gekko',
  waylay: 'Waylay', vyse2: 'Vyse',
};

export function titleCase(id) {
  if (!id) return 'Unknown';
  return String(id).split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
}

export function abilityMeta(id) {
  return ABILITY_META[id] || { name: titleCase(id), agent: null, range: 600, kind: 'other' };
}

export function agentLabel(name) {
  return AGENT_LABEL[name] || titleCase(name);
}

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function normPoint(pos, bounds) {
  const minX = num(bounds?.min?.x, 0);
  const minY = num(bounds?.min?.y, 0);
  const maxX = num(bounds?.max?.x, 10000);
  const maxY = num(bounds?.max?.y, 10000);
  const w = maxX - minX || 1;
  const h = maxY - minY || 1;
  return { x: ((num(pos?.x) - minX) / w) * 1000, y: ((num(pos?.y) - minY) / h) * 1000 };
}

function pointInRect(x, y, r) {
  return x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
}

export function makeCalloutResolver(geometry) {
  const maps = geometry?.maps || {};
  // Normalized 0-1000 grid split into 5x5 sectors (A1..E5) for maps without a calibrated schematic.
  const sector = (x, y) => {
    const col = 'ABCDE'[Math.max(0, Math.min(4, Math.floor(x / 200)))];
    const row = 1 + Math.max(0, Math.min(4, Math.floor(y / 200)));
    return { id: `sec-${col}${row}`, name: `Sector ${col}${row}`, role: 'zone', site: null };
  };
  return function resolve(mapName, x, y) {
    if (x == null || y == null) return null;
    const m = maps[String(mapName || '').toLowerCase()];
    if (!m) return sector(x, y);
    for (const c of m.callouts) {
      if (pointInRect(x, y, c.rect)) {
        return { id: c.id, name: c.name, role: c.role, site: c.site };
      }
    }
    return sector(x, y);
  };
}

export function hasGeometry(geometry, mapName) {
  return !!(geometry?.maps || {})[String(mapName || '').toLowerCase()];
}

function classifyTier(roundNumber, perPlayerLoadout) {
  if (roundNumber === 1 || roundNumber === 13) return 'pistol';
  if (perPlayerLoadout >= 3300) return 'full';
  if (perPlayerLoadout >= 1800) return 'half';
  return 'eco';
}

const OP_ITEMS = new Set(['operator', 'odin']);

/**
 * @param {object} bundle    VODless grid-compatible bundle
 * @param {object} geometry  app/data/map-geometry.json
 * @returns {object} model
 */
export function buildModel(bundle, geometry) {
  const resolveCallout = makeCalloutResolver(geometry);
  const isDemo = bundle.source === 'DEMO_SYNTHETIC';

  const model = {
    schema: bundle.schema,
    source: bundle.source,
    sourceLabel: bundle.sourceLabel || '',
    isDemo,
    generatedAt: bundle.generatedAt,
    teams: {},          // id -> {id, name, role, players: []}
    teamList: [],
    players: {},        // id -> {id, name, teamId, agent}
    seriesList: bundle.series ? bundle.series.map((s) => ({ ...s })) : [],
    seriesMap: {},
    games: [],
    gameMap: {},
    rounds: [],
    geometry,
    maps: [],
    dateRange: null,
    _warnings: [],
  };

  for (const t of bundle.teams || []) {
    const team = {
      id: String(t.id), name: t.name || String(t.id), role: t.role || 'team',
      players: (t.players || []).map((p) => ({ id: String(p.id), name: p.name, agent: p.character?.name || p.agent || null })),
    };
    model.teams[team.id] = team;
    model.teamList.push(team);
    for (const p of team.players) model.players[p.id] = { id: p.id, name: p.name, teamId: team.id, agent: p.agent };
  }
  for (const s of model.seriesList) model.seriesMap[String(s.id)] = s;

  const ensureTeam = (id, name) => {
    const tid = String(id);
    if (!model.teams[tid]) {
      const team = { id: tid, name: name || tid, role: 'team', players: [] };
      model.teams[tid] = team;
      model.teamList.push(team);
    } else if (name && (!model.teams[tid].name || model.teams[tid].name === tid)) {
      model.teams[tid].name = name;
    }
    return model.teams[tid];
  };
  const ensurePlayer = (id, name, teamId, agent) => {
    const pid = String(id);
    let p = model.players[pid];
    if (!p) {
      p = { id: pid, name: name || pid, teamId: teamId != null ? String(teamId) : null, agent: agent || null };
      model.players[pid] = p;
    } else {
      if (name && p.name === p.id) p.name = name;
      if (agent && !p.agent) p.agent = agent;
      if (teamId != null && p.teamId == null) p.teamId = String(teamId);
    }
    if (p.teamId && model.teams[p.teamId]) {
      const team = model.teams[p.teamId];
      if (!team.players.some((x) => x.id === pid)) team.players.push({ id: pid, name: p.name, agent: p.agent });
    }
    return p;
  };
  const ensureSeries = (id) => {
    const sid = String(id);
    if (!model.seriesMap[sid]) {
      const s = { id: sid, date: null, event: null, format: null, teams: [], maps: [] };
      model.seriesMap[sid] = s;
      model.seriesList.push(s);
    }
    return model.seriesMap[sid];
  };
  const ensureGame = (id, seriesId, mapName, bounds) => {
    const gid = String(id);
    let g = model.gameMap[gid];
    if (!g) {
      g = {
        id: gid, seriesId: String(seriesId || ''), map: String(mapName || '').toLowerCase(),
        bounds: bounds || null, teams: [], winnerTeamId: null, rounds: [],
      };
      model.gameMap[gid] = g;
      model.games.push(g);
    }
    if (mapName && !g.map) g.map = String(mapName).toLowerCase();
    if (bounds) g.bounds = bounds;
    return g;
  };

  // supplement join table
  const supp = {};
  for (const c of bundle.supplement || []) {
    if (c && c.grid_event_id) supp[c.grid_event_id] = c;
  }

  const activeRoundBySeries = {}; // seriesId -> round (last started, until team-won-round)
  const roundByGameNumber = {};   // gameId + '#' + roundNo -> round

  const finalizeRound = (round) => {
    // kills sorted by time in round
    round.kills.sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));
    round.firstKill = round.kills[0] || null;

    // operator engagement
    for (const team of round.teams) {
      const op = round.op[team.id];
      if (!op) continue;
      const k = round.kills.find((x) => x.killerId === op.holderId || x.victimId === op.holderId);
      if (k) op.engagement = { type: k.killerId === op.holderId ? 'kill' : 'death', timeMs: k.timeMs ?? 0, weapon: k.weapon };
    }

    // clutch detection: first time a team is left 1 alive vs 2+
    const alive = {};
    for (const t of round.teams) alive[t.id] = 5;
    round.clutch = null;
    for (const k of round.kills) {
      if (alive[k.victimTeamId] != null) alive[k.victimTeamId] -= 1;
      if (round.clutch) continue;
      for (const t of round.teams) {
        const opp = round.teams.find((x) => x.id !== t.id);
        if (!opp) continue;
        if (alive[t.id] === 1 && alive[opp.id] >= 2) {
          round.clutch = { teamId: t.id, won: round.winnerTeamId === t.id, situation: `1v${alive[opp.id]}` };
        }
      }
    }
    delete round._active;
  };

  const envelopes = bundle.envelopes || [];
  for (const env of envelopes) {
    const occurredAt = env.occurredAt;
    const tStamp = occurredAt ? Date.parse(occurredAt) : NaN;
    const seriesId = String(env.seriesId ?? '');
    for (const e of env.events || []) {
      const type = e.type;

      if (type === 'series-started-game') {
        const series = ensureSeries(seriesId || e.seriesState?.id);
        const st = e.seriesState;
        if (st && Array.isArray(st.teams)) {
          for (const t of st.teams) ensureTeam(t.id, t.name);
          for (const t of st.teams) {
            if (t.id && !series.teams.includes(String(t.id))) series.teams.push(String(t.id));
          }
        }
        if (st && Array.isArray(st.games)) {
          for (const g of st.games) {
            const game = ensureGame(g.id, series.id, g.map?.name, g.map?.bounds);
            for (const t of g.teams || []) {
              ensureTeam(t.id, t.name);
              if (!game.teams.some((x) => x.id === String(t.id))) {
                game.teams.push({ id: String(t.id), name: t.name || String(t.id), side: t.side && t.side !== 'none' ? t.side : null });
              }
            }
            if (g.map?.name && !series.maps.includes(String(g.map.name).toLowerCase())) series.maps.push(String(g.map.name).toLowerCase());
          }
        }
        if (!series.date && occurredAt) series.date = occurredAt.slice(0, 10);
      }

      else if (type === 'game-started-round') {
        const g = (e.seriesState?.games || [])[0];
        if (!g) continue;
        const game = ensureGame(g.id, seriesId, g.map?.name, g.map?.bounds);
        let rseq = null;
        for (const seg of g.segments || []) if (seg.type === 'round') rseq = seg.sequenceNumber;
        if (rseq == null) rseq = 1;
        const teams = (g.teams || []).map((t) => ({ id: String(t.id), name: t.name || model.teams[String(t.id)]?.name || String(t.id), side: t.side, score: num(t.score), money: num(t.money), loadoutValue: 0 }));
        const round = {
          uid: `${game.id}#r${rseq}`, gameId: game.id, seriesId: game.seriesId, map: game.map, bounds: game.bounds,
          number: rseq, date: occurredAt ? occurredAt.slice(0, 10) : null,
          teams: teams.map((t) => ({ ...t, tier: null, perPlayerLoadout: 0, playerCount: 5 })),
          winnerTeamId: null, winType: null, kills: [], casts: [], plant: null, defuse: null,
          op: {}, firstKill: null, clutch: null, freezeEndedAt: null, startedAt: tStamp, _active: true,
        };
        game.rounds.push(round);
        roundByGameNumber[`${game.id}#${rseq}`] = round;
        activeRoundBySeries[game.seriesId || seriesId] = round;
      }

      else if (type === 'round-ended-freezetime') {
        const g = (e.seriesState?.games || [])[0];
        if (!g) continue;
        const game = ensureGame(g.id, seriesId, g.map?.name, g.map?.bounds);
        let round = activeRoundBySeries[game.seriesId || seriesId] || activeRoundBySeries[seriesId];
        if (!round || round.gameId !== game.id) {
          // fall back: match by round number from segments
          let rseq = null;
          for (const seg of g.segments || []) if (seg.type === 'round') rseq = seg.sequenceNumber;
          round = roundByGameNumber[`${game.id}#${rseq}`] || null;
          if (round) activeRoundBySeries[game.seriesId || seriesId] = round;
        }
        if (!round) continue;
        round.freezeEndedAt = Number.isFinite(tStamp) ? tStamp : round.freezeEndedAt;
        for (const t of g.teams || []) {
          const tid = String(t.id);
          let team = round.teams.find((x) => x.id === tid);
          if (!team) {
            team = { id: tid, name: t.name || tid, side: t.side, score: num(t.score), money: num(t.money), loadoutValue: 0, tier: null, perPlayerLoadout: 0, playerCount: 5 };
            round.teams.push(team);
          }
          if (t.side && t.side !== 'none') team.side = t.side;
          const players = t.players || [];
          const nPlayers = players.length || 5;
          team.playerCount = nPlayers;
          team.money = num(t.money);
          team.loadoutValue = num(t.loadoutValue);
          team.perPlayerLoadout = team.loadoutValue / nPlayers;
          team.tier = classifyTier(round.number, team.perPlayerLoadout);
          for (const p of players) {
            const pid = String(p.id);
            const agent = p.character?.name || null;
            ensurePlayer(pid, p.name, tid, agent);
            const items = (p.inventory?.items || []).map((it) => (typeof it === 'string' ? it : it.id));
            const opItem = items.find((i) => OP_ITEMS.has(i));
            if (opItem) {
              const nrm = normPoint(p.position, round.bounds);
              round.op[tid] = {
                holderId: pid, holderName: p.name || model.players[pid]?.name || pid, agent,
                weapon: opItem, x: nrm.x, y: nrm.y,
                ...(resolveCallout(round.map, nrm.x, nrm.y) || { id: null, name: null, role: null, site: null }),
              };
              round.op[tid].calloutId = round.op[tid].id; round.op[tid].callout = round.op[tid].name;
              delete round.op[tid].id; delete round.op[tid].name;
            }
          }
        }
      }

      else if (type === 'player-used-ability') {
        const round = activeRoundBySeries[seriesId];
        if (!round) continue;
        const st = e.actor?.state || {};
        const pid = String(e.actor?.id ?? st.id);
        const abId = e.target?.id || e.target?.state?.name || e.target?.state?.id;
        const meta = abilityMeta(abId);
        const agent = st.character?.name || model.players[pid]?.agent || meta.agent;
        const teamId = st.teamId != null ? String(st.teamId) : model.players[pid]?.teamId;
        if (!teamId) continue;
        ensurePlayer(pid, st.name, teamId, agent);
        const castN = normPoint(st.position, round.bounds);
        const s = supp[e.id];
        let landN = castN;
        let inferred = false;
        if (s && s.position && s.view) {
          const castRaw = { x: num(s.position.x), y: num(s.position.y) };
          const vx = num(s.view.x), vy = num(s.view.y);
          const len = Math.hypot(vx, vy) || 1;
          const landingRaw = { x: castRaw.x + (vx / len) * meta.range, y: castRaw.y + (vy / len) * meta.range };
          landN = normPoint(landingRaw, round.bounds);
          inferred = true;
        }
        const co = resolveCallout(round.map, landN.x, landN.y);
        const timeMs = round.freezeEndedAt ? Math.max(0, tStamp - round.freezeEndedAt) : (Number.isFinite(tStamp) ? 0 : null);
        round.casts.push({
          eventId: e.id, playerId: pid, playerName: st.name || model.players[pid]?.name || pid,
          teamId, side: st.side || round.teams.find((x) => x.id === teamId)?.side || null,
          agent: agent || meta.agent, ability: abId, kind: meta.kind, abilityName: meta.name,
          x: landN.x, y: landN.y, castX: castN.x, castY: castN.y,
          calloutId: co?.id || null, callout: co?.name || 'Unmapped zone', site: co?.site || null, role: co?.role || null,
          timeMs, inferred, quality: s?.quality || null,
          phase: timeMs != null && timeMs <= 6000 ? 'setup' : 'in-round',
        });
      }

      else if (type === 'player-killed-player') {
        const round = activeRoundBySeries[seriesId];
        if (!round) continue;
        const a = e.actor || {}, tg = e.target || {};
        const ast = a.state || {}, tst = tg.state || {};
        const kdelta = a.stateDelta?.game || a.stateDelta?.round || {};
        const weapon = Object.keys(kdelta.weaponKills || {})[0] || null;
        const kTeam = ast.teamId != null ? String(ast.teamId) : null;
        const vTeam = tst.teamId != null ? String(tst.teamId) : null;
        if (!kTeam || !vTeam || kTeam === vTeam) continue;
        ensurePlayer(String(a.id ?? ast.id), ast.name, kTeam, ast.character?.name);
        ensurePlayer(String(tg.id ?? tst.id), tst.name, vTeam, tst.character?.name);
        const kp = normPoint(ast.position, round.bounds);
        const vp = normPoint(tst.position, round.bounds);
        const rt = kdelta.roundTimeMs;
        const timeMs = Number.isFinite(rt) && rt != null ? rt : (round.freezeEndedAt && Number.isFinite(tStamp) ? Math.max(0, tStamp - round.freezeEndedAt) : 0);
        round.kills.push({
          killerId: String(a.id ?? ast.id), killerName: ast.name || '', killerTeamId: kTeam, killerAgent: ast.character?.name || null,
          victimId: String(tg.id ?? tst.id), victimName: tst.name || '', victimTeamId: vTeam,
          weapon, isOperator: weapon === 'operator' || weapon === 'odin',
          firstKill: !!kdelta.firstKill, timeMs,
          killerX: kp.x, killerY: kp.y, victimX: vp.x, victimY: vp.y,
        });
      }

      else if (type === 'player-completed-plantBomb' || type === 'player-completed-defuseBomb') {
        const round = activeRoundBySeries[seriesId];
        if (!round) continue;
        const st = e.actor?.state || {};
        const teamId = st.teamId != null ? String(st.teamId) : null;
        const p = normPoint(st.position, round.bounds);
        const co = resolveCallout(round.map, p.x, p.y);
        const rec = {
          teamId, playerId: String(e.actor?.id ?? st.id), playerName: st.name || '',
          x: p.x, y: p.y, callout: co?.name || null, calloutId: co?.id || null, site: co?.site || null,
          timeMs: round.freezeEndedAt && Number.isFinite(tStamp) ? Math.max(0, tStamp - round.freezeEndedAt) : null,
        };
        if (type === 'player-completed-plantBomb') round.plant = rec; else round.defuse = rec;
      }

      else if (type === 'team-won-round') {
        const round = activeRoundBySeries[seriesId];
        if (!round) continue;
        round.winnerTeamId = String(e.actor?.id ?? '');
        round.winType = e.target?.state?.winType || null;
        if (!round.winType) {
          const tlist = e.target?.state?.teams || [];
          const w = tlist.find((x) => x.won);
          round.winType = w?.winType || null;
        }
        // final fields on teams
        for (const team of round.teams) {
          if (team.tier == null) team.tier = classifyTier(round.number, team.perPlayerLoadout);
        }
        finalizeRound(round);
        model.rounds.push(round);
        delete activeRoundBySeries[seriesId];
      }

      else if (type === 'team-won-game') {
        const gid = String(e.target?.id || e._gameId || '');
        const g = model.gameMap[gid];
        if (g) g.winnerTeamId = String(e.actor?.id ?? '');
        else if (e._gameId && model.gameMap[String(e._gameId)]) model.gameMap[String(e._gameId)].winnerTeamId = String(e.actor?.id ?? '');
      }
    }
  }

  // maps / coverage
  model.maps = Array.from(new Set(model.games.map((g) => g.map))).sort();
  const dates = model.rounds.map((r) => r.date).filter(Boolean).sort();
  model.dateRange = dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null;
  model.coverage = {
    series: model.seriesList.length,
    games: model.games.length,
    rounds: model.rounds.length,
    maps: model.maps,
    dateRange: model.dateRange,
  };
  // team ordering: self first then opponents (demo order preserved from bundle)
  model.selfTeam = model.teamList.find((t) => t.role === 'self') || null;
  model.opponents = model.teamList.filter((t) => t.role !== 'self');
  return model;
}

export { normPoint, classifyTier };
