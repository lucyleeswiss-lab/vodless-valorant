/**
 * VODless - rule engine: turns analytics into coach-readable "reads"
 * with evidence, confidence and data-backed counter-strats.
 */
import { utilityStats, operatorStats, flowStats, pct } from './analytics.js';
import { PLACEABLE_ABILITIES, abilityMeta, agentLabel } from './grid-adapter.js';

export const CONFIDENCE = {
  strong: { label: 'STRONG', cls: 'conf-strong', hint: 'large sample + clear pattern' },
  emerging: { label: 'EMERGING', cls: 'conf-emerging', hint: 'pattern is forming' },
  thin: { label: 'THIN', cls: 'conf-thin', hint: 'small sample - confirm on VOD' },
  low: { label: 'LOW', cls: 'conf-low', hint: 'not enough evidence' },
};

const COUNTERS = {
  trapwire: 'Break the wire sightline with one shot around the corner, or clear {callout} with a flash / recon before committing bodies. Default to a double-swing so the wire anchor is exposed.',
  trademark: 'The trademarker covers one flank. Bait it early with a cheap utility shot to open the rotate path, then play the opposite side of {callout}.',
  alarmbot: 'Bait the Alarmbot with a distant shot and step back, or clear it from an off-angle. Do not walk through the trigger radius on the first push.',
  nanoswarm: "Clear the plant default on {callout} with a cheap flash before planting; don't start the defuse until the swarm has discharged.",
  turret: 'Break line of sight from the Turret angle and use the side it does not cover; kill it only when you are committed to the duel.',
  'arc-rose': 'Arc Rose is line-of-sight: hug cover and pre-turn as you cross {callout}; punish the peek right after the flash pops.',
  razorvine: 'Cut the vine while holding an off-angle; expect the follow-up push while you spend bullets on it.',
};

const COUNTER_DEFAULT = 'Pre-clear {callout} with utility before committing and note the timing window the setup is built around.';

function fill(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));
}

function confidenceFor(count, share, strongN, emergingN, strongShare, emergingShare) {
  if (count >= strongN && share >= strongShare) return 'strong';
  if (count >= emergingN && share >= emergingShare) return 'emerging';
  if (count >= Math.max(3, Math.floor(emergingN / 2))) return 'thin';
  return 'low';
}

function topEntries(obj, n = 2) {
  return Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).slice(0, n);
}

/**
 * @param {object} model
 * @param {{teamId:string, map:string, side:string}} scope
 */
