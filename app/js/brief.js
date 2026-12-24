/**
 * VODless - Scouting Brief composer (markdown + structured sections)
 */
import { overviewStats, pct } from './analytics.js';
import { CONFIDENCE } from './insights.js';

export function buildBrief(model, scope, reads, opts = {}) {
  const teamId = String(scope.teamId);
  const team = model.teams[teamId];
  const teamName = team?.name || teamId;
  const ov = overviewStats(model, teamId);
  const mapLabel = scope.map === 'all' ? 'All maps' : (model.geometry?.maps?.[scope.map]?.name || scope.map);
  const sideLabel = scope.side === 'all' ? 'Both sides' : (scope.side === 'defense' ? 'Defense only' : 'Attack only');
  const generated = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const isSelf = team?.role === 'self';
  const maxReads = opts.maxReads || 7;
  const top = reads.slice(0, maxReads);
  const sourceLine = model.isDemo
    ? 'DEMO / SYNTHETIC match data (GRID-compatible schema) — not real match results'
    : 'GRID official esports data (local export via scripts/export_grid_feed.py)';

  const dateRange = model.dateRange ? `${model.dateRange.from} → ${model.dateRange.to}` : 'n/a';

  const sections = {
    header: {
      title: `${isSelf ? 'Self-Scout Brief' : 'Pre-Match Scouting Brief'}: ${teamName}`,
      subtitle: `${mapLabel} · ${sideLabel} · ${ov.games} games · ${ov.rounds} rounds`,
      meta: [
        ['Team', teamName],
        ['Scope', `${mapLabel} · ${sideLabel}`],
        ['Sample', `${ov.games} games · ${ov.rounds} rounds · ${ov.series} series`],
        ['Dates', dateRange],
        ['Generated', generated],
        ['Data source', sourceLine],
      ],
    },
    snapshot: [
      ['Game record', `${ov.gameWins}W – ${ov.gameLosses}L`],
      ['Attack win rate', `${ov.attack.rate}% (${ov.attack.wins}/${ov.attack.rounds})`],
      ['Defense win rate', `${ov.defense.rate}% (${ov.defense.wins}/${ov.defense.rounds})`],
      ['Pistol win rate', `${ov.pistol.rate}% (${ov.pistol.wins}/${ov.pistol.rounds})`],
      ['Operator buy rate', `${ov.op.rate}% of rounds · ${ov.op.fullRate}% of full buys`],
      ['Map record', ov.mapRecords.map((m) => `${m.map} ${m.wins}-${m.losses}`).join(' · ') || 'n/a'],
    ],
    reads: top,
    checklist: buildChecklist(top),
    provenance: {
      method: 'Round-level aggregation of GRID-format events (rounds, kills, economy snapshots, ability casts joined to the ability supplement). Landing zones for placeable utility are projected from the cast position and aim vector (cast + aim × nominal range) — an inference, not a GRID-recorded landing point. Every read shows its sample size and a confidence tag.',
      source: sourceLine,
    },
  };

  // ---- Markdown ----
  const L = [];
  L.push(`# ${sections.header.title}`);
  L.push('');
  L.push(`_${sections.header.subtitle}_`);
  L.push('');
  L.push(`> **Data source:** ${sourceLine}`);
  L.push(`> Generated ${generated} · ${ov.games} games · ${ov.rounds} rounds · ${dateRange}`);
  L.push('');
  L.push('## Snapshot');
  L.push('');
  L.push('| Metric | Value |');
  L.push('|---|---|');
  for (const [k, v] of sections.snapshot) L.push(`| ${k} | ${v} |`);
  L.push('');
  L.push('## Top reads');
  L.push('');
  top.forEach((r, i) => {
    const c = CONFIDENCE[r.confidence] || { label: r.confidence };
    L.push(`### ${i + 1}. ${r.title}  \`${c.label}\`  (n=${r.sample})`);
    L.push('');
    L.push(r.statement);
    L.push('');
    for (const e of r.evidence) L.push(`- ${e}`);
    L.push(`- **Counter:** ${r.counter}`);
    L.push('');
  });
  L.push('## Prep checklist');
  L.push('');
  for (const item of sections.checklist) L.push(`- [ ] ${item}`);
  L.push('');
  L.push('## Coach notes');
  L.push('');
  L.push(opts.notes ? opts.notes : '_(add notes before sharing)_');
  L.push('');
  L.push('## Method & data provenance');
  L.push('');
  L.push(sections.provenance.method);
  L.push('');
  L.push(`_${sections.provenance.source}_`);
  L.push('');

  return { ...sections, markdown: L.join('\n') };
}

function buildChecklist(reads) {
  const items = [];
  for (const r of reads.slice(0, 5)) {
    if (r.category === 'utility') items.push(`Prep clear for ${r.highlight?.callout || r.title}: assign the flash/recon and rehearse the double-swing.`);
    else if (r.category === 'operator') items.push(`Brief the team on ${r.title.replace(/^[^:]+: /, '')} — set the smoke/flash call that forces the Operator off the angle.`);
    else items.push(`Review VOD rounds behind "${r.title}" and confirm the pattern holds (${r.sample} samples).`);
  }
  if (!items.length) items.push('Collect more rounds on this map/side before building a plan.');
  return Array.from(new Set(items));
}
