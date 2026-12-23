import {
  loadFullCatalogue,
  loadSocrates,
  closestApproach,
  propagateObject,
  getLocalTimeZone,
  getTimeDisplayMode,
  setTimeDisplayMode,
  formatDisplayDateTime,
  formatDisplayTimeOnly,
  toDateTimeLocalInputValue,
  parseUserDateTimeInput
} from './orbital-core.js';
import { createOrbitalScene } from './orbital-scene.js';
import { mountAiAnalyst } from './ai-analyst.js';
import { initOrbitalTransitions } from './orbital-transitions.js';

const el = (id) => document.getElementById(id);

el('menuBtn')?.addEventListener('click', () => {
  const nav = el('crNav');
  const open = nav.classList.toggle('open');
  el('menuBtn').setAttribute('aria-expanded', String(open));
});

// Mini 3D orbital pair view
const pairScene = createOrbitalScene(el('pairCanvas'));
pairScene.camera.position.set(0, 1.8, 6.2);
initOrbitalTransitions({
  page: 'traffic',
  onArrive: (mode) => {
    if (mode === 'traffic') {
      pairScene.playEntryFlight('traffic');
    }
  }
});
let pairMarkers = [];
let pairLineGroup = null;
let pairSeries = [];
let pairCurrentDate = new Date();

function renderPairScene(objA, objB, caResult) {
  if (pairLineGroup) {
    pairScene.root.remove(pairLineGroup);
    pairLineGroup.traverse?.((n) => { n.geometry?.dispose(); n.material?.dispose(); });
    pairLineGroup = null;
  }
  pairMarkers.forEach((m) => pairScene.root.remove(m));
  pairMarkers = [];

  if (!caResult?.series?.length) return;
  pairSeries = caResult.series;
  const group = pairScene.root.clone(false);
  group.position.set(0, 0, 0);
  group.rotation.set(0, 0, 0);
  group.scale.set(1, 1, 1);

  const ptsA = caResult.series.map((s) => s.stateA.position);
  const ptsB = caResult.series.map((s) => s.stateB.position);
  pairScene.addOrbitLine(ptsA, 0x38d9f5, 0.9, group, false);
  pairScene.addOrbitLine(ptsB, 0xf59e0b, 0.9, group, false);

  const closest = caResult.closest;
  if (closest?.stateA && closest?.stateB) {
    pairScene.addDashedOrbitLine([closest.stateA.position, closest.stateB.position], 0xfb7185, 0.95, group, 0.08, 0.06);
  }
  pairScene.root.add(group);
  pairLineGroup = group;

  const mA = pairScene.addMarker(objA, 0x38d9f5, 0.9);
  const mB = pairScene.addMarker(objB, 0xf59e0b, 0.9);
  pairMarkers = [mA, mB];
  pairCurrentDate = closest?.date || new Date();
  updatePairMarkers(pairCurrentDate);
}

function updatePairMarkers(date) {
  if (!pairMarkers.length) return;
  pairCurrentDate = date;
  pairMarkers.forEach((m) => {
    const st = propagateObject(m.userData.object, date);
    if (st?.position) m.position.copy(pairScene.toSceneVector(st.position));
  });
}

(function animatePair() {
  pairScene.render(pairCurrentDate);
  requestAnimationFrame(animatePair);
})();

// State
let timeMode = getTimeDisplayMode();
let catalogData = null;
let allObjects = [];
let socratesEvents = [];
let lastCaResult = null;
let lastCaPair = null;
let altMode = 'leo';
let lastAltBins = [];
let lastIncBins = [];
let lastCountryBins = [];
let lastSepSeries = [];

function syncTaTimeUI() {
  const btn = el('taTzToggleBtn');
  if (btn) {
    btn.textContent = timeMode === 'utc' ? 'Local' : 'UTC';
    btn.title = timeMode === 'utc' ? `Switch to local time (${getLocalTimeZone()})` : 'Switch display to UTC';
  }
  const lbl = el('caStartLabel');
  if (lbl) {
    lbl.textContent = timeMode === 'utc' ? 'Start (UTC)' : `Start (${getLocalTimeZone()})`;
  }
  const socHdr = el('socTcaHeader');
  if (socHdr) {
    socHdr.textContent = timeMode === 'utc' ? 'TCA (UTC)' : `TCA (${getLocalTimeZone()})`;
  }
}