export function generateReads(model, scope) {
  const team = model.teams[String(scope.teamId)];
  const teamName = team?.name || 'The team';
  const rounds = model.rounds.filter((r) => r.teams.some((t) => t.id === String(scope.teamId)) && (scope.map === 'all' || r.map === scope.map) && (scope.side === 'all' || r.teams.find((t) => t.id === String(scope.teamId))?.side === scope.side));
  const scopeRounds = [];
  for (const r of model.rounds) {
    const t = r.teams.find((x) => x.id === String(scope.teamId));
    if (!t) continue;
    if (scope.map !== 'all' && r.map !== scope.map) continue;
    if (scope.side !== 'all' && t.side !== scope.side) continue;
    scopeRounds.push({ r, t, opp: r.teams.find((x) => x.id !== team.id), won: r.winnerTeamId === team.id });
  }
  const nRounds = scopeRounds.length;
  const nGames = new Set(scopeRounds.map((s) => s.r.gameId)).size;
  const mapLabel = scope.map === 'all' ? 'all maps' : scope.map;
  const sideLabel = scope.side === 'all' ? 'both sides' : scope.side;
  const reads = [];
  if (!nRounds) return reads;

  const u = utilityStats(scopeRounds, { teamId: String(scope.teamId) });
  const o = operatorStats(scopeRounds, String(scope.teamId));
  const f = flowStats(model, scopeRounds, String(scope.teamId));
  const baseEvidence = `${nRounds} rounds · ${nGames} games · ${mapLabel} · ${sideLabel}`;

  // ---------------- Utility reads ----------------
  const mapTitle = (m) => (model.geometry?.maps?.[m]?.name || m);
  const placeableBy = u.byAbility.filter((a) => PLACEABLE_ABILITIES.includes(a.ability));
  for (const ab of placeableBy) {
    const hsAll = u.hotspots.filter((h) => h.ability === ab.ability);
    if (!hsAll.length) continue;
    // group hotspots by map, rank maps by top hotspot strength
    const byMap = new Map();
    for (const h of hsAll) {
      if (!byMap.has(h.map)) byMap.set(h.map, []);
      byMap.get(h.map).push(h);
    }
    const cands = Array.from(byMap.entries()).map(([map, list]) => {
      list.sort((a, b) => b.count - a.count);
      return { map, list, score: list[0].count * list[0].shareAbility };
    }).sort((a, b) => b.score - a.score);
    const cand = cands[0];
    const top = cand.list[0];
    const mapTot = u.abilityMapTotals.find((x) => x.map === top.map && x.ability === ab.ability) || { casts: ab.casts, rounds: ab.rounds };
    const conf = confidenceFor(top.count, top.shareAbility, 10, 6, 55, 40);
    if (conf === 'low') continue;
    const meta = abilityMeta(ab.ability);
    const agent = agentLabel(top.agent || meta.agent);
    const counter = fill(COUNTERS[ab.ability] || COUNTER_DEFAULT, { callout: top.callout });
    const mTitle = mapTitle(top.map);
    reads.push({
      id: `util-${top.map}-${ab.ability}-${top.calloutId || 'x'}`,
      category: 'utility', tab: 'utility', confidence: conf, map: top.map,
      priority: Math.round(top.count * (top.shareAbility / 100) * (conf === 'strong' ? 12 : conf === 'emerging' ? 9 : 6)),
      sample: top.count,
      title: `${mTitle}: ${ab.abilityName} locked on ${top.callout}`,
      statement: `On ${mTitle}, ${teamName}'s ${agent} places ${ab.abilityName} at ${top.callout} in ${top.shareAbility.toFixed(0)}% of tracked casts (${top.count}/${mapTot.casts}) — ${top.rounds} of ${mapTot.rounds} rounds with a cast.`,
      evidence: [
        `${top.count} of ${mapTot.casts} ${ab.abilityName} casts on ${mTitle} land at ${top.callout}`,
        `${top.rounds} rounds with a cast there · top side: ${topEntries(top.sides, 1).map(([k, v]) => `${k} ${v}`).join('') || 'n/a'}`,
        baseEvidence,
      ],
      counter,
      highlight: { ability: ab.ability, calloutId: top.calloutId, callout: top.callout, map: top.map },
    });
    // second hotspot on the same map if notable
    const second = cand.list[1];
    if (second && second.count >= 4 && second.shareAbility >= 25) {
      reads.push({
        id: `util-${second.map}-${ab.ability}-${second.calloutId || 'y'}`,
        category: 'utility', tab: 'utility', confidence: confidenceFor(second.count, second.shareAbility, 10, 6, 50, 35), map: second.map,
        priority: Math.round(second.count * (second.shareAbility / 100) * 5),
        sample: second.count,
        title: `${mapTitle(second.map)}: ${ab.abilityName} secondary at ${second.callout}`,
        statement: `On ${mapTitle(second.map)}, ${agentLabel(second.agent || meta.agent)} also drops ${ab.abilityName} at ${second.callout} (${second.count}/${mapTot.casts} casts, ${second.shareAbility.toFixed(0)}%).`,
        evidence: [`${second.count} of ${mapTot.casts} casts on ${mapTitle(second.map)}`, baseEvidence],
        counter: fill(COUNTERS[ab.ability] || COUNTER_DEFAULT, { callout: second.callout }),
        highlight: { ability: ab.ability, calloutId: second.calloutId, callout: second.callout, map: second.map },
      });
    }
  }

  // site concentration of placeable utility (dominant map only)
  const placeableCasts = u.placements.filter((p) => PLACEABLE_ABILITIES.includes(p.ability));
  const pm = {};
  for (const p of placeableCasts) pm[p.map] = (pm[p.map] || 0) + 1;
  const domMap = Object.entries(pm).sort((a, b) => b[1] - a[1])[0]?.[0];
  const siteCounts = { A: 0, B: 0 };
  for (const p of placeableCasts) if (p.map === domMap && p.site && siteCounts[p.site] != null) siteCounts[p.site] += 1;
  const siteTot = siteCounts.A + siteCounts.B;
  if (domMap && siteTot >= 10 && Math.abs(siteCounts.A - siteCounts.B) / siteTot >= 0.3) {
    const heavy = siteCounts.A >= siteCounts.B ? 'A' : 'B';
    const light = heavy === 'A' ? 'B' : 'A';
    reads.push({
      id: 'util-site-lean', category: 'utility', tab: 'utility', map: domMap,
      confidence: confidenceFor(siteTot, (Math.max(siteCounts.A, siteCounts.B) / siteTot) * 100, 30, 16, 65, 58),
      priority: 24,
      sample: siteTot,
      title: `${mapTitle(domMap)}: placeable setup leans to site ${heavy}`,
      statement: `On ${mapTitle(domMap)}, ${pct(siteCounts[heavy], siteTot).toFixed(0)}% of mapped placeable utility (${siteCounts[heavy]}/${siteTot}) lands on site ${heavy}; site ${light} gets ${siteCounts[light]}.`,
      evidence: [`Site A ${siteCounts.A} · Site B ${siteCounts.B} placeable casts on ${mapTitle(domMap)}`, baseEvidence],
      counter: `Default your untested entries to site ${light} while keeping one anchor on ${heavy}; force the stacked utility to rotate before it is set up.`,
      highlight: { site: heavy, map: domMap },
    });
  }

  // ---------------- Operator reads ----------------
  if (o.opRounds >= 4) {
    const conf = o.opRounds >= 12 ? 'strong' : o.opRounds >= 7 ? 'emerging' : 'thin';
    const th = o.topHolder;
    const topSetup = o.setups[0];
    if (th && th.share >= 60) {
      reads.push({
        id: 'op-holder', category: 'operator', tab: 'operator', confidence: conf,
        priority: 26 + Math.round(o.opRounds * 0.6),
        sample: o.opRounds,
        title: `${th.name} is the Operator anchor`,
        statement: `${teamName} buys the Operator in ${o.opRate.toFixed(0)}% of rounds (${o.opRounds}/${o.rounds}; ${o.opFullRate.toFixed(0)}% of full buys). ${th.name} (${agentLabel(th.agent)}) holds it in ${th.share.toFixed(0)}% of those rounds.`,
        evidence: [
          `${o.opRounds} Operator rounds · ${o.holders.length} holder(s)`,
          `Defense full-buy Op rate ${pct(o.bySide.defense.opFull, o.bySide.defense.fullRounds).toFixed(0)}% · Attack ${pct(o.bySide.attack.opFull, o.bySide.attack.fullRounds).toFixed(0)}%`,
          baseEvidence,
        ],
        counter: `Force ${th.name}'s Operator off the angle with a smoke/flash before taking the duel; track their wallet — an eco loss on defense delays the Op buy.`,
        highlight: { holderId: th.playerId },
      });
    }
    if (o.hasGeometry && topSetup) {
      if (o.forwardShare >= 55) {
        reads.push({
          id: 'op-forward', category: 'operator', tab: 'operator', confidence: conf,
          priority: 30 + Math.round(o.forwardShare / 10),
          sample: o.opRounds,
          title: `Forward Operator angle at ${topSetup.callout}`,
          statement: `${o.forwardShare.toFixed(0)}% of ${teamName}'s Operator setups are forward (main/entry). ${o.timing.earlyShare.toFixed(0)}% of first Operator engagements happen inside 0–20s.`,
          evidence: [
            `${o.roles.forward} forward · ${o.roles.anchor} anchor · ${o.roles.mid} mid (${o.opRounds} op rounds)`,
            `First Operator engagement: 0–20s ${o.timing.early} · 20–40s ${o.timing.mid} · 40s+ ${o.timing.late}`,
            baseEvidence,
          ],
          counter: `Respect the early Operator peek at ${topSetup.callout} during 0–20s: open with utility or path away from ${topSetup.callout} for the first 20 seconds, then force the rotate and take the 4v5 elsewhere.`,
          highlight: { calloutId: topSetup.calloutId, callout: topSetup.callout },
        });
      } else if (o.anchorShare >= 60) {
        reads.push({
          id: 'op-anchor', category: 'operator', tab: 'operator', confidence: conf,
          priority: 28 + Math.round(o.anchorShare / 10),
          sample: o.opRounds,
          title: `Passive Operator anchor at ${topSetup.callout}`,
          statement: `${o.anchorShare.toFixed(0)}% of ${teamName}'s Operator setups sit on site/back angles. First Operator engagement: 0–20s ${o.timing.earlyShare.toFixed(0)}%, 20–40s ${o.timing.midShare.toFixed(0)}%, 40s+ ${o.timing.lateShare.toFixed(0)}%.`,
          evidence: [
            `${o.roles.anchor} anchor · ${o.roles.forward} forward (${o.opRounds} op rounds)`,
            `Setup hotspot: ${topSetup.callout} (${topSetup.count}/${o.opRounds})`,
            baseEvidence,
          ],
          counter: `Do not dry-peek ${topSetup.callout}. Default plant with smokes/flashes to strip the anchor hold — the Operator has to re-peek to retake.`,
          highlight: { calloutId: topSetup.calloutId, callout: topSetup.callout },
        });
      }
    }
    if (o.duels.opKills >= 4) {
      reads.push({
        id: 'op-duels', category: 'operator', tab: 'operator', confidence: conf,
        priority: 18 + Math.round(o.duels.opKills * 0.5),
        sample: o.duels.opKills + o.duels.holderDeaths,
        title: `Operator duel output: ${o.duels.opKills} kills / ${o.duels.holderDeaths} deaths`,
        statement: `${teamName}'s Operator holder converts ${o.duels.opKills} Operator kills against ${o.duels.holderDeaths} holder deaths (K/D ${o.duels.kd}) with ${o.duels.firstKills} opening Operator kills.`,
        evidence: [`${o.duels.opKills} Op kills · ${o.duels.holderDeaths} holder deaths`, `Op rounds ${o.opRounds}`, baseEvidence],
        counter: 'Trade the Operator on the swing instead of dry-peeking: double-swing with a flash so the second player gets the refrag.',
        highlight: {},
      });
    }
  }

  // ---------------- Economy & flow reads ----------------
  const flowSample = (n, strong = 14, emerging = 8) => (n >= strong ? 'strong' : n >= emerging ? 'emerging' : 'thin');

  if (f.throws.length >= 2) {
    const maps = {};
    for (const t of f.throws) maps[t.map] = (maps[t.map] || 0) + 1;
    reads.push({
      id: 'flow-throws', category: 'flow', tab: 'flow', confidence: flowSample(f.throws.length, 4, 3),
      priority: 32 + f.throws.length,
      sample: f.throws.length,
      title: `Economy leak: ${f.throws.length} full-buy rounds lost to lighter buys`,
      statement: `${teamName} dropped ${f.throws.length} full-buy rounds against eco/half-buy opponents — ${pct(f.throws.length, f.byTier.full.rounds).toFixed(0)}% of their ${f.byTier.full.rounds} full-buy rounds (${topEntries(maps, 2).map(([k, v]) => `${k} ×${v}`).join(', ')}).`,
      evidence: [
        `Full buy record ${f.byTier.full.wins}/${f.byTier.full.rounds} (${f.byTier.full.rate}%)`,
        `vs eco ${f.fullVs.eco.wins}/${f.fullVs.eco.rounds} · vs half ${f.fullVs.half.wins}/${f.fullVs.half.rounds} · vs full ${f.fullVs.full.wins}/${f.fullVs.full.rounds}`,
        baseEvidence,
      ],
      counter: 'Tighten the full-buy default against saves: slow the first push by 15s, clear with recon/flashes, and stop giving free opening duels to eco stacks.',
      highlight: {},
    });
  }
  if (f.upsets.length >= 2) {
    reads.push({
      id: 'flow-upsets', category: 'flow', tab: 'flow', confidence: flowSample(f.upsets.length, 4, 3),
      priority: 20 + f.upsets.length,
      sample: f.upsets.length,
      title: `Eco conversion: ${f.upsets.length} light-buy upsets`,
      statement: `${teamName} won ${f.upsets.length} rounds as the lighter-buy side (eco/half vs full) — ${pct(f.upsets.length, f.byTier.eco.rounds + f.byTier.half.rounds).toFixed(0)}% of their ${f.byTier.eco.rounds + f.byTier.half.rounds} light-buy rounds.`,
      evidence: [`Eco ${f.byTier.eco.wins}/${f.byTier.eco.rounds} · Half ${f.byTier.half.wins}/${f.byTier.half.rounds}`, baseEvidence],
      counter: 'Respect their eco stacks on site: keep distance, let them come to you, and do not give a cheap first blood on a stacked close-quarter angle.',
      highlight: {},
    });
  }
  if (f.pistols.rounds >= 4) {
    const p = f.pistols;
    let title = null, statement = null;
    if (p.bonusRounds >= 3 && p.bonusRate >= 62) {
      title = `Pistol snowball: ${p.rate.toFixed(0)}% pistol win, ${p.bonusRate.toFixed(0)}% bonus conversion`;
      statement = `${teamName} wins ${p.wins}/${p.rounds} pistols and converts ${p.bonusWins}/${p.bonusRounds} of the following bonus rounds.`;
    } else if (p.bonusRounds >= 3 && p.bonusRate <= 38) {
      title = `Pistol wins slip: ${p.bonusRate.toFixed(0)}% bonus conversion`;
      statement = `${teamName} wins ${p.wins}/${p.rounds} pistols but only ${p.bonusWins}/${p.bonusRounds} of the next round (bonus).`;
    }
    if (title) {
      reads.push({
        id: 'flow-pistol', category: 'flow', tab: 'flow', confidence: flowSample(p.rounds, 8, 5),
        priority: 24,
        sample: p.rounds,
        title, statement,
        evidence: [
          `Pistol rounds ${p.wins}/${p.rounds}`, `After pistol win ${p.bonusWins}/${p.bonusRounds} (${p.bonusRate}%)`,
          `After pistol loss ${p.breakWins}/${p.breakRounds} (${p.breakRate}%)`, baseEvidence,
        ],
        counter: p.bonusRate >= 62
          ? 'If they win the pistol, expect the force/bonus stack next round — mirror with a full buy or a coordinated anti-eco setup rather than a soft half-buy.'
          : 'When they win the pistol they still give the bonus round back: keep a cheap stack alive and take the 2v1 trades on the bonus.',
        highlight: {},
      });
    }
  }
  if (f.firstBlood.forRounds >= 6 && f.firstBlood.againstRounds >= 6) {
    const fb = f.firstBlood;
    if (fb.gap >= 25) {
      reads.push({
        id: 'flow-fb', category: 'flow', tab: 'flow', confidence: flowSample(fb.forRounds + fb.againstRounds, 24, 14),
        priority: 28 + Math.min(12, Math.round(fb.gap / 4)),
        sample: fb.forRounds + fb.againstRounds,
        title: `First-blood dependent: ${fb.forRate.toFixed(0)}% with the opener, ${fb.againstRate.toFixed(0)}% without`,
        statement: `${teamName} wins ${fb.forWins}/${fb.forRounds} rounds when they take the first kill, but only ${fb.againstWins}/${fb.againstRounds} when the opponent opens.`,
        evidence: [`Gap ${fb.gap.toFixed(0)} pts between opening-kill and no-opening-kill win rate`, baseEvidence],
        counter: 'Deny the opening duel: double-swing the first contact, use recon/flash to start rounds, and play for the 4v5 mid-round rather than the opening pick.',
        highlight: {},
      });
    } else if (fb.gap <= 10) {
      reads.push({
        id: 'flow-fb-resilient', category: 'flow', tab: 'flow', confidence: flowSample(fb.forRounds + fb.againstRounds, 24, 14),
        priority: 20,
        sample: fb.forRounds + fb.againstRounds,
        title: `First-blood resilient: still ${fb.againstRate.toFixed(0)}% without the opener`,
        statement: `${teamName} wins ${fb.forWins}/${fb.forRounds} with the first kill and still recovers ${fb.againstWins}/${fb.againstRounds} when losing the opener.`,
        evidence: [`Gap ${fb.gap.toFixed(0)} pts`, baseEvidence],
        counter: 'One first blood is not enough — convert the 5v4 with a fast site hit before their retake structure sets up.',
        highlight: {},
      });
    }
  }
  if (f.clutch.attempts >= 4) {
    const c = f.clutch;
    const strongClutch = c.rate >= 35;
    reads.push({
      id: 'flow-clutch', category: 'flow', tab: 'flow', confidence: flowSample(c.attempts, 10, 6),
      priority: strongClutch ? 22 : 12,
      sample: c.attempts,
      title: strongClutch ? `Clutch-proof: ${c.wins}/${c.attempts} 1vX rounds converted` : `Clutch leak: ${c.wins}/${c.attempts} 1vX rounds converted`,
      statement: `${teamName} reached a 1vX situation in ${c.attempts} rounds and converted ${c.wins} (${c.rate.toFixed(0)}%); opponents converted ${c.conceded} 1vX clutch against them.`,
      evidence: [`Own 1vX ${c.wins}/${c.attempts}`, `Opponent clutch wins conceded ${c.conceded}`, baseEvidence],
      counter: strongClutch
        ? 'Do not leave isolated 1v1s or 1v2s alive — trade to the end and force the last player into a crossfire instead of a clutch duel.'
        : 'If you lose a player early, force the isolation: keep two players together and clear the lone defender last with utility.',
      highlight: {},
    });
  }
  const A = f.sites.A, B = f.sites.B;
  if (A.attack.attempts >= 5 && B.attack.attempts >= 5) {
    const diff = A.attack.rate - B.attack.rate;
    if (Math.abs(diff) >= 25) {
      const hi = diff > 0 ? 'A' : 'B', lo = diff > 0 ? 'B' : 'A';
      const hiS = f.sites[hi].attack, loS = f.sites[lo].attack;
      reads.push({
        id: 'flow-site-attack', category: 'flow', tab: 'flow',
        confidence: confidenceFor(hiS.attempts + loS.attempts, (Math.max(hiS.rate, loS.rate) / 100) * 100, 16, 10, 60, 50),
        priority: 25,
        sample: hiS.attempts + loS.attempts,
        title: `Attack site conversion: site ${hi} ${hiS.rate.toFixed(0)}% vs site ${lo} ${loS.rate.toFixed(0)}%`,
        statement: `When ${teamName} attacks, post-plant rounds on site ${hi} convert ${hiS.wins}/${hiS.attempts} (${hiS.rate.toFixed(0)}%) while site ${lo} converts ${loS.wins}/${loS.attempts} (${loS.rate.toFixed(0)}%).`,
        evidence: [`Site A ${A.attack.wins}/${A.attack.attempts} · Site B ${B.attack.wins}/${B.attack.attempts}`, `Defense hold: A ${A.defense.rate}% (${A.defense.holds}/${A.defense.attempts}) · B ${B.defense.rate}% (${B.defense.holds}/${B.defense.attempts})`, baseEvidence],
        counter: `Shift a body to site ${hi}: their plant-to-win structure is built there — deny the plant with a recon/flash retake package and force them onto site ${lo}.`,
        highlight: { site: hi },
      });
    }
  }
  const sideDiff = f.bySide.attack.rate - f.bySide.defense.rate;
  if (f.bySide.attack.rounds >= 8 && f.bySide.defense.rounds >= 8 && Math.abs(sideDiff) >= 20) {
    const strong = sideDiff > 0 ? 'attack' : 'defense';
    reads.push({
      id: 'flow-side', category: 'flow', tab: 'flow', confidence: flowSample(Math.min(f.bySide.attack.rounds, f.bySide.defense.rounds), 12, 8),
      priority: 21,
      sample: f.bySide.attack.rounds + f.bySide.defense.rounds,
      title: `Side skew: ${strong} side ${Math.max(f.bySide.attack.rate, f.bySide.defense.rate).toFixed(0)}% vs ${Math.min(f.bySide.attack.rate, f.bySide.defense.rate).toFixed(0)}%`,
      statement: `${teamName} wins ${f.bySide.attack.wins}/${f.bySide.attack.rounds} (${f.bySide.attack.rate}%) on attack and ${f.bySide.defense.wins}/${f.bySide.defense.rounds} (${f.bySide.defense.rate}%) on defense.`,
      evidence: [`Attack ${f.bySide.attack.wins}/${f.bySide.attack.rounds} · Defense ${f.bySide.defense.wins}/${f.bySide.defense.rounds}`, baseEvidence],
      counter: sideDiff > 0
        ? 'Their read is attack-sided: win the pistol / bonus to own the attack half, and pre-plan anti-strats for their site executes.'
        : 'Their read is defense-sided: expect a slow, utility-heavy attack and steal the opening rounds with fast mid-round calls.',
      highlight: {},
    });
  }

  reads.sort((a, b) => b.priority - a.priority);
  return reads;
}
