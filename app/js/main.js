/**
 * VODless - app controller (vanilla ES modules, no build step)
 */
import { buildModel, abilityMeta, agentLabel, PLACEABLE_ABILITIES, titleCase } from './grid-adapter.js';
import { getScopeRounds, utilityStats, operatorStats, flowStats, overviewStats, pct } from './analytics.js';
import { generateReads, CONFIDENCE } from './insights.js';
import { buildBrief } from './brief.js';
import { heatmapSVG, donutSVG, barListHTML, sparkStrip, pctBar, abilityColor } from './charts.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rate = (v) => `${Number(v || 0).toFixed(0)}%`;
const mapTitle = (m) => state.model?.geometry?.maps?.[m]?.name || titleCase(m || '');
const TAB_LABEL = { overview: 'Read Board', utility: 'Utility Map', operator: 'Operator Profiler', flow: 'Economy & Flow', brief: 'Scouting Brief' };
const TIER_LABEL = { full: 'Full buy', half: 'Half / force', eco: 'Eco / save', pistol: 'Pistol' };
const TIER_COLOR = { full: '#e3a13b', half: '#4fb3b0', eco: '#7f93a8', pistol: '#b28bd9' };
const HOLDER_COLORS = ['#e3a13b', '#4fb3b0', '#b28bd9', '#6fbf8b', '#d46f8c', '#7f9cc4'];

const state = {
  model: null, geometry: null, bundle: null, demoBundle: null,
  tab: 'overview',
  teamId: null, map: 'all', side: 'all',
  utility: { ability: 'placeable', agent: 'all', phase: 'all', mode: 'both', selectedKey: null },
  operator: { holder: 'all' },
  notes: '',
  reads: [],
};

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

async function init() {
  bindStatic();
  try {
    const [demo, geo] = await Promise.all([fetchJSON('data/demo-feed.json'), fetchJSON('data/map-geometry.json')]);
    state.geometry = geo;
    state.demoBundle = demo;
    loadBundle(demo);
  } catch (err) {
    $('#view').innerHTML = `<div class="card"><h3>Could not load data</h3><p class="muted">${esc(err.message)}. Serve this folder over HTTP (e.g. <span class="mono">python3 -m http.server</span>) and reload.</p></div>`;
  }
}

function loadBundle(bundle) {
  state.bundle = bundle;
  state.model = buildModel(bundle, state.geometry);
  const m = state.model;
  let teamId = null;
  if (m.isDemo) {
    teamId = m.teamList.find((t) => t.role === 'opponent')?.id || m.teamList[0]?.id;
  } else {
    const c9 = m.teamList.find((t) => /cloud9/i.test(t.name));
    teamId = m.teamList.find((t) => t.id !== c9?.id && m.rounds.some((r) => r.teams.some((x) => x.id === t.id)))?.id || m.teamList[0]?.id;
  }
  state.teamId = teamId;
  state.map = 'all';
  state.side = 'all';
  state.tab = 'overview';
  state.utility = { ability: 'placeable', agent: 'all', phase: 'all', mode: 'both', selectedKey: null };
  state.operator = { holder: 'all' };
  state.notes = localStorage.getItem(`vodless.notes.${teamId}`) || '';
  $('#sourceBadge').textContent = m.isDemo ? 'DEMO DATA · SYNTHETIC' : 'GRID EXPORT · LOCAL';
  $('#sourceBadge').classList.toggle('live', !m.isDemo);
  $('#sourceNote').textContent = m.isDemo
    ? 'Demo bundle — seeded synthetic match data using GRID-compatible event shapes.'
    : `GRID export — series ${m.seriesList.map((s) => s.id).join(', ')} · read locally from file.`;
  $('#demoBtn').hidden = m.isDemo;
  populateControls();
  refreshReads();
  renderAll();
}

function populateControls() {
  const m = state.model;
  const teamSel = $('#teamSelect');
  teamSel.innerHTML = m.teamList.map((t) => {
    const self = t.role === 'self' || /cloud9/i.test(t.name);
    const rounds = m.rounds.filter((r) => r.teams.some((x) => x.id === t.id)).length;
    return `<option value="${esc(t.id)}"${t.id === state.teamId ? ' selected' : ''}>${esc(t.name)}${self ? ' (self-scout)' : ''} · ${rounds}R</option>`;
  }).join('');
  const mapSel = $('#mapSelect');
  mapSel.innerHTML = `<option value="all">All maps</option>` + m.maps.map((mp) => `<option value="${esc(mp)}"${mp === state.map ? ' selected' : ''}>${esc(mapTitle(mp))}</option>`).join('');
  $('#sideSelect').value = state.side;
}