// Canvas DPI helper
function prepCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(canvas.clientWidth || 300, 1);
  const h = Math.max(canvas.clientHeight || 200, 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawBarChart(canvas, bins, { color = '#38d9f5', hoverIndex = -1, xSuffix = '', maxLabels = 6 } = {}) {
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  if (!bins.length) {
    ctx.fillStyle = '#7e98b0';
    ctx.font = '12px Inter, sans-serif';
    ctx.fillText('No catalogue data loaded.', 16, h / 2);
    return { padL: 42, padR: 12, padT: 14, padB: 28, plotW: w - 54, plotH: h - 42 };
  }
  const padL = 42, padR = 14, padT = 14, padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(...bins.map((b) => b.count), 1);

  // Horizontal grid lines
  ctx.strokeStyle = 'rgba(116,192,226,0.12)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#7e98b0';
  ctx.font = '10.5px JetBrains Mono, monospace';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 3; i += 1) {
    const y = padT + (plotH * i) / 3;
    const val = Math.round(maxVal * (1 - i / 3));
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillText(val >= 1000 ? `${(val / 1000).toFixed(1)}k` : String(val), padL - 7, y + 3.5);
  }

  const slotW = plotW / bins.length;
  const barW = Math.max(3, slotW * 0.72);
  bins.forEach((b, i) => {
    const bh = (b.count / maxVal) * plotH;
    const x = padL + i * slotW + (slotW - barW) / 2;
    const y = padT + plotH - bh;
    const grad = ctx.createLinearGradient(0, y, 0, padT + plotH);
    if (i === hoverIndex) {
      grad.addColorStop(0, '#9bf2ff');
      grad.addColorStop(1, color);
    } else {
      grad.addColorStop(0, color);
      grad.addColorStop(1, color === '#f59e0b' ? 'rgba(180,83,9,0.45)' : 'rgba(8,145,178,0.45)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    const r = Math.min(3, barW / 2, bh / 2);
    ctx.roundRect(x, y, barW, bh, [r, r, 0, 0]);
    ctx.fill();
  });

  // X labels
  ctx.fillStyle = '#8aa4bc';
  ctx.textAlign = 'center';
  ctx.font = '10.5px JetBrains Mono, monospace';
  const step = Math.max(1, Math.ceil(bins.length / maxLabels));
  for (let i = 0; i < bins.length; i += step) {
    const x = padL + i * slotW + slotW / 2;
    ctx.fillText(`${bins[i].shortLabel || bins[i].label}${xSuffix}`, x, h - 8);
  }
  return { padL, padR, padT, padB, plotW, plotH };
}

function wireBarHover(canvas, tooltipEl, getBins, drawFn, fmt) {
  canvas.addEventListener('pointermove', (e) => {
    const bins = getBins();
    if (!bins.length) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const padL = 42, padR = 14;
    const plotW = rect.width - padL - padR;
    const idx = Math.floor(((x - padL) / plotW) * bins.length);
    if (idx < 0 || idx >= bins.length) {
      tooltipEl.hidden = true;
      drawFn(-1);
      return;
    }
    drawFn(idx);
    const info = fmt(bins[idx]);
    tooltipEl.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = info.title;
    tooltipEl.append(strong);
    info.lines.forEach((line) => {
      const s = document.createElement('span');
      s.textContent = line;
      tooltipEl.append(s);
    });
    tooltipEl.hidden = false;
    tooltipEl.style.left = `${Math.min(Math.max(x + 12, 8), rect.width - 170)}px`;
    tooltipEl.style.top = `${Math.max(y - 54, 8)}px`;
  });
  canvas.addEventListener('pointerleave', () => {
    tooltipEl.hidden = true;
    drawFn(-1);
  });
}

function buildAltitudeBins(mode) {
  if (mode === 'leo') {
    const edges = [];
    for (let a = 200; a <= 2000; a += 100) edges.push(a);
    const bins = edges.slice(0, -1).map((lo) => ({ lo, hi: lo + 100, label: `${lo}–${lo + 100} km`, shortLabel: `${lo}`, count: 0 }));
    for (const o of allObjects) {
      const alt = o.meanElements?.meanAltKm;
      if (!Number.isFinite(alt) || alt < 200 || alt >= 2000) continue;
      const idx = Math.min(bins.length - 1, Math.floor((alt - 200) / 100));
      bins[idx].count += 1;
    }
    return bins;
  }
  const defs = [
    { label: '<400 km', shortLabel: '<400', test: (a) => a < 400 },
    { label: '400–600 km', shortLabel: '400', test: (a) => a >= 400 && a < 600 },
    { label: '600–800 km', shortLabel: '600', test: (a) => a >= 600 && a < 800 },
    { label: '800–1200 km', shortLabel: '800', test: (a) => a >= 800 && a < 1200 },
    { label: '1200–2000 km', shortLabel: '1.2k', test: (a) => a >= 1200 && a < 2000 },
    { label: 'MEO (2–35k)', shortLabel: 'MEO', test: (a) => a >= 2000 && a < 35000 },
    { label: 'GEO (~35.8k)', shortLabel: 'GEO', test: (a) => a >= 35000 && a < 36800 },
    { label: 'HEO / >36.8k', shortLabel: '>GEO', test: (a) => a >= 36800 }
  ].map((d) => ({ ...d, count: 0 }));
  for (const o of allObjects) {
    const alt = o.meanElements?.meanAltKm;
    if (!Number.isFinite(alt)) continue;
    const hit = defs.find((d) => d.test(alt));
    if (hit) hit.count += 1;
  }
  return defs;
}

function buildInclinationBins() {
  const bins = Array.from({ length: 12 }, (_, i) => ({
    lo: i * 15,
    hi: (i + 1) * 15,
    label: `${i * 15}°–${(i + 1) * 15}°`,
    shortLabel: `${i * 15}°`,
    count: 0
  }));
  for (const o of allObjects) {
    const inc = o.meanElements?.inclinationDeg;
    if (!Number.isFinite(inc)) continue;
    const idx = Math.min(bins.length - 1, Math.max(0, Math.floor(inc / 15)));
    bins[idx].count += 1;
  }
  return bins;
}

function buildCountryBins() {
  const map = new Map();
  for (const o of allObjects) {
    if (o.objectType !== 'DEBRIS' && o.objectType !== 'ROCKET BODY') continue;
    const c = o.country || 'UNKNOWN';
    map.set(c, (map.get(c) || 0) + 1);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([label, count]) => ({ label, shortLabel: label.slice(0, 6), count }));
}

function drawDonutChart() {
  const total = Math.max(allObjects.length, 1);
  const groups = [
    { label: 'Starlink', param: 'Starlink', color: '#38d9f5', count: allObjects.filter((o) => o.constellation === 'Starlink').length },
    { label: 'OneWeb', param: 'OneWeb', color: '#f59e0b', count: allObjects.filter((o) => o.constellation === 'OneWeb').length },
    { label: 'GNSS', param: 'GPS', color: '#34d399', count: allObjects.filter((o) => ['GPS', 'Galileo', 'GLONASS', 'BeiDou'].includes(o.constellation)).length },
    { label: 'Debris & R/B', param: 'Debris', color: '#fb7185', count: allObjects.filter((o) => o.objectType === 'DEBRIS' || o.objectType === 'ROCKET BODY').length }
  ];
  const assigned = groups.reduce((acc, g) => acc + g.count, 0);
  groups.push({ label: 'Other', param: 'Other', color: '#93c5fd', count: Math.max(0, allObjects.length - assigned) });

  const svg = el('donutSvg');
  const legend = el('donutLegend');
  svg.replaceChildren();
  legend.replaceChildren();

  const ns = 'http://www.w3.org/2000/svg';
  const r = 56;
  const cx = 77, cy = 77;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  groups.forEach((g) => {
    const frac = g.count / total;
    if (frac <= 0) return;
    const len = frac * circ;
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', String(cx));
    circle.setAttribute('cy', String(cy));
    circle.setAttribute('r', String(r));
    circle.setAttribute('fill', 'none');
    circle.setAttribute('stroke', g.color);
    circle.setAttribute('stroke-width', '24');
    circle.setAttribute('stroke-dasharray', `${Math.max(len - 1.5, 1)} ${circ}`);
    circle.setAttribute('stroke-dashoffset', String(-offset));
    circle.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
    circle.setAttribute('class', 'ta-donut-slice');
    circle.setAttribute('tabindex', '0');
    circle.setAttribute('role', 'link');
    circle.setAttribute('aria-label', `${g.label}: ${g.count.toLocaleString()} (${(frac * 100).toFixed(1)}%) — Open in Visualiser`);
    const go = () => { window.location.href = `/visualiser?constellation=${encodeURIComponent(g.param)}`; };
    circle.addEventListener('click', go);
    circle.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    svg.append(circle);
    offset += len;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ta-legend-btn';
    btn.addEventListener('click', go);
    const left = document.createElement('span');
    left.className = 'ta-legend-left';
    const sw = document.createElement('span');
    sw.className = 'ta-legend-swatch';
    sw.style.background = g.color;
    const name = document.createElement('span');
    name.textContent = g.label;
    left.append(sw, name);
    const pct = document.createElement('span');
    pct.className = 'ta-legend-pct';
    pct.textContent = `${(frac * 100).toFixed(1)}%`;
    btn.append(left, pct);
    legend.append(btn);
  });

  const centerText = document.createElementNS(ns, 'text');
  centerText.setAttribute('x', String(cx));
  centerText.setAttribute('y', String(cy - 2));
  centerText.setAttribute('text-anchor', 'middle');
  centerText.setAttribute('fill', '#f4fbff');
  centerText.setAttribute('font-size', '18');
  centerText.setAttribute('font-family', 'JetBrains Mono, monospace');
  centerText.setAttribute('font-weight', '600');
  centerText.textContent = allObjects.length >= 1000 ? `${(allObjects.length / 1000).toFixed(1)}k` : String(allObjects.length);
  const centerSub = document.createElementNS(ns, 'text');
  centerSub.setAttribute('x', String(cx));
  centerSub.setAttribute('y', String(cy + 14));
  centerSub.setAttribute('text-anchor', 'middle');
  centerSub.setAttribute('fill', '#7e98b0');
  centerSub.setAttribute('font-size', '10');
  centerSub.setAttribute('font-family', 'Inter, sans-serif');
  centerSub.textContent = 'objects';
  svg.append(centerText, centerSub);
}

function redrawAlt(hoverIdx = -1) {
  drawBarChart(el('altChart'), lastAltBins, { color: '#38d9f5', hoverIndex: hoverIdx, maxLabels: altMode === 'leo' ? 6 : 8 });
}
function redrawInc(hoverIdx = -1) {
  drawBarChart(el('incChart'), lastIncBins, { color: '#34d399', hoverIndex: hoverIdx, maxLabels: 6 });
}
function redrawCountry(hoverIdx = -1) {
  drawBarChart(el('countryChart'), lastCountryBins, { color: '#f59e0b', hoverIndex: hoverIdx, maxLabels: 8 });
}

wireBarHover(el('altChart'), el('altTooltip'), () => lastAltBins, redrawAlt, (b) => {
  const total = Math.max(allObjects.length, 1);
  return {
    title: b.label,
    lines: [`~${b.count.toLocaleString()} objects`, `${((b.count / total) * 100).toFixed(1)}% of catalogue`]
  };
});
wireBarHover(el('incChart'), el('incTooltip'), () => lastIncBins, redrawInc, (b) => ({
  title: `Inclination ${b.label}`,
  lines: [`${b.count.toLocaleString()} objects`]
}));
wireBarHover(el('countryChart'), el('countryTooltip'), () => lastCountryBins, redrawCountry, (b) => ({
  title: `Code: ${b.label}`,
  lines: [`${b.count.toLocaleString()} debris & R/B`]
}));

document.querySelectorAll('[data-alt-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    altMode = btn.dataset.altMode;
    document.querySelectorAll('[data-alt-mode]').forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-selected', String(b === btn));
    });
    lastAltBins = buildAltitudeBins(altMode);
    redrawAlt();
  });
});

