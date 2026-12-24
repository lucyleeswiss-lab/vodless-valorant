/**
 * VODless - SVG chart builders (no external libraries)
 */
export const ABILITY_COLORS = {
  trapwire: '#e3a13b', trademark: '#d0794a', alarmbot: '#4fb3b0', nanoswarm: '#6fbf8b',
  turret: '#7f9cc4', 'arc-rose': '#b28bd9', razorvine: '#d46f8c', default: '#e3a13b',
};

export function abilityColor(id) {
  return ABILITY_COLORS[id] || ABILITY_COLORS.default;
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const ROLE_FILL = {
  site: 'rgba(227,161,59,0.075)', main: '#16202c', entry: '#151e29', link: '#131b26',
  mid: '#121a24', spawn: '#0f161f',
};

/**
 * Schematic map + placements.
 * @param {object} o {mapName, geometry, points, heat, hotspots, mode, color, selectedKey, highlightCalloutId, showLabels}
 */
export function heatmapSVG(o) {
  const geo = o.geometry?.maps?.[String(o.mapName || '').toLowerCase()];
  if (!geo) return genericMapSVG(o);
  const color = o.color || '#e3a13b';
  const parts = [];
  parts.push(`<rect x="0" y="0" width="1000" height="1000" rx="18" fill="#0d141d"/>`);

  // callouts
  for (const c of geo.callouts) {
    const [x0, y0, x1, y1] = c.rect;
    const w = x1 - x0, h = y1 - y0;
    const fill = ROLE_FILL[c.role] || '#121a24';
    const isHL = o.highlightCalloutId && c.id === o.highlightCalloutId;
    parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="14" fill="${fill}" stroke="${isHL ? '#e3a13b' : '#243447'}" stroke-width="${isHL ? 2.5 : 1.2}" data-tip="${esc(c.name)}"/>`);
    if (c.role === 'site') {
      parts.push(`<text x="${x0 + w - 16}" y="${y0 + 54}" text-anchor="end" font-size="54" font-weight="700" fill="rgba(227,161,59,0.30)">${esc(c.site || '')}</text>`);
    }
    const fs = c.role === 'spawn' ? 16 : (w < 105 ? 16 : 19);
    parts.push(`<text x="${x0 + w / 2}" y="${y0 + h / 2 + 6}" text-anchor="middle" font-size="${fs}" font-weight="${c.role === 'site' ? 700 : 600}" fill="${c.role === 'spawn' ? '#6b8096' : '#a7bacc'}" letter-spacing="0.2">${esc(c.name)}</text>`);
  }

  // heat cells
  if (o.mode !== 'dots' && o.heat?.length) {
    const max = Math.max(...o.heat.map((h) => h.n), 1);
    for (const h of o.heat) {
      const op = 0.10 + 0.62 * Math.pow(h.n / max, 0.7);
      parts.push(`<rect x="${h.cx - 25}" y="${h.cy - 25}" width="50" height="50" rx="6" fill="${color}" fill-opacity="${op.toFixed(3)}"/>`);
    }
  }

  // dots
  if (o.mode !== 'heat' && o.points?.length) {
    for (const p of o.points) {
      parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.6" fill="${p.color || color}" fill-opacity="0.9" stroke="#0b0f14" stroke-width="1"/>`);
    }
  }

  // hotspot markers
  if (o.hotspots?.length) {
    const maxC = Math.max(...o.hotspots.map((h) => h.count), 1);
    for (const h of o.hotspots) {
      const r = 9 + Math.sqrt(h.count / maxC) * 16;
      const sel = o.selectedKey && h.key === o.selectedKey;
      const c = h.color || color;
      parts.push(`<g class="hotspot" data-hotspot="${esc(h.key)}" data-tip="${esc(h.tip || h.callout || '')}" style="cursor:pointer">`);
      parts.push(`<circle cx="${h.x.toFixed(1)}" cy="${h.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${c}" fill-opacity="0.9" stroke="${sel ? '#ffffff' : '#0b0f14'}" stroke-width="${sel ? 3 : 2}"/>`);
      parts.push(`<text x="${h.x.toFixed(1)}" y="${(h.y - r - 7).toFixed(1)}" text-anchor="middle" font-size="21" font-weight="750" fill="#f4f8fc" stroke="#0b0f14" stroke-width="4" paint-order="stroke">${h.count}</text>`);
      parts.push(`</g>`);
    }
  }
  return `<svg viewBox="50 0 900 1000" class="map-svg" role="img" aria-label="Tactical map with placements">${parts.join('')}</svg>`;
}