function refreshReads() {
  state.reads = generateReads(state.model, { teamId: state.teamId, map: state.map, side: state.side });
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------
function kpi(label, value, sub, cls = '') {
  return `<div class="kpi ${cls}"><div class="k-label">${esc(label)}</div><div class="k-value">${esc(value)}</div><div class="k-sub">${esc(sub || '')}</div></div>`;
}

function readCard(r, i, { actions = true } = {}) {
  const c = CONFIDENCE[r.confidence] || { label: r.confidence, cls: '' };
  return `<div class="read" data-read="${esc(r.id)}">
    <div class="read-top">
      <span class="read-rank">${i + 1}</span>
      <span class="read-title">${esc(r.title)}</span>
      <span class="conf ${c.cls}">${c.label}</span>
      <span class="read-n">n=${r.sample || 0}</span>
    </div>
    <p class="read-statement">${esc(r.statement)}</p>
    <ul class="read-evidence">${(r.evidence || []).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
    <div class="read-counter"><b>Counter</b>${esc(r.counter)}</div>
    ${actions ? `<div class="read-actions no-print"><button class="link-btn" data-act="open-read" data-id="${esc(r.id)}">Open ${esc(TAB_LABEL[r.tab] || r.tab)} →</button></div>` : ''}
  </div>`;
}

function demoNote() {
  const m = state.model;
  if (m.isDemo) {
    return `<div class="note-box" style="margin-bottom:14px"><b>DEMO / SYNTHETIC DATA</b> — every round below is generated (seed 20261224) with GRID-compatible event shapes so the tool is fully explorable without the licensed feed. Numbers are illustrative, not real match results. Load a GRID export (.json) from the sidebar to run the same analysis on real GRID feeds.</div>`;
  }
  const uncal = m.maps.filter((mp) => !m.geometry?.maps?.[mp]);
  return `<div class="note-box" style="margin-bottom:14px;border-color:rgba(79,179,176,.3);background:rgba(79,179,176,.07);color:#bfe3e1"><b>GRID EXPORT (local)</b> — series ${esc(m.seriesList.map((s) => s.id).join(', '))}. ${uncal.length ? `Callout schematic is not calibrated for ${esc(uncal.map(mapTitle).join(', '))}, so positions are plotted on a normalized coordinate board.` : ''}</div>`;
}

function heatOf(points, size = 50) {
  const m = new Map();
  for (const p of points) {
    const cx = Math.floor(p.x / size) * size + size / 2;
    const cy = Math.floor(p.y / size) * size + size / 2;
    const k = `${cx}|${cy}`;
    m.set(k, (m.get(k) || 0) + 1);
  }
  return Array.from(m.entries()).map(([k, n]) => { const [cx, cy] = k.split('|').map(Number); return { cx, cy, n }; });
}

function counterFor(ability, callout) {
  const r = state.reads.find((x) => x.category === 'utility' && x.highlight?.ability === ability && (!callout || x.highlight?.calloutId === callout || true));
  if (r && r.highlight?.ability === ability) return r.counter;
  // generic fallback
  return `Pre-clear ${callout || 'the spot'} with utility before committing bodies, and note the timing window the setup is built around.`;
}

// ---------------------------------------------------------------------------
// Render router
// ---------------------------------------------------------------------------
function renderAll() {
  const m = state.model;
  if (!m) return;
  const teamId = state.teamId;
  const scopeRounds = getScopeRounds(m, { teamId, map: state.map, side: state.side });
  let placeableCasts = 0, opRounds = 0;
  for (const s of scopeRounds) {
    for (const c of s.r.casts) if (c.teamId === teamId && c.kind === 'placeable') placeableCasts += 1;
    if (s.r.op?.[teamId]) opRounds += 1;
  }
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  $('#navCount-overview').textContent = state.reads.length;
  $('#navCount-utility').textContent = placeableCasts;
  $('#navCount-operator').textContent = opRounds;
  $('#navCount-flow').textContent = scopeRounds.length;
  $('#navCount-brief').textContent = state.reads.length;

  const c = m.coverage;
  $('#covSeries').textContent = c.series;
  $('#covGames').textContent = c.games;
  $('#covRounds').textContent = c.rounds;
  $('#covMaps').textContent = c.maps.length;
  $('#covDates').textContent = c.dateRange ? `${c.dateRange.from.slice(5)} → ${c.dateRange.to.slice(5)}` : '–';

  const view = $('#view');
  if (state.tab === 'overview') view.innerHTML = renderOverview();
  else if (state.tab === 'utility') view.innerHTML = renderUtility();
  else if (state.tab === 'operator') view.innerHTML = renderOperator();
  else if (state.tab === 'flow') view.innerHTML = renderFlow();
  else view.innerHTML = renderBrief();
  view.scrollTop = 0;
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function renderOverview() {
  const m = state.model;
  const team = m.teams[state.teamId];
  const ov = overviewStats(m, state.teamId);
  const reads = state.reads;
  const top = reads.slice(0, 5);
  const isSelf = team.role === 'self' || /cloud9/i.test(team.name);
  const mapL = state.map === 'all' ? 'All maps' : mapTitle(state.map);
  const sideL = state.side === 'all' ? 'Both sides' : (state.side === 'defense' ? 'Defense only' : 'Attack only');
  const topConf = top[0] ? (CONFIDENCE[top[0].confidence] || {}).label : '–';

  const sideBars = barListHTML([
    { label: 'Attack win rate', value: ov.attack.rate, sub: `${ov.attack.wins}/${ov.attack.rounds}`, color: '#e3a13b' },
    { label: 'Defense win rate', value: ov.defense.rate, sub: `${ov.defense.wins}/${ov.defense.rounds}`, color: '#4fb3b0' },
    { label: 'Pistol win rate', value: ov.pistol.rate, sub: `${ov.pistol.wins}/${ov.pistol.rounds}`, color: '#b28bd9' },
    { label: 'Operator buy rate', value: ov.op.rate, sub: `${ov.op.rounds}/${ov.rounds} rounds`, color: '#7f9cc4' },
  ], { max: 100, fmt: (v) => `${v.toFixed(0)}%` });

  const mapRows = ov.mapRecords.map((r) => `<tr><td><b>${esc(mapTitle(r.map))}</b></td><td class="r num">${r.games}</td><td class="r num">${r.wins}–${r.losses}</td><td>${pctBar(r.games ? (r.wins / r.games) * 100 : 0, r.wins >= r.losses ? '#6fbf8b' : '#e06c65')}</td></tr>`).join('');

  return `
  <div class="view-head">
    <div>
      <div class="eyebrow">Read board</div>
      <h1>${esc(team.name)}${isSelf ? ' <span class="chip">self-scout</span>' : ''}</h1>
      <p class="sub">What ${esc(team.name)} does most, how strong the sample is, and the counter to prep — computed from GRID-format round events.</p>
    </div>
    <div class="head-meta">Scope <b>${esc(mapL)} · ${esc(sideL)}</b><br><b>${ov.games}</b> games · <b>${ov.rounds}</b> rounds · <b>${reads.length}</b> reads</div>
  </div>
  ${demoNote()}
  <div class="kpis">
    ${kpi('Game record', `${ov.gameWins}–${ov.gameLosses}`, `${ov.series} series · ${ov.games} maps`, 'accent')}
    ${kpi('Round win rate', pct(ov.attack.wins + ov.defense.wins, ov.rounds) + '%', `${ov.attack.wins + ov.defense.wins}/${ov.rounds} rounds`)}
    ${kpi('Attack / Defense', `${rate(ov.attack.rate)} | ${rate(ov.defense.rate)}`, `${ov.attack.rounds} atk · ${ov.defense.rounds} def`)}
    ${kpi('Pistol win rate', rate(ov.pistol.rate), `${ov.pistol.wins}/${ov.pistol.rounds} pistols`, 'good')}
    ${kpi('Operator buy', rate(ov.op.rate), `${rate(ov.op.fullRate)} of full buys`, 'teal')}
    ${kpi('Top read', topConf, top[0] ? `n=${top[0].sample}` : 'no reads')}
  </div>

  <div class="grid g-2">
    <div class="card">
      <h3>Top reads <span class="hint">ranked by sample × strength · ${reads.length} total</span></h3>
      ${top.length ? top.map((r, i) => readCard(r, i)).join('') : '<div class="empty">No reads for this scope yet — widen the map/side filter.</div>'}
    </div>
    <div>
      <div class="card">
        <h3>Matchup snapshot <span class="hint">${esc(mapL)} · ${esc(sideL)}</span></h3>
        ${sideBars}
        <table class="tbl mt">
          <thead><tr><th>Map</th><th class="r">Games</th><th class="r">W–L</th><th style="width:34%">Game win</th></tr></thead>
          <tbody>${mapRows || '<tr><td colspan="4" class="empty">No games</td></tr>'}</tbody>
        </table>
      </div>
      <div class="card mt">
        <h3>How reads are built</h3>
        <div class="small muted" style="display:flex;flex-direction:column;gap:6px">
          <div><span class="conf conf-strong">STRONG</span>&nbsp; large sample + clear pattern (e.g. ≥10 casts, ≥55% share)</div>
          <div><span class="conf conf-emerging">EMERGING</span>&nbsp; pattern is forming (≥6 casts, ≥40% share)</div>
          <div><span class="conf conf-thin">THIN</span>&nbsp; small sample — confirm on VOD before building a plan</div>
          <p class="mt">Every read carries its sample size, supporting splits, and a suggested counter. Utility landings are projected from the GRID ability supplement (cast position + aim vector × nominal range) — an inference, not a recorded landing point.</p>
        </div>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Utility Map
// ---------------------------------------------------------------------------
function renderUtility() {
  const m = state.model;
  const teamId = state.teamId;
  const team = m.teams[teamId];
  const scope = { teamId, map: state.map, side: state.side };
  const scopeRounds = getScopeRounds(m, scope);
  const opts = state.utility;
  const uAll = utilityStats(scopeRounds, { teamId, ability: opts.ability });
  const u = utilityStats(scopeRounds, { teamId, ability: opts.ability, agent: opts.agent, phase: opts.phase });

  // validate ability selection
  const abilityIds = new Set(uAll.byAbility.map((a) => a.ability));
  if (opts.ability !== 'placeable' && opts.ability !== 'all' && !abilityIds.has(opts.ability)) {
    opts.ability = 'placeable';
    opts.agent = 'all';
    opts.selectedKey = null;
  }
  // agent filter must exist for this ability
  if (opts.agent !== 'all' && !u.agents.some((a) => a.agent === opts.agent)) opts.agent = 'all';

  const selected = opts.selectedKey ? u.hotspots.find((h) => h.key === opts.selectedKey) || null : null;
  const mapCounts = {};
  for (const p of u.placements) mapCounts[p.map] = (mapCounts[p.map] || 0) + 1;
  const dominantMap = Object.entries(mapCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || m.maps[0];
  const mapForMap = state.map !== 'all' ? state.map : (selected?.map || dominantMap);

  const mapPlacements = u.placements.filter((p) => p.map === mapForMap).map((p) => ({ ...p, color: opts.ability === 'placeable' || opts.ability === 'all' ? abilityColor(p.ability) : abilityColor(p.ability) }));
  const mapHotspots = u.hotspots.filter((h) => h.map === mapForMap).slice(0, 14).map((h) => ({ ...h, color: opts.ability === 'placeable' || opts.ability === 'all' ? abilityColor(h.ability) : abilityColor(opts.ability), tip: `${h.abilityName} · ${h.callout}: ${h.count} casts (${h.shareAbility}%)` }));
  const hasGeo = !!m.geometry?.maps?.[mapForMap];
  const colorMain = opts.ability !== 'placeable' && opts.ability !== 'all' ? abilityColor(opts.ability) : '#e3a13b';

  const svg = heatmapSVG({
    mapName: mapForMap, geometry: m.geometry, points: mapPlacements, heat: heatOf(mapPlacements, 50),
    hotspots: mapHotspots, mode: opts.mode, color: colorMain, selectedKey: opts.selectedKey,
    highlightCalloutId: selected?.calloutId || null,
  });

  const placeables = uAll.byAbility.filter((a) => a.kind === 'placeable');
  const others = uAll.byAbility.filter((a) => a.kind !== 'placeable');
  const abilityOptions = [
    `<option value="placeable"${opts.ability === 'placeable' ? ' selected' : ''}>All placeable utility (${placeables.reduce((a, b) => a + b.casts, 0)})</option>`,
    ...placeables.map((a) => `<option value="${esc(a.ability)}"${opts.ability === a.ability ? ' selected' : ''}>${esc(a.abilityName)} · ${esc(agentLabel(a.agent || ''))} (${a.casts})</option>`),
    `<option value="all"${opts.ability === 'all' ? ' selected' : ''}>All utility (placeable + smokes/flashes) (${uAll.castsTotal})</option>`,
    others.length ? `<optgroup label="Other utility">${others.map((a) => `<option value="${esc(a.ability)}"${opts.ability === a.ability ? ' selected' : ''}>${esc(a.abilityName)} · ${esc(agentLabel(a.agent || ''))} (${a.casts})</option>`).join('')}</optgroup>` : '',
  ].join('');
  const agentOptions = `<option value="all"${opts.agent === 'all' ? ' selected' : ''}>All agents</option>` +
    u.agents.map((a) => `<option value="${esc(a.agent)}"${opts.agent === a.agent ? ' selected' : ''}>${esc(agentLabel(a.agent))} (${a.casts})</option>`).join('');
  const phaseOptions = [['all', 'All phases'], ['setup', 'Setup (≤6s)'], ['in-round', 'In-round']]
    .map(([v, l]) => `<option value="${v}"${opts.phase === v ? ' selected' : ''}>${l}</option>`).join('');

  // hotspot table
  const rows = u.hotspots.slice(0, 14).map((h, i) => `
    <tr class="clickable${h.key === opts.selectedKey ? ' selected' : ''}" data-hotspot-row="${esc(h.key)}" data-map="${esc(h.map)}">
      <td class="num dim">${i + 1}</td>
      <td><b>${esc(h.callout)}</b>${state.map === 'all' ? ` <span class="tag">${esc(mapTitle(h.map))}</span>` : ''}</td>
      <td><span class="legend-dot" style="background:${abilityColor(h.ability)}"></span>${esc(h.abilityName)}</td>
      <td class="r num"><b>${h.count}</b></td>
      <td class="r num">${h.shareAbility.toFixed(0)}%</td>
      <td class="r num">${h.rounds}</td>
    </tr>`).join('');

  // selected detail
  const detail = selected ? (() => {
    const players = Object.entries(selected.players).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ×${v}`).join(' · ');
    const sides = Object.entries(selected.sides).map(([k, v]) => `${k} ×${v}`).join(' · ');
    return `<div class="card mt" id="hotspot-detail">
      <h3><span class="legend-dot" style="background:${abilityColor(selected.ability)}"></span>${esc(selected.abilityName)} · ${esc(selected.callout)} <span class="hint">${esc(mapTitle(selected.map))}</span></h3>
      <div class="kpis four" style="margin-bottom:10px">
        ${kpi('Casts here', selected.count, `${selected.shareAbility.toFixed(0)}% of ${selected.abilityName} casts`)}
        ${kpi('Rounds', selected.rounds, 'rounds with a cast here')}
        ${kpi('Side', sides || '–', 'cast split')}
        ${kpi('Placed by', players || '–', 'player share')}
      </div>
      <div class="read-counter"><b>Counter</b>${esc(counterFor(selected.ability, selected.callout))}</div>
    </div>`;
  })() : '';

  const abilityBars = barListHTML(placeables.map((a) => ({ label: a.abilityName, sub: agentLabel(a.agent || ''), value: a.casts, color: abilityColor(a.ability) })).slice(0, 8), { fmt: (v) => `${v} casts`, empty: 'No placeable casts in this scope' });

  return `
  <div class="view-head">
    <div>
      <div class="eyebrow">Category 1 · Blueprint 1</div>
      <h1>Utility Placement Engine</h1>
      <p class="sub">Where ${esc(team.name)} puts placeable utility (Trapwire, Trademark, Alarmbot, Nanoswarm, Turret, Arc Rose, Razorvine) — heat by inferred landing zone, with the evidence behind every hotspot.</p>
    </div>
    <div class="head-meta">Scope <b>${state.map === 'all' ? 'All maps' : esc(mapTitle(state.map))} · ${state.side === 'all' ? 'Both sides' : esc(state.side)}</b><br><b>${u.rounds}</b> rounds · <b>${u.castsFiltered}</b> casts shown</div>
  </div>
  ${demoNote()}

  <div class="filters">
    <div class="ctl"><label>Ability</label><select data-bind="utility.ability">${abilityOptions}</select></div>
    <div class="ctl"><label>Agent</label><select data-bind="utility.agent">${agentOptions}</select></div>
    <div class="ctl"><label>Phase</label><select data-bind="utility.phase">${phaseOptions}</select></div>
    <div class="ctl"><label>View</label>
      <div class="seg" role="group" aria-label="Map view mode">
        <button data-mode="both" class="${opts.mode === 'both' ? 'active' : ''}">Heat + dots</button>
        <button data-mode="heat" class="${opts.mode === 'heat' ? 'active' : ''}">Heat</button>
        <button data-mode="dots" class="${opts.mode === 'dots' ? 'active' : ''}">Dots</button>
      </div>
    </div>
    <div class="ctl" style="margin-left:auto"><label>Map shown</label><div class="chip-row"><span class="chip">${esc(mapTitle(mapForMap))}${state.map === 'all' ? ' · highest volume' : ''}</span></div></div>
  </div>

  <div class="grid g-2">
    <div class="card">
      <h3>Placement map <span class="hint">${esc(mapTitle(mapForMap))} · ${mapPlacements.length} casts plotted${hasGeo ? '' : ' · schematic uncalibrated'}</span></h3>
      <div class="map-wrap" id="mapWrap">${svg}</div>
      <div class="map-legend">
        ${(opts.ability === 'placeable' || opts.ability === 'all' ? PLACEABLE_ABILITIES.filter((a) => mapPlacements.some((p) => p.ability === a)) : [opts.ability]).map((a) => `<span><span class="legend-dot" style="background:${abilityColor(a)}"></span>${esc(abilityMeta(a).name)}</span>`).join('')}
        <span style="margin-left:auto">${PLACEABLE_ABILITIES.includes(opts.ability) ? 'Landing zone = cast position + aim × nominal range (inferred)' : 'Heat = density of plotted casts'}</span>
      </div>
      <div class="map-foot">
        <span>${hasGeo ? `Schematic: original approximation of ${esc(mapTitle(mapForMap))} (not to scale).` : 'No schematic for this map — normalized coordinates within GRID bounds.'}</span>
        <span>${opts.phase === 'all' ? `Setup ${u.placements.filter((p) => p.phase === 'setup').length} · In-round ${u.placements.filter((p) => p.phase === 'in-round').length}` : `Phase: ${opts.phase}`}</span>
      </div>
    </div>

    <div>
      <div class="card tight">
        <h3>Setup hotspots <span class="hint">${u.hotspots.length} spots · click to inspect</span></h3>
        <table class="tbl">
          <thead><tr><th>#</th><th>Spot</th><th>Ability</th><th class="r">Casts</th><th class="r">Share</th><th class="r">Rnds</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="empty">No casts match these filters.</td></tr>'}</tbody>
        </table>
      </div>
      ${detail}
      <div class="card mt tight">
        <h3>Placeable casts by ability <span class="hint">${esc(team.name)} · ${u.rounds} rounds in scope</span></h3>
        ${abilityBars}
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Operator Profiler
// ---------------------------------------------------------------------------
function renderOperator() {
  const m = state.model;
  const teamId = state.teamId;
  const team = m.teams[teamId];
  const scope = { teamId, map: state.map, side: state.side };
  const scopeAll = getScopeRounds(m, scope);
  const holder = state.operator.holder;
  if (holder !== 'all' && !scopeAll.some((s) => s.r.op?.[teamId]?.holderId === holder)) state.operator.holder = 'all';
  const oAll = operatorStats(scopeAll, teamId);
  const scoped = state.operator.holder === 'all' ? scopeAll : scopeAll.filter((s) => s.r.op?.[teamId]?.holderId === state.operator.holder);
  const o = state.operator.holder === 'all' ? oAll : operatorStats(scoped, teamId);

  const mapCounts = {};
  for (const p of o.points) mapCounts[p.map || 'x'] = 1;
  const dominantMap = (() => {
    const c = {};
    for (const s of scoped) if (s.r.op?.[teamId]) c[s.r.map] = (c[s.r.map] || 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || m.maps[0];
  })();
  const mapForMap = state.map !== 'all' ? state.map : dominantMap;
  const points = o.points.filter((p) => (p.map || dominantMap) === mapForMap);
  // attach map to points via adapter order: points don't carry map -> re-derive from scoped rounds
  const ptsWithMap = [];
  {
    let idx = 0;
    for (const s of scoped) {
      const op = s.r.op?.[teamId];
      if (!op) continue;
      const p = o.points[idx++];
      if (p) ptsWithMap.push({ ...p, map: s.r.map });
    }
  }
  const mapPts = ptsWithMap.filter((p) => p.map === mapForMap);
  const heat = heatOf(mapPts, 50);

  // setup markers for map
  const byCallout = new Map();
  for (const p of mapPts) {
    const k = p.callout || 'Unmapped zone';
    const g = byCallout.get(k) || { key: `op|${k}`, callout: k, count: 0, x: 0, y: 0 };
    g.count += 1; g.x += p.x; g.y += p.y;
    byCallout.set(k, g);
  }
  const markers = Array.from(byCallout.values()).map((g) => ({ ...g, x: g.x / g.count, y: g.y / g.count, color: '#4fb3b0', tip: `Operator setup · ${g.callout}: ${g.count} rounds` }));

  const svg = heatmapSVG({ mapName: mapForMap, geometry: m.geometry, points: mapPts.map((p) => ({ ...p, color: '#4fb3b0' })), heat, hotspots: markers, mode: 'both', color: '#4fb3b0', selectedKey: null });
  const hasGeo = !!m.geometry?.maps?.[mapForMap];

  const holderOptions = `<option value="all"${holder === 'all' ? ' selected' : ''}>All holders (${oAll.opRounds} Op rounds)</option>` +
    oAll.holders.map((h) => `<option value="${esc(h.playerId)}"${holder === h.playerId ? ' selected' : ''}>${esc(h.name)} · ${esc(agentLabel(h.agent || ''))} (${h.rounds})</option>`).join('');

  const holderSegs = oAll.holders.map((h, i) => ({ label: `${h.name} · ${agentLabel(h.agent || '')}`, value: h.rounds, color: HOLDER_COLORS[i % HOLDER_COLORS.length], share: h.share }));
  const donut = oAll.holders.length
    ? donutSVG(holderSegs, { centerTop: `${oAll.holders[0].share.toFixed(0)}%`, centerBottom: `${oAll.holders[0].name}` })
    : '<div class="empty">No Operator rounds in this scope.</div>';

  const defFull = oAll.bySide.defense.fullRounds ? pct(oAll.bySide.defense.opFull, oAll.bySide.defense.fullRounds) : 0;
  const atkFull = oAll.bySide.attack.fullRounds ? pct(oAll.bySide.attack.opFull, oAll.bySide.attack.fullRounds) : 0;

  const timing = o.timing;
  const timingStrip = sparkStrip([
    { label: '0–20s', value: timing.early, color: '#e3a13b' },
    { label: '20–40s', value: timing.mid, color: '#4fb3b0' },
    { label: '40s+', value: timing.late, color: '#7f9cc4' },
    { label: 'no duel', value: timing.none, color: '#33465a' },
  ]);

  const postureBars = barListHTML([
    { label: 'Forward (main / entry)', value: o.roles.forward, sub: `${o.forwardShare.toFixed(0)}%`, color: '#e3a13b' },
    { label: 'Anchor (site / link)', value: o.roles.anchor, sub: `${o.anchorShare.toFixed(0)}%`, color: '#4fb3b0' },
    { label: 'Mid', value: o.roles.mid, sub: `${o.midShare.toFixed(0)}%`, color: '#7f9cc4' },
  ], { fmt: (v) => `${v}` });

  const setupRows = o.setups.slice(0, 10).map((s) => `<tr><td><b>${esc(s.callout)}</b></td><td>${s.site ? `<span class="tag gold">Site ${esc(s.site)}</span>` : '<span class="tag">–</span>'}</td><td class="r num">${s.count}</td><td class="r num">${s.share.toFixed(0)}%</td></tr>`).join('');

  const holderRows = oAll.holders.map((h, i) => `<tr><td><span class="legend-dot" style="background:${HOLDER_COLORS[i % HOLDER_COLORS.length]}"></span><b>${esc(h.name)}</b></td><td>${esc(agentLabel(h.agent || ''))}</td><td class="r num">${h.rounds}</td><td class="r num">${h.share.toFixed(0)}%</td></tr>`).join('');

  return `
  <div class="view-head">
    <div>
      <div class="eyebrow">Category 1 · Blueprint 2</div>
      <h1>Operator &amp; Sniper Profiler</h1>
      <p class="sub">When ${esc(team.name)} buys the Operator, who holds it, where they set up (aggressive forward angle vs passive anchor), and when the first Operator duel happens.</p>
    </div>
    <div class="head-meta">Scope <b>${state.map === 'all' ? 'All maps' : esc(mapTitle(state.map))} · ${state.side === 'all' ? 'Both sides' : esc(state.side)}</b><br><b>${o.opRounds}</b> Operator rounds · <b>${oAll.rounds}</b> rounds in scope</div>
  </div>
  ${demoNote()}

  <div class="filters">
    <div class="ctl"><label>Holder</label><select data-bind="operator.holder">${holderOptions}</select></div>
    <div class="ctl" style="margin-left:auto"><label>Map shown</label><div class="chip-row"><span class="chip">${esc(mapTitle(mapForMap))}${state.map === 'all' ? ' · highest Op volume' : ''}</span></div></div>
  </div>

  <div class="kpis">
    ${kpi('Operator buy rate', rate(oAll.opRate), `${oAll.opRounds}/${oAll.rounds} rounds`, 'teal')}
    ${kpi('Full-buy Op rate', rate(oAll.opFullRate), `${oAll.opFull}/${oAll.fullRounds} full buys`)}
    ${kpi('Defense / Attack', `${rate(defFull)} | ${rate(atkFull)}`, 'Op rate on full buys')}
    ${kpi('Top holder share', oAll.topHolder ? `${oAll.topHolder.share.toFixed(0)}%` : '–', oAll.topHolder ? `${oAll.topHolder.name} · ${agentLabel(oAll.topHolder.agent || '')}` : '–', 'accent')}
    ${kpi('Forward setup', rate(o.forwardShare), `${o.roles.forward}/${o.opRounds} Op rounds`)}
    ${kpi('First duel 0–20s', rate(o.timing.earlyShare), `${o.timing.early}/${o.timing.withTiming} engaged`, 'good')}
  </div>

  <div class="grid g-2">
    <div class="card">
      <h3>Operator setup map <span class="hint">${esc(mapTitle(mapForMap))} · ${mapPts.length} Op rounds plotted${hasGeo ? '' : ' · uncalibrated'}</span></h3>
      <div class="map-wrap">${svg}</div>
      <div class="map-legend">
        <span><span class="legend-dot" style="background:#4fb3b0"></span>Operator setup position (freeze-end inventory)</span>
        <span style="margin-left:auto">${o.duels.opKills} Op kills · ${o.duels.holderDeaths} holder deaths · K/D ${o.duels.kd} · ${o.duels.firstKills} opening Op kills</span>
      </div>
      <div class="map-foot"><span>Marker = setup callout centroid; size = rounds.</span><span>Odin rounds counted separately: ${o.duels.odinRounds}</span></div>
      <div class="mt">
        <h3 style="margin-top:6px">Setup spots <span class="hint">${state.operator.holder === 'all' ? 'all holders' : 'selected holder'}</span></h3>
        <table class="tbl">
          <thead><tr><th>Callout</th><th>Site</th><th class="r">Rounds</th><th class="r">Share</th></tr></thead>
          <tbody>${setupRows || '<tr><td colspan="4" class="empty">No Operator setups in this scope.</td></tr>'}</tbody>
        </table>
      </div>
    </div>

    <div>
      <div class="card tight">
        <h3>Operator holder share <span class="hint">${oAll.opRounds} Op rounds</span></h3>
        <div class="donut-row">
          ${donut}
          <div class="donut-legend">
            ${holderSegs.map((h) => `<div class="dl-item"><span class="legend-dot" style="background:${h.color}"></span><span class="dl-name">${esc(h.label)}</span><span class="dl-val">${h.value} · ${h.share.toFixed(0)}%</span></div>`).join('') || '<span class="dim small">–</span>'}
          </div>
        </div>
      </div>

      <div class="card mt tight">
        <h3>First Operator engagement window <span class="hint">${o.timing.withTiming} duels · ${o.timing.none} no duel</span></h3>
        ${timingStrip}
      </div>

      <div class="card mt tight">
        <h3>Setup posture <span class="hint">forward vs anchor</span></h3>
        ${postureBars}
      </div>

      <div class="card mt tight">
        <h3>Holder ledger <span class="hint">${esc(team.name)}</span></h3>
        <table class="tbl">
          <thead><tr><th>Player</th><th>Agent</th><th class="r">Op rounds</th><th class="r">Share</th></tr></thead>
          <tbody>${holderRows || '<tr><td colspan="4" class="empty">No Operator rounds.</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Economy & Flow
// ---------------------------------------------------------------------------
function renderFlow() {
  const m = state.model;
  const teamId = state.teamId;
  const team = m.teams[teamId];
  const scope = { teamId, map: state.map, side: state.side };
  const scopeRounds = getScopeRounds(m, scope);
  const f = flowStats(m, scopeRounds, teamId);

  const tierOrder = ['full', 'half', 'eco', 'pistol'];
  const tierBars = barListHTML(tierOrder.map((t) => ({
    label: TIER_LABEL[t], value: f.byTier[t].rate, sub: `${f.byTier[t].wins}/${f.byTier[t].rounds}`, color: TIER_COLOR[t],
  })), { max: 100, fmt: (v) => `${v.toFixed(0)}%`, empty: 'No rounds' });

  const vsRows = ['eco', 'half', 'full'].map((t) => {
    const v = f.fullVs[t] || { rounds: 0, wins: 0, rate: 0 };
    return `<tr><td>Full buy <span class="dim">vs</span> ${TIER_LABEL[t].toLowerCase()}</td><td class="r num">${v.wins}–${v.rounds - v.wins}</td><td style="width:40%">${pctBar(v.rate, TIER_COLOR[t])}</td><td class="r num">${v.rounds ? `${v.rate}%` : '–'}</td></tr>`;
  }).join('');

  const throwRows = f.throws.slice(0, 8).map((t) => `<tr><td><b>${esc(mapTitle(t.map))}</b></td><td class="num">R${t.number}</td><td><span class="tag bad">vs ${esc(TIER_LABEL[t.oppTier] || t.oppTier)}</span></td><td class="r num">${t.ownLoadout}</td><td class="r num">${t.oppLoadout}</td></tr>`).join('');

  const p = f.pistols;
  const siteRow = (site) => {
    const v = f.sites[site];
    return `<div class="card tight" style="background:var(--panel-2)">
      <h3><span class="tag gold">Site ${site}</span><span class="hint">post-plant (attack) · holds (defense)</span></h3>
      <div class="small muted">Attack convert</div>
      <div style="display:flex;align-items:center;gap:10px"><div style="flex:1">${pctBar(v.attack.rate, '#e3a13b')}</div><b class="num">${v.attack.wins}/${v.attack.attempts} · ${v.attack.attempts ? v.attack.rate + '%' : '–'}</b></div>
      <div class="small muted mt">Defense hold</div>
      <div style="display:flex;align-items:center;gap:10px"><div style="flex:1">${pctBar(v.defense.rate, '#4fb3b0')}</div><b class="num">${v.defense.holds}/${v.defense.attempts} · ${v.defense.attempts ? v.defense.rate + '%' : '–'}</b></div>
    </div>`;
  };

  const fb = f.firstBlood;

  return `
  <div class="view-head">
    <div>
      <div class="eyebrow">Round flow</div>
      <h1>Economy, Momentum &amp; Site Conversion</h1>
      <p class="sub">Buy-tier conversion, full-buy rounds dropped to lighter buys, pistol → bonus snowball, site post-plant conversion, first-blood dependency and clutch resilience for ${esc(team.name)}.</p>
    </div>
    <div class="head-meta">Scope <b>${state.map === 'all' ? 'All maps' : esc(mapTitle(state.map))} · ${state.side === 'all' ? 'Both sides' : esc(state.side)}</b><br><b>${f.rounds}</b> rounds in scope</div>
  </div>
  ${demoNote()}

  <div class="kpis">
    ${kpi('Round win rate', rate(f.winRate), `${f.wins}/${f.rounds} rounds`, 'accent')}
    ${kpi('Full-buy win rate', rate(f.byTier.full.rate), `${f.byTier.full.wins}/${f.byTier.full.rounds} full buys`)}
    ${kpi('Full-buy throws', f.throws.length, `${rate(pct(f.throws.length, f.byTier.full.rounds))} of full buys lost to eco/half`, f.throws.length ? 'bad' : 'good')}
    ${kpi('Bonus conversion', rate(p.bonusRate), `${p.bonusWins}/${p.bonusRounds} after pistol win`, 'teal')}
    ${kpi('First-blood gap', `${fb.gap >= 0 ? '+' : ''}${fb.gap.toFixed(0)} pts`, `${rate(fb.forRate)} with · ${rate(fb.againstRate)} without`)}
    ${kpi('Clutch rate', rate(f.clutch.rate), `${f.clutch.wins}/${f.clutch.attempts} 1vX won`)}
  </div>

  <div class="grid g-2e">
    <div class="card">
      <h3>Buy-tier conversion <span class="hint">win rate by own buy tier</span></h3>
      ${tierBars}
      <div class="map-foot"><span>Buy tier from freeze-end team loadout (per player): full ≥ 3300 · half ≥ 1800 · else eco · rounds 1/13 pistol.</span></div>
    </div>
    <div class="card">
      <h3>Full buy vs opponent buy <span class="hint">own full-buy rounds</span></h3>
      <table class="tbl"><tbody>${vsRows}</tbody></table>
      <div class="map-foot"><span>Light-buy upsets won: ${f.upsets.length} (${f.upsets.map((u) => `${mapTitle(u.map)} R${u.number}`).slice(0, 4).join(', ') || 'none'})</span></div>
    </div>
  </div>

  <div class="grid g-2e mt">
    <div class="card">
      <h3>Pistol → bonus snowball</h3>
      <div class="kpis four" style="margin-bottom:0">
        ${kpi('Pistol win rate', rate(p.rate), `${p.wins}/${p.rounds} pistols`, 'accent')}
        ${kpi('Bonus conversion', rate(p.bonusRate), `${p.bonusWins}/${p.bonusRounds} after win`, 'teal')}
        ${kpi('Break after loss', rate(p.breakRate), `${p.breakWins}/${p.breakRounds} round 2/14`)}
        ${kpi('Round 3 reset', rate(p.resetRate), `${p.resetWins}/${p.resetRounds} after 0-2`)}
      </div>
      <div class="map-foot"><span>Bonus = round immediately after a pistol round (R2 / R14). Reset = first full buy after losing pistol and bonus (R3 / R15).</span></div>
    </div>
    <div class="card">
      <h3>Clutch &amp; momentum</h3>
      <div class="barlist">
        <div class="small muted">Clutch (1vX) conversion</div>
        ${barListHTML([
          { label: 'Own 1vX won', value: f.clutch.rate, sub: `${f.clutch.wins}/${f.clutch.attempts}`, color: '#e3a13b' },
          { label: 'Win after winning prev', value: f.momentum.afterWin.rate, sub: `${f.momentum.afterWin.wins}/${f.momentum.afterWin.rounds}`, color: '#6fbf8b' },
          { label: 'Win after losing prev', value: f.momentum.afterLoss.rate, sub: `${f.momentum.afterLoss.wins}/${f.momentum.afterLoss.rounds}`, color: '#7f9cc4' },
        ], { max: 100, fmt: (v) => `${v.toFixed(0)}%` })}
      </div>
      <div class="map-foot"><span>Opponent 1vX clutches conceded: ${f.clutch.conceded} · Plant rate on attack: ${rate(f.plants.plantRate)} (${f.plants.plantRounds}/${f.plants.attackRounds}) · post-plant win ${rate(f.plants.postPlantRate)}</span></div>
    </div>
  </div>

  <div class="grid g-2e mt">
    <div class="card">
      <h3>First-blood dependency</h3>
      ${barListHTML([
        { label: 'Win with first kill', value: fb.forRate, sub: `${fb.forWins}/${fb.forRounds}`, color: '#6fbf8b' },
        { label: 'Win without first kill', value: fb.againstRate, sub: `${fb.againstWins}/${fb.againstRounds}`, color: '#e06c65' },
      ], { max: 100, fmt: (v) => `${v.toFixed(0)}%` })}
      <p class="small muted mt">Gap ${fb.gap >= 0 ? '+' : ''}${fb.gap.toFixed(0)} points between rounds where ${esc(team.name)} takes the opening kill and rounds where the opponent does. A gap ≥ 25 marks a first-blood dependence; ≤ 10 marks a side that recovers from losing the opener.</p>
    </div>
    <div class="card">
      <h3>Site conversion <span class="hint">plant site from bomb position</span></h3>
      <div class="grid g-2e">${siteRow('A')}${siteRow('B')}</div>
    </div>
  </div>

  <div class="card mt">
    <h3>Economy watchlist — full-buy rounds lost to lighter buys <span class="hint">${f.throws.length} rounds</span></h3>
    <table class="tbl">
      <thead><tr><th>Map</th><th>Round</th><th>Opponent buy</th><th class="r">Own loadout</th><th class="r">Opp loadout</th></tr></thead>
      <tbody>${throwRows || '<tr><td colspan="5" class="empty">No full-buy throws in this scope.</td></tr>'}</tbody>
    </table>
    ${f.throws.length > 8 ? `<div class="map-foot"><span>Showing first 8 of ${f.throws.length}.</span></div>` : ''}
  </div>`;
}

// ---------------------------------------------------------------------------
// Scouting Brief
// ---------------------------------------------------------------------------
function renderBrief() {
  const m = state.model;
  const scope = { teamId: state.teamId, map: state.map, side: state.side };
  const brief = buildBrief(m, scope, state.reads, { notes: state.notes, maxReads: 7 });
  state.brief = brief;
  const h = brief.header;
  const isSelf = m.teams[state.teamId]?.role === 'self' || /cloud9/i.test(m.teams[state.teamId]?.name || '');
  const cLabel = (c) => (CONFIDENCE[c] || {}).label || c;

  return `
  <div class="view-head">
    <div>
      <div class="eyebrow">Deliverable</div>
      <h1>Scouting Brief</h1>
      <p class="sub">A one-page ${isSelf ? 'self-scout review' : 'pre-match scouting brief'} generated from the selected scope — every read carries its sample size, evidence and counter. Copy, download or print for the team.</p>
    </div>
    <div class="btn-row no-print">
      <button class="btn" data-act="copy-brief">Copy Markdown</button>
      <button class="btn ghost" data-act="download-brief">Download .md</button>
      <button class="btn ghost" data-act="print-brief">Print / PDF</button>
    </div>
  </div>

  <div class="brief-doc" id="briefDoc">
    <h1>${esc(h.title)}</h1>
    <div class="brief-sub">${esc(h.subtitle)}</div>
    <div class="chip-row">${h.meta.map(([k, v]) => `<span class="chip"><b class="dim" style="font-weight:600">${esc(k)}:</b> ${esc(v)}</span>`).join('')}</div>

    <h2>Snapshot</h2>
    <div class="brief-snap">
      ${brief.snapshot.map(([k, v]) => `<div class="bs-item"><div class="bs-k">${esc(k)}</div><div class="bs-v">${esc(v)}</div></div>`).join('')}
    </div>

    <h2>Top reads (${brief.reads.length})</h2>
    ${brief.reads.map((r, i) => readCard(r, i, { actions: false })).join('') || '<div class="empty">No reads for this scope.</div>'}

    <h2>Prep checklist</h2>
    <ul class="checklist">${brief.checklist.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>

    <h2>Coach notes</h2>
    <textarea class="notes no-print" data-notes placeholder="Type notes here — they are saved locally and included in Copy / Download.">${esc(state.notes)}</textarea>
    <div class="provenance" style="display:none">${esc(state.notes)}</div>

    <div class="provenance">
      <p>${esc(brief.provenance.method)}</p>
      <p class="mt"><b>Data source:</b> ${esc(brief.provenance.source)}</p>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Interactions
// ---------------------------------------------------------------------------
function setBind(path, value) {
  const [a, b] = path.split('.');
  if (b) state[a][b] = value; else state[a] = value;
  if (path.startsWith('utility.')) state.utility.selectedKey = null;
}

function applyRead(read) {
  if (!read) return;
  if (read.category === 'utility' && read.highlight?.ability) {
    state.utility.ability = read.highlight.ability;
    state.utility.agent = 'all';
    state.utility.phase = 'all';
    state.utility.selectedKey = `${read.highlight.map}|${read.highlight.ability}|${read.highlight.calloutId || 'unmapped'}`;
    if (read.highlight.map) {
      state.map = read.highlight.map;
      $('#mapSelect').value = state.map;
      refreshReads();
    }
  }
  state.tab = read.tab;
  renderAll();
}

function copyText(text, btn) {
  const done = () => { if (btn) { const old = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => { btn.textContent = old; }, 1400); } };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } catch (e) { /* ignore */ }
  ta.remove(); done();
}

function downloadBrief() {
  if (!state.brief) return;
  const team = state.model.teams[state.teamId]?.name || 'team';
  const md = state.brief.markdown.replace('_(add notes before sharing)_', state.notes || '_(none)_');
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `vodless-brief-${team.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.md`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function bindStatic() {
  $('#teamSelect').addEventListener('change', (e) => {
    state.teamId = e.target.value;
    state.side = 'all'; $('#sideSelect').value = 'all';
    state.utility = { ability: 'placeable', agent: 'all', phase: 'all', mode: state.utility.mode, selectedKey: null };
    state.operator = { holder: 'all' };
    state.notes = localStorage.getItem(`vodless.notes.${state.teamId}`) || '';
    refreshReads(); renderAll();
  });
  $('#mapSelect').addEventListener('change', (e) => {
    state.map = e.target.value;
    state.utility.selectedKey = null;
    refreshReads(); renderAll();
  });
  $('#sideSelect').addEventListener('change', (e) => {
    state.side = e.target.value;
    state.utility.selectedKey = null;
    refreshReads(); renderAll();
  });
  $$('.nav-item').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.tab; renderAll(); }));

  $('#uploadBtn').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = JSON.parse(text);
      if (!bundle.envelopes || !bundle.schema) throw new Error('Not a VODless / GRID-compatible bundle');
      loadBundle(bundle);
    } catch (err) {
      alert(`Could not load file: ${err.message}`);
    }
    e.target.value = '';
  });
  $('#demoBtn').addEventListener('click', () => { if (state.demoBundle) loadBundle(state.demoBundle); });

  const view = $('#view');
  view.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (t) {
      const act = t.dataset.act;
      if (act === 'open-read') {
        const r = state.reads.find((x) => x.id === t.dataset.id);
        applyRead(r);
        return;
      }
      if (act === 'copy-brief') { copyText((state.brief?.markdown || '').replace('_(add notes before sharing)_', state.notes || '_(none)_'), t); return; }
      if (act === 'download-brief') { downloadBrief(); return; }
      if (act === 'print-brief') { window.print(); return; }
    }
    const mode = e.target.closest('[data-mode]');
    if (mode) { state.utility.mode = mode.dataset.mode; renderAll(); return; }
    const row = e.target.closest('[data-hotspot-row]');
    if (row) {
      state.utility.selectedKey = row.dataset.hotspotRow;
      if (state.map === 'all' && row.dataset.map) {
        state.map = row.dataset.map; $('#mapSelect').value = state.map; refreshReads();
      }
      renderAll();
      return;
    }
    const hs = e.target.closest('[data-hotspot]');
    if (hs) {
      state.utility.selectedKey = hs.dataset.hotspot;
      renderAll();
    }
  });
  view.addEventListener('change', (e) => {
    const b = e.target.closest('[data-bind]');
    if (b) { setBind(b.dataset.bind, b.value); renderAll(); }
  });
  view.addEventListener('input', (e) => {
    if (e.target.matches('[data-notes]')) {
      state.notes = e.target.value;
      try { localStorage.setItem(`vodless.notes.${state.teamId}`, state.notes); } catch (err) { /* ignore */ }
    }
  });
  // tooltip
  const tip = $('#tooltip');
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el) return;
    tip.innerHTML = el.dataset.tip.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    tip.style.display = 'block';
  });
  document.addEventListener('mousemove', (e) => {
    if (tip.style.display !== 'block') return;
    const x = Math.min(window.innerWidth - 280, e.clientX + 14);
    const y = Math.min(window.innerHeight - 60, e.clientY + 14);
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  });
  document.addEventListener('mouseout', (e) => {
    if (e.target.closest?.('[data-tip]')) tip.style.display = 'none';
  });
}

window.addEventListener('DOMContentLoaded', init);
// Debug/testing handle (read-only use)
window.__vodless = { get state() { return state; } };