// Separation over time chart
function drawSepChart(hoverIdx = -1) {
  const canvas = el('sepChart');
  const { ctx, w, h } = prepCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  if (!lastSepSeries.length) return;
  const padL = 52, padR = 16, padT = 16, padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxD = Math.max(...lastSepSeries.map((s) => s.separationKm), 1);

  ctx.strokeStyle = 'rgba(116,192,226,0.12)';
  ctx.fillStyle = '#7e98b0';
  ctx.font = '10.5px JetBrains Mono, monospace';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 3; i += 1) {
    const y = padT + (plotH * i) / 3;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    ctx.fillText(`${Math.round(maxD * (1 - i / 3))} km`, padL - 7, y + 3.5);
  }

  ctx.strokeStyle = '#38d9f5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  const denom = Math.max(1, lastSepSeries.length - 1);
  lastSepSeries.forEach((s, i) => {
    const x = padL + (i / denom) * plotW;
    const y = padT + plotH - (s.separationKm / maxD) * plotH;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();

  if (hoverIdx >= 0 && lastSepSeries[hoverIdx]) {
    const s = lastSepSeries[hoverIdx];
    const x = padL + (hoverIdx / denom) * plotW;
    const y = padT + plotH - (s.separationKm / maxD) * plotH;
    ctx.fillStyle = '#fb7185';
    ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
  }
}

el('sepChart').addEventListener('pointermove', (e) => {
  if (!lastSepSeries.length) return;
  const rect = e.target.getBoundingClientRect();
  const plotW = Math.max(1, rect.width - 68);
  const x = e.clientX - rect.left;
  const idx = Math.min(lastSepSeries.length - 1, Math.max(0, Math.round(((x - 52) / plotW) * Math.max(0, lastSepSeries.length - 1))));
  drawSepChart(idx);
  const s = lastSepSeries[idx];
  const tip = el('sepTooltip');
  tip.replaceChildren();
  const st = document.createElement('strong');
  st.textContent = `${s.separationKm.toFixed(2)} km separation`;
  const sp = document.createElement('span');
  sp.textContent = `${formatDisplayTimeOnly(s.date, { mode: timeMode })} · ${s.relativeVelocityKmS.toFixed(2)} km/s`;
  tip.append(st, sp);
  tip.hidden = false;
  tip.style.left = `${Math.min(Math.max(x + 12, 8), rect.width - 190)}px`;
  tip.style.top = '12px';
});
el('sepChart').addEventListener('pointerleave', () => {
  el('sepTooltip').hidden = true;
  drawSepChart(-1);
});

el('sepScrub').addEventListener('input', (e) => {
  if (!lastSepSeries.length) return;
  const idx = Math.min(lastSepSeries.length - 1, Math.round((Number(e.target.value) / 100) * (lastSepSeries.length - 1)));
  const s = lastSepSeries[idx];
  el('sepScrubVal').textContent = `${formatDisplayTimeOnly(s.date, { mode: timeMode })} · ${s.separationKm.toFixed(2)} km`;
  updatePairMarkers(s.date);
  drawSepChart(idx);
});

// Pair Selectors & Closest Approach
function populatePairSelect(selectEl, query = '', preferredId = '') {
  const q = query.trim().toLowerCase();
  const pool = q
    ? allObjects.filter((o) => o.name.toLowerCase().includes(q) || String(o.id).includes(q))
    : allObjects;
  const shown = pool.slice(0, 120);
  selectEl.replaceChildren();
  for (const o of shown) {
    const opt = document.createElement('option');
    opt.value = o.id;
    opt.textContent = `${o.name} (${o.id})`;
    selectEl.append(opt);
  }
  if (preferredId && allObjects.some((o) => String(o.id) === String(preferredId))) {
    if (!Array.from(selectEl.options).some((op) => op.value === String(preferredId))) {
      const target = allObjects.find((o) => String(o.id) === String(preferredId));
      const opt = document.createElement('option');
      opt.value = target.id;
      opt.textContent = `${target.name} (${target.id})`;
      selectEl.prepend(opt);
    }
    selectEl.value = String(preferredId);
  }
}

el('searchA').addEventListener('input', () => populatePairSelect(el('selectA'), el('searchA').value));
el('searchB').addEventListener('input', () => populatePairSelect(el('selectB'), el('searchB').value));

function runClosestApproach() {
  const idA = el('selectA').value;
  const idB = el('selectB').value;
  const objA = allObjects.find((o) => String(o.id) === String(idA));
  const objB = allObjects.find((o) => String(o.id) === String(idB));
  if (!objA || !objB) return;
  if (objA.id === objB.id) {
    el('caStatusMsg').textContent = 'Select two distinct objects to compute separation.';
    return;
  }
  const startRaw = el('caStart').value;
  const start = startRaw ? parseUserDateTimeInput(startRaw, timeMode) : new Date();
  const hours = Number(el('caHours').value) || 6;

  try {
    // Adaptive sampling (null -> auto step from faster orbital period) + multi-minima refinement
    const result = closestApproach(objA, objB, start, hours * 3600, null);
    lastCaResult = result;
    lastCaPair = { objA, objB };
    const meta = result.searchMeta || {};
    el('caNameA').textContent = objA.name;
    el('caNameB').textContent = objB.name;
    el('caMinDist').textContent = `${result.closest.separationKm.toFixed(2)} km`;
    el('caRelSpeed').textContent = `${result.closest.relativeVelocityKmS.toFixed(3)} km/s`;
    el('caTca').textContent = formatDisplayDateTime(result.closest.date, { mode: timeMode });
    el('caEpochs').textContent = `A: ${objA.epoch ? formatDisplayDateTime(objA.epoch, { mode: timeMode, includeSeconds: false }) : '—'} · B: ${objB.epoch ? formatDisplayDateTime(objB.epoch, { mode: timeMode, includeSeconds: false }) : '—'}`;
    el('caStatusMsg').textContent = `Adaptive grid: ${meta.sampleCount ?? '—'} samples (~${Number(meta.searchResolutionSeconds || 0).toFixed(0)}s step), ${meta.candidatesRefined ?? 1}/${meta.candidatesFound ?? 1} local minima refined${meta.propagationFailures ? `, ${meta.propagationFailures} skipped` : ''}. Geometric screening only — not covariance Pc.`;
    el('caOpenVisLink').href = `/visualiser?select=${encodeURIComponent(objA.id)}`;

    lastSepSeries = result.series;
    el('sepCard').hidden = false;
    el('sepReadout').textContent = `Min ${result.closest.separationKm.toFixed(2)} km at ${formatDisplayTimeOnly(result.closest.date, { mode: timeMode })}`;
    el('sepScrubVal').textContent = formatDisplayTimeOnly(result.series[0].date, { mode: timeMode });
    drawSepChart();
    renderPairScene(objA, objB, result);
  } catch (err) {
    el('caStatusMsg').textContent = err?.message || 'Unable to propagate pair.';
  }
}

el('computeCaBtn').addEventListener('click', runClosestApproach);

// SOCRATES Rendering
function renderSocrates(payload) {
  const list = el('socratesList');
  const modalBody = el('socModalBody');
  list.replaceChildren();
  modalBody.replaceChildren();
  socratesEvents = Array.isArray(payload?.events) ? payload.events : [];

  if (!socratesEvents.length) {
    el('socSourceTag').textContent = payload?.warning ? 'Provider feed unavailable' : 'No events returned';
    const p = document.createElement('p');
    p.className = 'field-note';
    p.textContent = payload?.warning || 'No SOCRATES conjunction events available. Configure KEEPTRACK_API_KEY in server secrets for live KeepTrack V4 conjunction alerts.';
    list.append(p);
    el('kpiClose').textContent = '0';
    el('socViewAllBtn').hidden = true;
    return;
  }

  const closeCount = socratesEvents.filter((e) => Number(e.MIN_RNG ?? e.minRange ?? 999) < 10).length;
  el('kpiClose').textContent = closeCount.toLocaleString();
  el('socSourceTag').textContent = `KeepTrack V4 SOCRATES · ${socratesEvents.length} events`;

  const top3 = socratesEvents.slice(0, 3);
  top3.forEach((ev) => {
    const row = document.createElement('div');
    row.className = 'ta-soc-row';
    const main = document.createElement('div');
    main.className = 'ta-soc-main';
    const tca = document.createElement('div');
    tca.className = 'ta-soc-tca';
    const tcaRaw = ev.TOCA || ev.TCA || ev.tca || '';
    tca.textContent = `▲ TCA: ${tcaRaw ? formatDisplayDateTime(tcaRaw, { mode: timeMode, includeSeconds: false }) : '—'}`;
    const objs = document.createElement('div');
    objs.className = 'ta-soc-objs';
    const n1 = ev.SAT1_NAME || ev.OBJECT_NAME_1 || ev.name1 || ev.SAT1 || 'Obj 1';
    const n2 = ev.SAT2_NAME || ev.OBJECT_NAME_2 || ev.name2 || ev.SAT2 || 'Obj 2';
    objs.textContent = `${n1} ↔ ${n2}`;
    main.append(tca, objs);

    const right = document.createElement('div');
    right.className = 'ta-soc-right';
    const prob = document.createElement('span');
    prob.className = 'ta-soc-prob';
    const pVal = Number(ev.MAX_PROB ?? ev.maxProb);
    prob.textContent = Number.isFinite(pVal) ? `Prob: ${pVal >= 0.01 ? pVal.toFixed(2) : pVal.toExponential(1)}` : 'Reported';
    const rng = document.createElement('span');
    rng.className = 'ta-soc-range';
    const rVal = Number(ev.MIN_RNG ?? ev.minRange);
    rng.textContent = Number.isFinite(rVal) ? `${rVal.toFixed(2)} km` : '—';
    right.append(prob, rng);

    row.append(main, right);
    list.append(row);
  });

  socratesEvents.slice(0, 50).forEach((ev) => {
    const tr = document.createElement('tr');
    const id1 = String(ev.SAT1 || ev.NORAD_CAT_ID_1 || ev.id1 || '').trim();
    const id2 = String(ev.SAT2 || ev.NORAD_CAT_ID_2 || ev.id2 || '').trim();
    const n1 = ev.SAT1_NAME || ev.OBJECT_NAME_1 || ev.name1 || id1 || '—';
    const n2 = ev.SAT2_NAME || ev.OBJECT_NAME_2 || ev.name2 || id2 || '—';
    const tcaRaw = ev.TOCA || ev.TCA || ev.tca || '';
    const age1 = Number(ev.SAT1_AGE_OF_TLE);
    const age2 = Number(ev.SAT2_AGE_OF_TLE);
    const ageTag = Number.isFinite(age1) && Number.isFinite(age2) ? ` (TLE ${age1.toFixed(1)}d / ${age2.toFixed(1)}d)` : '';
    [
      tcaRaw ? formatDisplayDateTime(tcaRaw, { mode: timeMode, includeSeconds: false }) : '—',
      `${n1} (${id1 || '?'})`,
      `${n2} (${id2 || '?'})`,
      Number.isFinite(Number(ev.MIN_RNG ?? ev.minRange)) ? `${Number(ev.MIN_RNG ?? ev.minRange).toFixed(2)} km` : '—',
      Number.isFinite(Number(ev.REL_SPEED ?? ev.relSpeed)) ? `${Number(ev.REL_SPEED ?? ev.relSpeed).toFixed(2)} km/s` : '—',
      Number.isFinite(Number(ev.MAX_PROB ?? ev.maxProb))
        ? `${Number(ev.MAX_PROB ?? ev.maxProb) >= 0.01 ? Number(ev.MAX_PROB ?? ev.maxProb).toFixed(2) : Number(ev.MAX_PROB ?? ev.maxProb).toExponential(2)}${ageTag}`
        : '—'
    ].forEach((val) => {
      const td = document.createElement('td');
      td.textContent = val;
      tr.append(td);
    });
    const tdAct = document.createElement('td');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cr-btn cr-btn-sm';
    btn.textContent = 'Load in 3D';
    btn.disabled = !id1 || !id2;
    btn.addEventListener('click', () => {
      populatePairSelect(el('selectA'), '', id1);
      populatePairSelect(el('selectB'), '', id2);
      el('socModal').close();
      runClosestApproach();
    });
    tdAct.append(btn);
    tr.append(tdAct);
    modalBody.append(tr);
  });
  el('socViewAllBtn').hidden = false;
}

el('socViewAllBtn').addEventListener('click', () => el('socModal').showModal());
el('closeSocModalBtn').addEventListener('click', () => el('socModal').close());

// AI Analyst
mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Traffic Analyst',
  mode: 'traffic',
  presets: [
    'Which altitude shells are most congested right now?',
    'Explain why SOCRATES Pc differs from geometric miss distance',
    'How does Starlink share compare to tracked debris?'
  ],
  getContext: () => ({
    source: catalogData?.format || 'unknown',
    dataState: catalogData?.source === 'demo'
      ? 'synthetic'
      : catalogData?.source === 'celestrak-fallback'
        ? 'fallback'
        : (catalogData?.cacheHit ? 'cached' : 'live'),
    fetchedAt: catalogData?.fetchedAt?.toISOString?.() || null,
    totalObjects: allObjects.length,
    starlinkCount: allObjects.filter((o) => o.constellation === 'Starlink').length,
    debrisCount: allObjects.filter((o) => o.objectType === 'DEBRIS').length,
    rocketBodyCount: allObjects.filter((o) => o.objectType === 'ROCKET BODY').length,
    socratesCount: socratesEvents.length,
    activePairScreening: lastCaResult && lastCaPair ? {
      objectA: { id: lastCaPair.objA.id, name: lastCaPair.objA.name, epoch: lastCaPair.objA.epoch?.toISOString?.() || null },
      objectB: { id: lastCaPair.objB.id, name: lastCaPair.objB.name, epoch: lastCaPair.objB.epoch?.toISOString?.() || null },
      minSeparationKm: Number(lastCaResult.closest.separationKm.toFixed(3)),
      relativeVelocityKmS: Number(lastCaResult.closest.relativeVelocityKmS.toFixed(3)),
      tcaUtc: lastCaResult.closest.date.toISOString(),
      searchMeta: lastCaResult.searchMeta
    } : null
  })
});