function genericMapSVG(o) {
  const color = o.color || '#e3a13b';
  const parts = [];
  parts.push(`<rect x="0" y="0" width="1000" height="1000" rx="18" fill="#0d141d" stroke="#243447" stroke-width="1.5"/>`);
  for (let i = 100; i < 1000; i += 100) {
    parts.push(`<line x1="${i}" y1="0" x2="${i}" y2="1000" stroke="#1a2634" stroke-width="1"/>`);
    parts.push(`<line x1="0" y1="${i}" x2="1000" y2="${i}" stroke="#1a2634" stroke-width="1"/>`);
  }
  if (o.mode !== 'dots' && o.heat?.length) {
    const max = Math.max(...o.heat.map((h) => h.n), 1);
    for (const h of o.heat) {
      parts.push(`<rect x="${h.cx - 25}" y="${h.cy - 25}" width="50" height="50" rx="7" fill="${color}" fill-opacity="${(0.10 + 0.62 * Math.pow(h.n / max, 0.7)).toFixed(3)}"/>`);
    }
  }
  if (o.mode !== 'heat' && o.points?.length) {
    for (const p of o.points) {
      parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="${p.color || color}" fill-opacity="0.9" stroke="#0b0f14" stroke-width="1"/>`);
    }
  }
  parts.push(`<text x="500" y="492" text-anchor="middle" font-size="30" font-weight="700" fill="rgba(147,167,188,0.55)">CALLOUT SCHEMATIC NOT CALIBRATED</text>`);
  parts.push(`<text x="500" y="530" text-anchor="middle" font-size="20" fill="rgba(147,167,188,0.5)">Positions are normalized to the map bounds · sectors A1–E5</text>`);
  return `<svg viewBox="50 0 900 1000" class="map-svg" role="img" aria-label="Normalized position plot (no schematic for this map)">${parts.join('')}</svg>`;
}

/**
 * Donut chart. segments: [{label, value, color}]
 */
export function donutSVG(segments, { size = 168, thickness = 22, centerTop = '', centerBottom = '' } = {}) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2, cy = size / 2;
  let acc = 0;
  const parts = [`<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="donut">`];
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1b2836" stroke-width="${thickness}"/>`);
  for (const s of segments) {
    const frac = s.value / total;
    const dash = frac * c;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${thickness}" stroke-dasharray="${dash.toFixed(2)} ${(c - dash).toFixed(2)}" stroke-dashoffset="${(-acc * c).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" stroke-linecap="butt"/>`);
    acc += frac;
  }
  if (centerTop) parts.push(`<text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="26" font-weight="700" fill="#e9f0f8">${esc(centerTop)}</text>`);
  if (centerBottom) parts.push(`<text x="${cx}" y="${cy + 20}" text-anchor="middle" font-size="11" fill="#8ba0b6" letter-spacing="0.8">${esc(centerBottom)}</text>`);
  parts.push('</svg>');
  return parts.join('');
}

/**
 * Horizontal bar list (HTML). items: [{label, value, sub, color, active}]
 */
export function barListHTML(items, { max, fmt = (v) => v, empty = 'No data' } = {}) {
  if (!items.length) return `<div class="empty">${esc(empty)}</div>`;
  const m = max || Math.max(...items.map((i) => i.value), 1);
  return `<div class="barlist">${items.map((it) => `
    <div class="barrow${it.active ? ' active' : ''}" ${it.attr || ''}>
      <div class="barrow-label">${esc(it.label)}${it.sub ? `<span class="barrow-sub">${esc(it.sub)}</span>` : ''}</div>
      <div class="barrow-track"><div class="barrow-fill" style="width:${Math.max(2, (it.value / m) * 100).toFixed(1)}%;background:${it.color || 'var(--accent)'}"></div></div>
      <div class="barrow-val">${esc(fmt(it.value))}</div>
    </div>`).join('')}</div>`;
}

export function sparkStrip(items) {
  // small vertical bars: items [{label, value, sub, color}]
  const max = Math.max(...items.map((i) => i.value), 1);
  return `<div class="strip">${items.map((it) => `
    <div class="strip-col" title="${esc(it.label)}: ${esc(it.value)}">
      <div class="strip-val">${esc(it.value)}</div>
      <div class="strip-barwrap"><div class="strip-bar" style="height:${Math.max(4, (it.value / max) * 100).toFixed(1)}%;background:${it.color || 'var(--accent)'}"></div></div>
      <div class="strip-label">${esc(it.label)}</div>
    </div>`).join('')}</div>`;
}

export function pctBar(value, color = 'var(--accent)') {
  return `<div class="pctbar"><div class="pctbar-fill" style="width:${Math.max(0, Math.min(100, value)).toFixed(1)}%;background:${color}"></div></div>`;
}