el('taTzToggleBtn')?.addEventListener('click', () => {
  const prevDate = el('caStart').value ? parseUserDateTimeInput(el('caStart').value, timeMode) : new Date();
  timeMode = setTimeDisplayMode(timeMode === 'utc' ? 'local' : 'utc');
  syncTaTimeUI();
  el('caStart').value = toDateTimeLocalInputValue(prevDate, timeMode);
  if (catalogData) {
    const stale = allObjects.filter((o) => o.epoch && (Date.now() - o.epoch.getTime()) > 14 * 86400000).length;
    el('kpiFreshness').textContent = `${catalogData.format} (${catalogData.cacheHit ? 'Cached' : 'Live'}) · ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })} · Stale (>14d): ${stale.toLocaleString()}`;
  }
  if (socratesEvents.length) renderSocrates({ events: socratesEvents });
  if (lastCaResult) runClosestApproach();
});

// Resize listener
window.addEventListener('resize', () => {
  redrawAlt();
  redrawInc();
  redrawCountry();
  if (lastSepSeries.length) drawSepChart();
});

// Init datetime default in current display mode (defaults to browser local time)
syncTaTimeUI();
el('caStart').value = toDateTimeLocalInputValue(new Date(), timeMode);

// Load catalogue + SOCRATES
(async () => {
  const [catResult, socResult] = await Promise.allSettled([loadFullCatalogue(), loadSocrates()]);
  if (catResult.status === 'fulfilled') {
    catalogData = catResult.value;
    allObjects = catalogData.objects || [];

    const pill = el('statusPill');
    pill.classList.remove('loading', 'warn', 'fallback', 'demo');
    if (catalogData.source === 'keeptrack') {
      el('statusText').textContent = catalogData.cacheHit
        ? `Cached (${allObjects.length.toLocaleString()})`
        : `Live (${allObjects.length.toLocaleString()})`;
    } else if (catalogData.source === 'demo') {
      pill.classList.add('demo');
      el('statusText').textContent = `Synthetic (${allObjects.length})`;
    } else {
      pill.classList.add('fallback');
      el('statusText').textContent = `Fallback (${allObjects.length})`;
    }
    if (catalogData.warning) {
      el('feedWarning').hidden = false;
      el('feedWarning').textContent = catalogData.warning;
    }

    // KPIs
    const active = allObjects.filter((o) => o.objectType === 'PAYLOAD' && o.status !== 'Defunct').length;
    const debRb = allObjects.filter((o) => o.objectType === 'DEBRIS' || o.objectType === 'ROCKET BODY').length;
    const stale = allObjects.filter((o) => o.epoch && (Date.now() - o.epoch.getTime()) > 14 * 86400000).length;
    el('kpiTotal').textContent = allObjects.length.toLocaleString();
    el('kpiActive').textContent = active.toLocaleString();
    el('kpiDebrisPct').textContent = allObjects.length ? `${((debRb / allObjects.length) * 100).toFixed(1)}%` : '0%';
    el('kpiFreshness').textContent = `${catalogData.format} (${catalogData.cacheHit ? 'Cached' : 'Live'}) · ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })} · Stale (>14d): ${stale.toLocaleString()}`;

    lastAltBins = buildAltitudeBins(altMode);
    lastIncBins = buildInclinationBins();
    lastCountryBins = buildCountryBins();
    redrawAlt();
    redrawInc();
    redrawCountry();
    drawDonutChart();

    const params = new URLSearchParams(window.location.search);
    const prefA = params.get('objectA') || allObjects[0]?.id || '';
    const prefB = allObjects[1]?.id || allObjects[0]?.id || '';
    populatePairSelect(el('selectA'), '', prefA);
    populatePairSelect(el('selectB'), '', prefB);
    if (allObjects.length >= 2) runClosestApproach();
  } else {
    el('statusPill').classList.add('warn');
    el('statusText').textContent = 'Error';
  }

  if (socResult.status === 'fulfilled') {
    renderSocrates(socResult.value);
  } else {
    renderSocrates({ events: [], warning: 'SOCRATES endpoint unavailable.' });
  }
})();
