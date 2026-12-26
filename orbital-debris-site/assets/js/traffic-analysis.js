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
import { openReportPreview } from './report-export.js';
import {
  CONJUNCTION_COMPARISON_NOTE,
  computePayloadStatusBreakdown,
  formatPayloadBreakdownSummary,
  formatSocratesProbability,
  buildSocratesProvenance,
  buildLocalScreeningProvenance
} from './traffic-integrity.js';
import { classifyDataFreshness } from './observatory-status.js';
import { getCategoryKey } from './catalogue-categories.js';
import { initExploreAndUnderstand, reportLearnInteraction, refreshLearnContext } from './learn-ui.js';
import {
  computeComposition,
  buildCompositionArcs,
  WHEEL_GEOMETRY,
  formatCount,
  formatShare,
  getTopGroup
} from './traffic-composition.js';

const el = (id) => document.getElementById(id);
const STALE_MS = 14 * 86400000;
const REFERENCE_FRAME = 'TEME / GMST / UTC';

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

function clearPairScene() {
  if (pairLineGroup) {
    pairScene.root.remove(pairLineGroup);
    pairLineGroup.traverse?.((n) => {
      n.geometry?.dispose();
      if (Array.isArray(n.material)) n.material.forEach((m) => m.dispose());
      else n.material?.dispose();
    });
    pairLineGroup = null;
  }
  pairMarkers.forEach((m) => pairScene.root.remove(m));
  pairMarkers = [];
  pairSeries = [];
}

function renderPairScene(objA, objB, caResult) {
  clearPairScene();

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
let activeSocratesEvent = null;
let lastSocratesMeta = { source: null, fetchedAt: null };
let lastCaMeta = null;
let lastPayloadBreakdown = null;
let lastMissingSocratesIds = [];
let lastAiAnalysis = null;
let currentWarnings = [];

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
    let belowCount = 0;
    let aboveCount = 0;
    for (const o of allObjects) {
      const alt = o.meanElements?.meanAltKm;
      if (!Number.isFinite(alt)) continue;
      if (alt < 200) {
        belowCount += 1;
        continue;
      }
      if (alt >= 2000) {
        aboveCount += 1;
        continue;
      }
      const idx = Math.min(bins.length - 1, Math.floor((alt - 200) / 100));
      bins[idx].count += 1;
    }
    if (belowCount > 0) {
      bins.unshift({ label: '<200 km (out of range)', shortLabel: '<200', count: belowCount, overflow: true });
    }
    if (aboveCount > 0) {
      bins.push({ label: '≥2000 km (out of range)', shortLabel: '≥2k', count: aboveCount, overflow: true });
    }
    return bins;
  }
  const defs = [
    { label: '0–400 km', shortLabel: '<400', test: (a) => a >= 0 && a < 400 },
    { label: '400–600 km', shortLabel: '400', test: (a) => a >= 400 && a < 600 },
    { label: '600–800 km', shortLabel: '600', test: (a) => a >= 600 && a < 800 },
    { label: '800–1200 km', shortLabel: '800', test: (a) => a >= 800 && a < 1200 },
    { label: '1200–2000 km', shortLabel: '1.2k', test: (a) => a >= 1200 && a < 2000 },
    { label: 'MEO (2–35k)', shortLabel: 'MEO', test: (a) => a >= 2000 && a < 35000 },
    { label: '35k–36.8k (GSO band)', shortLabel: 'GSO', test: (a) => a >= 35000 && a < 36800 },
    { label: '>36.8k km / High', shortLabel: '>GSO', test: (a) => a >= 36800 }
  ].map((d) => ({ ...d, count: 0 }));
  let belowZeroCount = 0;
  for (const o of allObjects) {
    const alt = o.meanElements?.meanAltKm;
    if (!Number.isFinite(alt)) continue;
    if (alt < 0) {
      belowZeroCount += 1;
      continue;
    }
    const hit = defs.find((d) => d.test(alt));
    if (hit) hit.count += 1;
  }
  if (belowZeroCount > 0) {
    defs.unshift({ label: '<0 km (out of range)', shortLabel: '<0', count: belowZeroCount, overflow: true });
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
  let outOfRangeCount = 0;
  for (const o of allObjects) {
    const inc = o.meanElements?.inclinationDeg;
    if (!Number.isFinite(inc)) continue;
    if (inc < 0 || inc > 180) {
      outOfRangeCount += 1;
      continue;
    }
    const idx = inc === 180 ? bins.length - 1 : Math.floor(inc / 15);
    bins[idx].count += 1;
  }
  if (outOfRangeCount > 0) {
    bins.push({ label: 'Out of range (<0° or >180°)', shortLabel: 'OOR', count: outOfRangeCount, overflow: true });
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

/* ---------- Traffic composition wheel ---------- */

const WHEEL_SVG_NS = 'http://www.w3.org/2000/svg';
let wheelComposition = null;
let wheelArcs = [];
let wheelActiveKey = null;
let wheelSliceEls = new Map();
let wheelLegendEls = new Map();
let wheelHighlightEl = null;
let wheelCenterValueEl = null;
let wheelCenterLabelEl = null;
let wheelCenterSubEl = null;

function wheelSvgNode(tag, attrs = {}) {
  const node = document.createElementNS(WHEEL_SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    node.setAttribute(k, String(v));
  }
  return node;
}

/* Secondary (non-colour) texture cue per category, drawn as a subtle overlay. */
const WHEEL_PATTERN_SHAPES = {
  starlink: [['line', { x1: 0, y1: 3, x2: 6, y2: 3 }]],
  oneweb: [['circle', { cx: 3, cy: 3, r: 1 }]],
  gnss: [['line', { x1: 0, y1: 0, x2: 0, y2: 6 }], ['line', { x1: 0, y1: 0, x2: 6, y2: 0 }]],
  'debris-rb': [['line', { x1: 0, y1: 4.5, x2: 6, y2: 4.5, 'stroke-width': 2.2 }]],
  other: [['line', { x1: 0, y1: 1.5, x2: 6, y2: 1.5, 'stroke-width': 0.8 }]]
};

function buildWheelPattern(patternId, key) {
  const shapes = WHEEL_PATTERN_SHAPES[key] || WHEEL_PATTERN_SHAPES.other;
  const pattern = wheelSvgNode('pattern', {
    id: patternId,
    patternUnits: 'userSpaceOnUse',
    width: 6,
    height: 6,
    patternTransform: 'rotate(35)'
  });
  for (const [tag, attrs] of shapes) {
    pattern.append(wheelSvgNode(tag, {
      ...attrs,
      fill: tag === 'circle' ? 'rgba(255,255,255,0.34)' : 'none',
      stroke: 'rgba(255,255,255,0.34)',
      'stroke-width': attrs['stroke-width'] ?? 1
    }));
  }
  return pattern;
}

function wheelGroupByKey(key) {
  if (!wheelComposition) return null;
  return wheelComposition.groups.find((g) => g.key === key) || null;
}

function wheelKeyHasFocus(key) {
  if (typeof document === 'undefined') return false;
  const path = wheelSliceEls.get(key);
  if (!path) return false;
  try { return Boolean(document.activeElement && document.activeElement === path); } catch { return false; }
}

function openWheelGroup(group) {
  if (!group) return;
  try {
    reportLearnInteraction('constellation-filtered', { label: group.label, count: group.count });
  } catch {}
  window.location.href = `/visualiser?group=${encodeURIComponent(group.drilldownGroup || group.key)}`;
}

function focusWheelSliceByOffset(fromEl, delta) {
  const order = wheelArcs.map((a) => a.key).filter((k) => wheelSliceEls.has(k));
  if (!order.length) return;
  const curKey = fromEl?.getAttribute?.('data-wheel-key') || '';
  const cur = order.indexOf(curKey);
  const idx = ((cur < 0 ? 0 : cur) + delta + order.length) % order.length;
  const target = wheelSliceEls.get(order[idx]);
  if (target && typeof target.focus === 'function') {
    try { target.focus(); } catch {}
  }
}

function handleWheelSliceKeydown(e, group) {
  if (!e) return;
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
    e.preventDefault();
    openWheelGroup(group);
    return;
  }
  const fromEl = e.currentTarget || e.target;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault();
    focusWheelSliceByOffset(fromEl, 1);
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault();
    focusWheelSliceByOffset(fromEl, -1);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (typeof fromEl?.blur === 'function') fromEl.blur();
    setWheelActive(null);
  }
}

function updateWheelCenter(activeKey) {
  if (!wheelCenterValueEl || !wheelCenterLabelEl || !wheelCenterSubEl) return;
  const comp = wheelComposition;
  if (!comp) return;
  const total = comp.total;
  if (!total) {
    wheelCenterValueEl.textContent = '—';
    wheelCenterLabelEl.textContent = 'no catalogue';
    wheelCenterSubEl.textContent = 'composition unavailable';
    return;
  }
  const active = activeKey ? wheelGroupByKey(activeKey) : null;
  if (active) {
    wheelCenterValueEl.textContent = formatCount(active.count);
    wheelCenterLabelEl.textContent = `${active.label} · ${formatShare(active.share)}`;
    wheelCenterSubEl.textContent = `of ${formatCount(total)} tracked`;
    return;
  }
  const top = getTopGroup(comp);
  const groupCount = comp.groups.filter((g) => g.count > 0).length;
  wheelCenterValueEl.textContent = formatCount(total);
  wheelCenterLabelEl.textContent = 'tracked objects';
  wheelCenterSubEl.textContent = top ? `top: ${top.label} ${formatShare(top.share)}` : 'composition';
}

function updateWheelTooltip(activeKey, arc) {
  const tip = el('donutTooltip');
  if (!tip) return;
  const group = activeKey ? wheelGroupByKey(activeKey) : null;
  if (!group || !arc) {
    tip.hidden = true;
    return;
  }
  tip.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = group.label;
  const lineCount = document.createElement('span');
  lineCount.textContent = `${formatCount(group.count)} objects · ${formatShare(arc.share)}`;
  const lineTotal = document.createElement('span');
  lineTotal.textContent = `of ${formatCount(wheelComposition.total)} tracked objects`;
  tip.append(strong, lineCount, lineTotal);
  // Anchored at the slice's mid-angle (fixed per slice — never follows the pointer).
  const rad = ((arc.midAngle - 90) * Math.PI) / 180;
  const x = Math.max(8, Math.min(92, 50 + Math.cos(rad) * 66));
  const y = Math.max(6, Math.min(94, 50 + Math.sin(rad) * 66));
  tip.style.left = `${x.toFixed(1)}%`;
  tip.style.top = `${y.toFixed(1)}%`;
  tip.hidden = false;
}

function setWheelActive(key) {
  const next = key && wheelGroupByKey(key) ? key : null;
  wheelActiveKey = next;
  for (const [k, node] of wheelSliceEls) {
    if (k === next) node.classList.add('is-active');
    else node.classList.remove('is-active');
  }
  for (const [k, node] of wheelLegendEls) {
    if (k === next) node.classList.add('is-active');
    else node.classList.remove('is-active');
  }
  const arc = next ? wheelArcs.find((a) => a.key === next) : null;
  if (wheelHighlightEl) {
    if (arc) {
      wheelHighlightEl.setAttribute('d', arc.d);
      wheelHighlightEl.classList.add('is-active');
    } else {
      wheelHighlightEl.setAttribute('d', '');
      wheelHighlightEl.classList.remove('is-active');
    }
  }
  updateWheelCenter(next);
  updateWheelTooltip(next, arc || null);
}

function drawDonutChart() {
  const svg = el('donutSvg');
  const legend = el('donutLegend');
  if (!svg || !legend) return;

  wheelComposition = computeComposition(allObjects);
  wheelArcs = buildCompositionArcs(wheelComposition);
  wheelActiveKey = null;
  wheelSliceEls = new Map();
  wheelLegendEls = new Map();

  svg.replaceChildren();
  legend.replaceChildren();

  const total = wheelComposition.total;
  const { cx, cy, rInner, rOuter } = WHEEL_GEOMETRY;

  // 1. Texture patterns — a second, non-colour cue for each category.
  const defs = wheelSvgNode('defs');
  for (const g of wheelComposition.groups) defs.append(buildWheelPattern(g.pattern, g.key));
  svg.append(defs);

  // 2. Backdrop track representing the full denominator (even when empty).
  svg.append(wheelSvgNode('circle', {
    cx,
    cy,
    r: (rInner + rOuter) / 2,
    fill: 'none',
    stroke: 'rgba(56,217,245,.1)',
    'stroke-width': rOuter - rInner,
    class: 'ta-wheel-track',
    'aria-hidden': 'true'
  }));

  // 3. Slices: annular-sector <path> geometry computed once in JS.
  //    Hover/focus never changes this geometry, so hit-testing cannot oscillate.
  const textureGroup = wheelSvgNode('g', { 'pointer-events': 'none', 'aria-hidden': 'true', class: 'ta-wheel-textures' });
  for (const arc of wheelArcs) {
    const group = wheelGroupByKey(arc.key);
    if (!group) continue;
    const path = wheelSvgNode('path', {
      d: arc.d,
      fill: group.color,
      class: 'ta-wheel-slice',
      'data-wheel-key': group.key,
      role: 'link',
      tabindex: '0',
      'aria-label': `${group.label}: ${formatCount(group.count)} objects, ${formatShare(arc.share)} of tracked catalogue — open in Visualiser`
    });
    path.addEventListener('click', () => openWheelGroup(group));
    path.addEventListener('keydown', (e) => handleWheelSliceKeydown(e, group));
    path.addEventListener('pointerenter', () => setWheelActive(group.key));
    path.addEventListener('pointerleave', () => {
      if (!wheelKeyHasFocus(group.key)) setWheelActive(null);
    });
    path.addEventListener('focus', () => setWheelActive(group.key));
    path.addEventListener('blur', () => {
      if (wheelActiveKey === group.key) setWheelActive(null);
    });
    svg.append(path);
    wheelSliceEls.set(group.key, path);
    textureGroup.append(wheelSvgNode('path', {
      d: arc.d,
      fill: `url(#${group.pattern})`,
      class: 'ta-wheel-texture'
    }));
  }
  svg.append(textureGroup);

  // 4. Highlight outline overlay — pointer-transparent, drawn above the slices.
  wheelHighlightEl = wheelSvgNode('path', {
    d: '',
    class: 'ta-wheel-highlight',
    'aria-hidden': 'true',
    fill: 'none'
  });
  svg.append(wheelHighlightEl);

  // 5. Centre summary (live readout).
  const centre = wheelSvgNode('g', { class: 'ta-wheel-center', 'aria-hidden': 'true' });
  wheelCenterValueEl = wheelSvgNode('text', { id: 'wheelCenterValue', x: cx, y: cy - 2, 'text-anchor': 'middle', class: 'ta-wheel-center-value' });
  wheelCenterLabelEl = wheelSvgNode('text', { id: 'wheelCenterLabel', x: cx, y: cy + 18, 'text-anchor': 'middle', class: 'ta-wheel-center-label' });
  wheelCenterSubEl = wheelSvgNode('text', { id: 'wheelCenterSub', x: cx, y: cy + 33, 'text-anchor': 'middle', class: 'ta-wheel-center-sub' });
  centre.append(wheelCenterValueEl, wheelCenterLabelEl, wheelCenterSubEl);
  svg.append(centre);

  // 6. Legend: name, count, share and a textured identifier swatch.
  for (const g of wheelComposition.groups) {
    if (g.count <= 0) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ta-legend-btn';
    btn.setAttribute('data-wheel-key', g.key);
    btn.setAttribute('aria-label', `${g.label}: ${formatCount(g.count)} objects, ${formatShare(g.share)} — open in Visualiser`);
    const left = document.createElement('span');
    left.className = 'ta-legend-left';
    const sw = document.createElement('span');
    sw.className = `ta-legend-swatch ta-legend-swatch-${g.key}`;
    sw.style.background = g.color;
    const name = document.createElement('span');
    name.className = 'ta-legend-name';
    name.textContent = g.label;
    left.append(sw, name);
    const metrics = document.createElement('span');
    metrics.className = 'ta-legend-metrics';
    const count = document.createElement('span');
    count.className = 'ta-legend-count';
    count.textContent = formatCount(g.count);
    const pct = document.createElement('span');
    pct.className = 'ta-legend-pct';
    pct.textContent = formatShare(g.share);
    metrics.append(count, pct);
    btn.append(left, metrics);
    btn.addEventListener('click', () => openWheelGroup(g));
    btn.addEventListener('pointerenter', () => setWheelActive(g.key));
    btn.addEventListener('pointerleave', () => setWheelActive(null));
    btn.addEventListener('focus', () => setWheelActive(g.key));
    btn.addEventListener('blur', () => { if (wheelActiveKey === g.key) setWheelActive(null); });
    legend.append(btn);
    wheelLegendEls.set(g.key, btn);
  }
  if (total === 0) {
    const empty = document.createElement('p');
    empty.className = 'ta-legend-empty';
    empty.textContent = 'No catalogue loaded — composition unavailable.';
    legend.append(empty);
  }

  updateWheelCenter(null);
  updateWheelTooltip(null, null);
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
    reportLearnInteraction('alt-mode-toggled', { mode: altMode });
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

function formatEpochAgeDays(obj) {
  if (!obj?.epoch) return null;
  const ms = Date.now() - obj.epoch.getTime();
  return Number.isFinite(ms) ? ms / 86400000 : null;
}

function getSocratesFlags(ev) {
  const flags = [];
  if (!ev) return flags;
  const tcaRaw = ev.TOCA || ev.TCA || ev.tca || '';
  const tcaMs = tcaRaw ? Date.parse(String(tcaRaw)) : NaN;
  if (Number.isFinite(tcaMs) && tcaMs < Date.now()) {
    const daysPast = Math.round((Date.now() - tcaMs) / 86400000);
    flags.push(`Reported TOCA is ${daysPast} day(s) in the past (${tcaRaw}).`);
  }
  const maxProb = Number(ev.MAX_PROB ?? ev.maxProb);
  const dil = ev.DILUTION_THRESHOLD !== undefined && ev.DILUTION_THRESHOLD !== null ? Number(ev.DILUTION_THRESHOLD) : NaN;
  if ((Number.isFinite(maxProb) && maxProb >= 1) || dil === 0) {
    flags.push('Reported MAX_PROB / DILUTION_THRESHOLD indicates an uncalibrated screening value — not an operational CDM collision probability (Pc).');
  }
  return flags;
}

function renderPairMetadata(objA, objB) {
  const grid = el('pairMetaGrid');
  if (!grid) return;
  grid.replaceChildren();
  if (!objA || !objB) {
    grid.hidden = true;
    return;
  }
  const buildCard = (label, obj) => {
    const card = document.createElement('div');
    card.className = 'ta-pair-meta-card';
    const ageDays = formatEpochAgeDays(obj);
    const isStale = ageDays !== null && ageDays > 14;
    const title = document.createElement('div');
    title.className = 'ta-pair-meta-title';
    title.textContent = `${label}: ${obj.name} (${obj.id})`;
    const line1 = document.createElement('div');
    line1.textContent = `${obj.objectType || 'UNKNOWN'} · ${obj.regime || '—'} · ${obj.source || catalogData?.source || 'catalogue'}`;
    const line2 = document.createElement('div');
    line2.textContent = `Epoch: ${obj.epoch ? formatDisplayDateTime(obj.epoch, { mode: timeMode, includeSeconds: false }) : '—'}${ageDays !== null ? ` (${ageDays.toFixed(1)}d old)` : ''}`;
    if (isStale) {
      const warn = document.createElement('div');
      warn.className = 'ta-stale-flag';
      warn.textContent = '⚠ Stale elements (>14 days old)';
      card.append(title, line1, line2, warn);
    } else {
      card.append(title, line1, line2);
    }
    return card;
  };
  grid.append(buildCard('A', objA), buildCard('B', objB));
  grid.hidden = false;
}

function renderSocratesComparison(ev, caResult, missingIds = []) {
  const panel = el('socComparePanel');
  const warnEl = el('socCompareWarn');
  const grid = el('socCompareGrid');
  if (!panel || !grid) return;
  if (!ev) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  grid.replaceChildren();

  const warnings = [...getSocratesFlags(ev)];
  if (missingIds.length) {
    warnings.unshift(`Object ID(s) not present in loaded catalogue: ${missingIds.join(', ')}. Local SGP4 screening cannot run for missing objects.`);
  }
  if (warnings.length) {
    warnEl.textContent = warnings.join(' ');
    warnEl.hidden = false;
  } else {
    warnEl.hidden = true;
  }

  const makeBox = (heading, tagText, tagCls, rows) => {
    const box = document.createElement('div');
    box.className = 'ta-compare-box';
    const head = document.createElement('div');
    head.className = 'ta-compare-box-head';
    const st = document.createElement('span');
    st.textContent = heading;
    const badge = document.createElement('span');
    badge.className = `report-tag ${tagCls}`;
    badge.textContent = tagText;
    head.append(st, badge);
    box.append(head);
    rows.forEach(([k, v]) => {
      const r = document.createElement('div');
      r.className = 'ta-compare-row';
      const kl = document.createElement('span');
      kl.textContent = k;
      const vl = document.createElement('strong');
      vl.textContent = v;
      r.append(kl, vl);
      box.append(r);
    });
    return box;
  };

  const fmtDt = (val) => formatDisplayDateTime(val, { mode: timeMode, includeSeconds: false });
  const socProv = buildSocratesProvenance(ev, {
    socratesMeta: lastSocratesMeta,
    formatDateTime: fmtDt
  });
  const localProv = buildLocalScreeningProvenance({
    objA: lastCaPair?.objA || null,
    objB: lastCaPair?.objB || null,
    caResult,
    windowStart: lastCaMeta?.startDate || null,
    windowHours: lastCaMeta?.windowHours || null,
    referenceFrame: REFERENCE_FRAME,
    computedAt: lastCaMeta?.computedAt || null,
    catalogSource: catalogData?.format || catalogData?.source || null,
    formatDateTime: fmtDt
  });

  grid.append(makeBox('SOCRATES Event', 'PROVIDER-REPORTED', 'tag-provider', [
    ['Source', socProv.source],
    ['Retrieved (UTC/Local)', socProv.retrievedLabel],
    ['TOCA', socProv.tocaLabel],
    ['Min Range', socProv.minRangeLabel],
    ['Rel Speed', socProv.relSpeedLabel],
    ['Max Prob (unitless)', socProv.probabilityLabel],
    ['Dilution Threshold', socProv.dilutionLabel],
    ['Element Epochs', socProv.epochSummary],
    ['Screening Window', socProv.screeningIntervalLabel]
  ]));

  if (caResult?.closest && !missingIds.length) {
    const loc = caResult.closest;
    const dRange = socProv.minRangeKm !== null ? loc.separationKm - socProv.minRangeKm : NaN;
    const dSpeed = socProv.relSpeedKmS !== null ? loc.relativeVelocityKmS - socProv.relSpeedKmS : NaN;
    const tcaMs = socProv.tocaIso ? Date.parse(socProv.tocaIso) : NaN;
    const dMin = Number.isFinite(tcaMs) ? (loc.date.getTime() - tcaMs) / 60000 : NaN;
    grid.append(makeBox('Browser SGP4', 'LOCALLY CALCULATED', 'tag-local', [
      ['Source / Method', localProv.method],
      ['Reference Frame', localProv.referenceFrame],
      ['Computed At', localProv.computedLabel],
      ['Local TCA', localProv.tcaLabel],
      ['Min Distance', localProv.minDistanceLabel],
      ['Rel Speed', localProv.relSpeedLabel],
      ['Collision Prob. (Pc)', localProv.probabilityLabel],
      ['Element Epochs', localProv.epochSummary],
      ['Screening Window', localProv.screeningIntervalLabel],
      ['Δ Miss / Δ Speed', `${Number.isFinite(dRange) ? `${dRange >= 0 ? '+' : ''}${dRange.toFixed(2)} km` : '—'} / ${Number.isFinite(dSpeed) ? `${dSpeed >= 0 ? '+' : ''}${dSpeed.toFixed(2)} km/s` : '—'}`],
      ['Δ TCA vs Report', Number.isFinite(dMin) ? `${dMin >= 0 ? '+' : ''}${dMin.toFixed(1)} min` : '—']
    ]));
  } else {
    grid.append(makeBox('Browser SGP4', 'LOCALLY CALCULATED', 'tag-local', [
      ['Source / Method', localProv.method],
      ['Status', missingIds.length ? `Unavailable — missing ID ${missingIds.join(', ')}` : 'Click Compute to compare'],
      ['Frame', localProv.referenceFrame],
      ['Collision Prob. (Pc)', localProv.probabilityLabel],
      ['Note', 'Requires both objects in the loaded catalogue.']
    ]));
  }

  const noteEl = el('socCompareNote');
  if (noteEl) noteEl.textContent = CONJUNCTION_COMPARISON_NOTE;
}

function clearComparisonState({ message = '', nameA = 'Object A', nameB = 'Object B' } = {}) {
  lastCaResult = null;
  lastCaPair = null;
  lastCaMeta = null;
  lastSepSeries = [];
  clearPairScene();

  const sepCard = el('sepCard');
  if (sepCard) sepCard.hidden = true;
  const sepTooltip = el('sepTooltip');
  if (sepTooltip) sepTooltip.hidden = true;
  const sepReadout = el('sepReadout');
  if (sepReadout) sepReadout.textContent = '—';
  const sepScrub = el('sepScrub');
  if (sepScrub) sepScrub.value = '0';
  const sepScrubVal = el('sepScrubVal');
  if (sepScrubVal) sepScrubVal.textContent = '—';
  const sepCanvas = el('sepChart');
  if (sepCanvas) {
    const ctx = sepCanvas.getContext?.('2d');
    ctx?.clearRect(0, 0, sepCanvas.width || 0, sepCanvas.height || 0);
  }

  const setText = (id, text) => {
    const node = el(id);
    if (node) node.textContent = text;
  };
  setText('caNameA', nameA);
  setText('caNameB', nameB);
  setText('caMinDist', '—');
  setText('caRelSpeed', '—');
  setText('caTca', '—');
  setText('caEpochs', '—');
  setText('caStatusMsg', message);

  const openVisLink = el('caOpenVisLink');
  if (openVisLink) {
    openVisLink.removeAttribute('href');
    openVisLink.setAttribute('aria-disabled', 'true');
  }

  renderPairMetadata(null, null);
}

el('clearSocCompareBtn')?.addEventListener('click', () => {
  activeSocratesEvent = null;
  lastMissingSocratesIds = [];
  renderSocratesComparison(null, null);
});

function loadSocratesEvent(ev) {
  const id1 = String(ev?.SAT1 || ev?.NORAD_CAT_ID_1 || ev?.id1 || '').trim();
  const id2 = String(ev?.SAT2 || ev?.NORAD_CAT_ID_2 || ev?.id2 || '').trim();
  reportLearnInteraction('socrates-event-selected', { id1, id2 });
  const missingIds = [];
  if (!id1) missingIds.push('SAT1 (missing ID)');
  if (!id2) missingIds.push('SAT2 (missing ID)');
  const has1 = Boolean(id1) && allObjects.some((o) => String(o.id) === id1);
  const has2 = Boolean(id2) && allObjects.some((o) => String(o.id) === id2);
  if (id1 && !has1) missingIds.push(id1);
  if (id2 && !has2) missingIds.push(id2);

  activeSocratesEvent = ev;
  lastMissingSocratesIds = missingIds;

  // Center search window around event TOCA (-3h, 6h duration)
  const tcaRaw = ev?.TOCA || ev?.TCA || ev?.tca || '';
  const tcaMs = tcaRaw ? Date.parse(String(tcaRaw)) : NaN;
  if (Number.isFinite(tcaMs)) {
    const startCentered = new Date(tcaMs - 3 * 3600 * 1000);
    el('caStart').value = toDateTimeLocalInputValue(startCentered, timeMode);
    el('caHours').value = '6';
  }

  if (has1) populatePairSelect(el('selectA'), '', id1);
  if (has2) populatePairSelect(el('selectB'), '', id2);

  if (missingIds.length) {
    clearComparisonState({
      nameA: ev?.SAT1_NAME || id1 || 'Object A',
      nameB: ev?.SAT2_NAME || id2 || 'Object B',
      message: `Cannot run local SGP4 comparison: NORAD ID(s) ${missingIds.join(', ')} are not in the active catalogue snapshot.`
    });
    renderSocratesComparison(ev, null, missingIds);
    el('socComparePanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  runClosestApproach();
  el('socComparePanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function runClosestApproach() {
  const idA = el('selectA').value;
  const idB = el('selectB').value;
  const objA = allObjects.find((o) => String(o.id) === String(idA));
  const objB = allObjects.find((o) => String(o.id) === String(idB));

  if (!objA || !objB) {
    const missing = [];
    if (!idA || !objA) missing.push(idA || 'Object A');
    if (!idB || !objB) missing.push(idB || 'Object B');
    lastMissingSocratesIds = missing;
    if (activeSocratesEvent) {
      const s1 = String(activeSocratesEvent.SAT1 || activeSocratesEvent.NORAD_CAT_ID_1 || '').trim();
      const s2 = String(activeSocratesEvent.SAT2 || activeSocratesEvent.NORAD_CAT_ID_2 || '').trim();
      const matchesPair = (String(idA) === s1 && String(idB) === s2) || (String(idA) === s2 && String(idB) === s1);
      if (!matchesPair) activeSocratesEvent = null;
    }
    clearComparisonState({
      nameA: objA?.name || idA || 'Object A',
      nameB: objB?.name || idB || 'Object B',
      message: `Cannot compute separation: missing or unavailable object ID(s) ${missing.join(', ')}.`
    });
    if (activeSocratesEvent) renderSocratesComparison(activeSocratesEvent, null, missing);
    return;
  }

  // Clear active SOCRATES context if user manually switched to a different pair
  if (activeSocratesEvent) {
    const s1 = String(activeSocratesEvent.SAT1 || activeSocratesEvent.NORAD_CAT_ID_1 || '').trim();
    const s2 = String(activeSocratesEvent.SAT2 || activeSocratesEvent.NORAD_CAT_ID_2 || '').trim();
    const matchesPair = (String(objA.id) === s1 && String(objB.id) === s2) || (String(objA.id) === s2 && String(objB.id) === s1);
    if (!matchesPair) {
      activeSocratesEvent = null;
      lastMissingSocratesIds = [];
      renderSocratesComparison(null, null);
    }
  }

  if (String(objA.id) === String(objB.id)) {
    lastMissingSocratesIds = [];
    clearComparisonState({
      nameA: objA.name,
      nameB: objB.name,
      message: 'Select two distinct objects to compute separation.'
    });
    if (activeSocratesEvent) renderSocratesComparison(activeSocratesEvent, null, []);
    return;
  }

  const startRaw = el('caStart').value;
  const start = startRaw ? parseUserDateTimeInput(startRaw, timeMode) : new Date();
  const hours = Number(el('caHours').value) || 6;

  if (!(start instanceof Date) || !Number.isFinite(start.getTime())) {
    lastMissingSocratesIds = [];
    clearComparisonState({
      nameA: objA.name,
      nameB: objB.name,
      message: 'Invalid comparison start time.'
    });
    if (activeSocratesEvent) renderSocratesComparison(activeSocratesEvent, null, []);
    return;
  }

  if (!Number.isFinite(hours) || hours <= 0) {
    lastMissingSocratesIds = [];
    clearComparisonState({
      nameA: objA.name,
      nameB: objB.name,
      message: 'Invalid comparison duration window.'
    });
    if (activeSocratesEvent) renderSocratesComparison(activeSocratesEvent, null, []);
    return;
  }

  try {
    // Adaptive sampling (null -> auto step from faster orbital period) + multi-minima refinement
    const result = closestApproach(objA, objB, start, hours * 3600, null);
    const closest = result?.closest;
    const validClosest = closest &&
      Number.isFinite(closest.separationKm) &&
      Number.isFinite(closest.relativeVelocityKmS) &&
      closest.date instanceof Date &&
      Number.isFinite(closest.date.getTime()) &&
      Array.isArray(result?.series) &&
      result.series.length > 0;
    if (!validClosest) {
      throw new Error('Closest-approach calculation returned incomplete or invalid data.');
    }

    lastMissingSocratesIds = [];
    lastCaResult = result;
    lastCaPair = { objA, objB };
    lastCaMeta = { startDate: start, windowHours: hours, computedAt: new Date() };
    const meta = result.searchMeta || {};
    el('caNameA').textContent = objA.name;
    el('caNameB').textContent = objB.name;
    el('caMinDist').textContent = `${closest.separationKm.toFixed(2)} km`;
    el('caRelSpeed').textContent = `${closest.relativeVelocityKmS.toFixed(3)} km/s`;
    el('caTca').textContent = formatDisplayDateTime(closest.date, { mode: timeMode });
    el('caFrame').textContent = REFERENCE_FRAME;
    el('caEpochs').textContent = `A: ${objA.epoch ? formatDisplayDateTime(objA.epoch, { mode: timeMode, includeSeconds: false }) : '—'} · B: ${objB.epoch ? formatDisplayDateTime(objB.epoch, { mode: timeMode, includeSeconds: false }) : '—'}`;
    el('caStatusMsg').textContent = `Adaptive grid: ${meta.sampleCount ?? '—'} samples (~${Number(meta.searchResolutionSeconds || 0).toFixed(0)}s step), ${meta.candidatesRefined ?? 1}/${meta.candidatesFound ?? 1} local minima refined${meta.propagationFailures ? `, ${meta.propagationFailures} skipped` : ''}. Geometric screening only — not covariance Pc.`;
    const openVisLink = el('caOpenVisLink');
    if (openVisLink) {
      openVisLink.href = `/visualiser?select=${encodeURIComponent(objA.id)}`;
      openVisLink.removeAttribute('aria-disabled');
    }
    renderPairMetadata(objA, objB);
    if (activeSocratesEvent) renderSocratesComparison(activeSocratesEvent, result, []);

    lastSepSeries = result.series;
    el('sepCard').hidden = false;
    el('sepReadout').textContent = `Min ${closest.separationKm.toFixed(2)} km at ${formatDisplayTimeOnly(closest.date, { mode: timeMode })}`;
    el('sepScrubVal').textContent = formatDisplayTimeOnly(result.series[0].date, { mode: timeMode });
    drawSepChart();
    renderPairScene(objA, objB, result);
    reportLearnInteraction('ca-computed', {
      activePair: {
        nameA: objA.name,
        nameB: objB.name,
        minDistKm: closest.separationKm,
        relSpeedKmS: closest.relativeVelocityKmS
      }
    });
  } catch (err) {
    lastMissingSocratesIds = [];
    clearComparisonState({
      nameA: objA.name,
      nameB: objB.name,
      message: err?.message || 'Unable to propagate pair.'
    });
    if (activeSocratesEvent) renderSocratesComparison(activeSocratesEvent, null, []);
  }
}

el('computeCaBtn').addEventListener('click', runClosestApproach);

const CLOSE_APPROACH_THRESHOLD_KM = 10;
let lastSocratesSummary = {
  feedUnavailable: false,
  referenceIso: null,
  total: 0,
  upcoming: 0,
  historical: 0,
  invalidTimestamp: 0,
  upcomingClose: 0,
  historicalClose: 0,
  invalidTimestampClose: 0
};

function parseSocratesTcaMs(ev) {
  const raw = ev?.TOCA ?? ev?.TCA ?? ev?.tca;
  if (raw === null || raw === undefined) return NaN;
  const text = String(raw).trim();
  if (!text) return NaN;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : NaN;
}

function parseSocratesRangeKm(ev) {
  const raw = ev?.MIN_RNG ?? ev?.minRange;
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return NaN;
  const val = Number(raw);
  return Number.isFinite(val) && val >= 0 ? val : NaN;
}

function classifySocratesEvents(events, { referenceMs = Date.now(), distanceThresholdKm = CLOSE_APPROACH_THRESHOLD_KM, feedUnavailable = false } = {}) {
  const safeRefMs = Number.isFinite(referenceMs) ? referenceMs : Date.now();
  const list = Array.isArray(events) ? events : [];
  const summary = {
    feedUnavailable: Boolean(feedUnavailable),
    referenceIso: new Date(safeRefMs).toISOString(),
    distanceThresholdKm,
    total: list.length,
    upcoming: 0,
    historical: 0,
    invalidTimestamp: 0,
    upcomingClose: 0,
    historicalClose: 0,
    invalidTimestampClose: 0,
    classified: []
  };

  for (const ev of list) {
    const tcaMs = parseSocratesTcaMs(ev);
    const rangeKm = parseSocratesRangeKm(ev);
    const isClose = Number.isFinite(rangeKm) && rangeKm < distanceThresholdKm;
    let bucket;
    if (!Number.isFinite(tcaMs)) {
      bucket = 'invalid-timestamp';
      summary.invalidTimestamp += 1;
      if (isClose) summary.invalidTimestampClose += 1;
    } else if (tcaMs >= safeRefMs) {
      // Explicit inclusive boundary: TCA === referenceMs is classified as upcoming
      bucket = 'upcoming';
      summary.upcoming += 1;
      if (isClose) summary.upcomingClose += 1;
    } else {
      bucket = 'historical';
      summary.historical += 1;
      if (isClose) summary.historicalClose += 1;
    }
    summary.classified.push({ ev, tcaMs, rangeKm, isClose, bucket });
  }
  return summary;
}

let socratesBoundaryTimer = null;
let socratesLifecycleBound = false;
const SOCRATES_MAX_TIMER_MS = 60000;

function clearSocratesBoundaryTimer() {
  if (socratesBoundaryTimer !== null) {
    clearTimeout(socratesBoundaryTimer);
    socratesBoundaryTimer = null;
  }
}

function bindSocratesLifecycleHandlers() {
  if (socratesLifecycleBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  socratesLifecycleBound = true;
  const onHiddenCheck = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      clearSocratesBoundaryTimer();
    } else if (socratesEvents.length) {
      renderSocrates({ ...lastSocratesMeta, events: socratesEvents, referenceMs: Date.now() });
    }
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onHiddenCheck);
  }
  window.addEventListener('pagehide', clearSocratesBoundaryTimer);
  window.addEventListener('beforeunload', clearSocratesBoundaryTimer);
}

function scheduleSocratesBoundaryRefresh(summary, referenceMs) {
  clearSocratesBoundaryTimer();
  bindSocratesLifecycleHandlers();
  if (summary.feedUnavailable || !summary.classified.length) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  let nextTcaMs = Infinity;
  for (const item of summary.classified) {
    if (item.bucket === 'upcoming' && Number.isFinite(item.tcaMs) && item.tcaMs < nextTcaMs) {
      nextTcaMs = item.tcaMs;
    }
  }
  if (!Number.isFinite(nextTcaMs)) return;
  const delayMs = Math.min(SOCRATES_MAX_TIMER_MS, Math.max(250, nextTcaMs - referenceMs + 250));
  socratesBoundaryTimer = setTimeout(() => {
    socratesBoundaryTimer = null;
    if (typeof document !== 'undefined' && document.hidden) return;
    renderSocrates({ ...lastSocratesMeta, events: socratesEvents, referenceMs: Date.now() });
  }, delayMs);
  if (typeof socratesBoundaryTimer?.unref === 'function') {
    socratesBoundaryTimer.unref();
  }
}

// SOCRATES Rendering
function renderSocrates(payload) {
  clearSocratesBoundaryTimer();
  const list = el('socratesList');
  const modalBody = el('socModalBody');
  const refTimeEl = el('socRefTime');
  list.replaceChildren();
  modalBody.replaceChildren();
  socratesEvents = Array.isArray(payload?.events) ? payload.events : [];
  lastSocratesMeta = {
    source: payload?.source ?? lastSocratesMeta.source ?? null,
    fetchedAt: payload?.fetchedAt ?? lastSocratesMeta.fetchedAt ?? null
  };
  const referenceMs = Number.isFinite(payload?.referenceMs) ? payload.referenceMs : Date.now();
  const feedUnavailable = Boolean(
    payload?.unavailable
    || payload?.source === 'unavailable'
    || (payload?.warning && !socratesEvents.length)
  );
  const summary = classifySocratesEvents(socratesEvents, { referenceMs, feedUnavailable });
  lastSocratesSummary = {
    feedUnavailable: summary.feedUnavailable,
    referenceIso: summary.referenceIso,
    total: summary.total,
    upcoming: summary.upcoming,
    historical: summary.historical,
    invalidTimestamp: summary.invalidTimestamp,
    upcomingClose: summary.upcomingClose,
    historicalClose: summary.historicalClose,
    invalidTimestampClose: summary.invalidTimestampClose
  };

  const kpiCloseLabel = el('kpiCloseLabel');
  const kpiCloseBreakdown = el('kpiCloseBreakdown');

  const modalRefTimeEl = el('socModalRefTime');
  if (feedUnavailable) {
    el('socSourceTag').textContent = 'Provider feed unavailable';
    if (refTimeEl) refTimeEl.textContent = '';
    if (modalRefTimeEl) modalRefTimeEl.textContent = '';
    const p = document.createElement('p');
    p.className = 'field-note';
    p.textContent = payload?.warning || 'SOCRATES conjunction feed is currently unavailable.';
    list.append(p);
    el('kpiClose').textContent = 'Unavailable';
    if (kpiCloseLabel) kpiCloseLabel.textContent = `Upcoming (<${CLOSE_APPROACH_THRESHOLD_KM} km) · Feed unavailable`;
    if (kpiCloseBreakdown) kpiCloseBreakdown.textContent = '';
    el('socViewAllBtn').hidden = true;
    return;
  }

  const refLabel = `Classified at ${formatDisplayDateTime(summary.referenceIso, { mode: timeMode, includeSeconds: false })} (current wall-clock reference)`;
  if (refTimeEl) {
    refTimeEl.textContent = refLabel;
  }
  if (modalRefTimeEl) {
    modalRefTimeEl.textContent = refLabel;
  }

  if (!socratesEvents.length) {
    el('socSourceTag').textContent = 'KeepTrack V4 SOCRATES · 0 events returned';
    const p = document.createElement('p');
    p.className = 'field-note';
    p.textContent = 'Provider screening returned 0 SOCRATES conjunction events.';
    list.append(p);
    el('kpiClose').textContent = '0';
    if (kpiCloseLabel) kpiCloseLabel.textContent = `Upcoming (<${CLOSE_APPROACH_THRESHOLD_KM} km) · Provider screening`;
    if (kpiCloseBreakdown) kpiCloseBreakdown.textContent = '0 historical · 0 invalid TCA';
    el('socViewAllBtn').hidden = true;
    return;
  }

  el('kpiClose').textContent = summary.upcomingClose.toLocaleString();
  if (kpiCloseLabel) kpiCloseLabel.textContent = `Upcoming (<${CLOSE_APPROACH_THRESHOLD_KM} km) · Provider screening`;
  if (kpiCloseBreakdown) {
    kpiCloseBreakdown.textContent = `${summary.historicalClose} historical (<${CLOSE_APPROACH_THRESHOLD_KM} km) · ${summary.invalidTimestamp} invalid TCA`;
  }
  const sourceParts = [
    'KeepTrack V4 SOCRATES (unverified screening)',
    `${summary.upcoming} upcoming`,
    `${summary.historical} historical`
  ];
  if (summary.invalidTimestamp > 0) sourceParts.push(`${summary.invalidTimestamp} invalid TCA`);
  el('socSourceTag').textContent = sourceParts.join(' · ');
  scheduleSocratesBoundaryRefresh(summary, referenceMs);

  const top3 = summary.classified.slice(0, 3);
  top3.forEach(({ ev, tcaMs, rangeKm, bucket }) => {
    const row = document.createElement('div');
    row.className = 'ta-soc-row';
    const main = document.createElement('div');
    main.className = 'ta-soc-main';
    const tca = document.createElement('div');
    tca.className = 'ta-soc-tca';
    const tcaRaw = ev.TOCA || ev.TCA || ev.tca || '';
    const statusSuffix = bucket === 'historical'
      ? ' · Historical'
      : bucket === 'invalid-timestamp'
        ? ' · Invalid TCA'
        : ' · Upcoming';
    tca.textContent = `▲ TCA: ${Number.isFinite(tcaMs) ? formatDisplayDateTime(tcaRaw, { mode: timeMode, includeSeconds: false }) : 'Unavailable'}${statusSuffix}`;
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
    prob.textContent = formatSocratesProbability(ev, { compact: true });
    prob.title = 'Unitless SOCRATES screening metric — not covariance-backed operational Pc';
    const rng = document.createElement('span');
    rng.className = 'ta-soc-range';
    rng.textContent = Number.isFinite(rangeKm) ? `${rangeKm.toFixed(2)} km` : '—';
    const cmpBtn = document.createElement('button');
    cmpBtn.type = 'button';
    cmpBtn.className = 'cr-btn cr-btn-sm ta-soc-load-btn';
    cmpBtn.textContent = 'Compare';
    cmpBtn.addEventListener('click', () => loadSocratesEvent(ev));
    right.append(prob, rng, cmpBtn);

    row.append(main, right);
    list.append(row);
  });

  summary.classified.slice(0, 50).forEach(({ ev, bucket }) => {
    const tr = document.createElement('tr');
    const id1 = String(ev.SAT1 || ev.NORAD_CAT_ID_1 || ev.id1 || '').trim();
    const id2 = String(ev.SAT2 || ev.NORAD_CAT_ID_2 || ev.id2 || '').trim();
    const n1 = ev.SAT1_NAME || ev.OBJECT_NAME_1 || ev.name1 || id1 || '—';
    const n2 = ev.SAT2_NAME || ev.OBJECT_NAME_2 || ev.name2 || id2 || '—';
    const tcaRaw = ev.TOCA || ev.TCA || ev.tca || '';
    const age1 = Number(ev.SAT1_AGE_OF_TLE);
    const age2 = Number(ev.SAT2_AGE_OF_TLE);
    const ageTag = Number.isFinite(age1) && Number.isFinite(age2) ? ` (TLE ${age1.toFixed(1)}d / ${age2.toFixed(1)}d)` : '';
    const probText = `${formatSocratesProbability(ev, { compact: true })}${ageTag}`;
    const bucketLabel = bucket === 'historical'
      ? 'Historical'
      : bucket === 'invalid-timestamp'
        ? 'Invalid TCA'
        : 'Upcoming';
    [
      tcaRaw ? formatDisplayDateTime(tcaRaw, { mode: timeMode, includeSeconds: false }) : '—',
      bucketLabel,
      `${n1} (${id1 || '?'})`,
      `${n2} (${id2 || '?'})`,
      Number.isFinite(Number(ev.MIN_RNG ?? ev.minRange)) ? `${Number(ev.MIN_RNG ?? ev.minRange).toFixed(2)} km` : '—',
      Number.isFinite(Number(ev.REL_SPEED ?? ev.relSpeed)) ? `${Number(ev.REL_SPEED ?? ev.relSpeed).toFixed(2)} km/s` : '—',
      probText
    ].forEach((val) => {
      const td = document.createElement('td');
      td.textContent = val;
      tr.append(td);
    });
    const tdAct = document.createElement('td');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cr-btn cr-btn-sm';
    btn.textContent = 'Load & Compare';
    btn.disabled = !id1 || !id2;
    btn.addEventListener('click', () => {
      el('socModal').close();
      loadSocratesEvent(ev);
    });
    tdAct.append(btn);
    tr.append(tdAct);
    modalBody.append(tr);
  });
  el('socViewAllBtn').hidden = false;
}

el('socViewAllBtn').addEventListener('click', () => {
  el('socModal').showModal();
  reportLearnInteraction('socrates-opened');
});
el('closeSocModalBtn').addEventListener('click', () => el('socModal').close());

// Build AI & Report Context
function buildTrafficContext() {
  const warnings = [...currentWarnings, ...getSocratesFlags(activeSocratesEvent)];
  return {
    source: catalogData?.format || 'unknown',
    dataState: (() => {
      if (catalogData?.source === 'demo') return 'synthetic';
      if (catalogData?.source === 'celestrak-fallback') return 'fallback';
      const freshness = classifyDataFreshness({
        fetchedAt: catalogData?.fetchedAt ?? null,
        sourceUpdatedAt: catalogData?.sourceUpdatedAt ?? catalogData?.summary?.sourceUpdatedAt ?? null,
        cacheHit: Boolean(catalogData?.cacheHit),
        medianTleAgeHours: catalogData?.summary?.medianTleAgeHours ?? null,
        staleTleCount: catalogData?.summary?.staleTleCount ?? null,
        totalObjects: catalogData?.summary?.totalObjects ?? allObjects.length
      });
      if (freshness.state === 'STALE') return 'stale';
      if (freshness.state === 'UNKNOWN') return catalogData?.cacheHit ? 'cached-unverified' : 'unverified';
      if (freshness.state === 'RECENT') return catalogData?.cacheHit ? 'cached-recent' : 'recent';
      return catalogData?.cacheHit ? 'cached' : 'live';
    })(),
    fetchedAt: catalogData?.fetchedAt?.toISOString?.() || null,
    sourceUpdatedAt: catalogData?.sourceUpdatedAt?.toISOString?.() || null,
    referenceFrame: REFERENCE_FRAME,
    totalObjects: allObjects.length,
    payloadStatusBreakdown: lastPayloadBreakdown || computePayloadStatusBreakdown(allObjects),
    starlinkCount: allObjects.filter((o) => getCategoryKey(o) === 'Starlink').length,
    debrisCount: allObjects.filter((o) => o.objectType === 'DEBRIS').length,
    rocketBodyCount: allObjects.filter((o) => o.objectType === 'ROCKET BODY').length,
    socratesCount: socratesEvents.length,
    socratesBreakdown: lastSocratesSummary,
    objectA: lastCaPair?.objA ? {
      id: lastCaPair.objA.id,
      name: lastCaPair.objA.name,
      regime: lastCaPair.objA.regime,
      objectType: lastCaPair.objA.objectType,
      epoch: lastCaPair.objA.epoch?.toISOString?.() || null
    } : null,
    objectB: lastCaPair?.objB ? {
      id: lastCaPair.objB.id,
      name: lastCaPair.objB.name,
      regime: lastCaPair.objB.regime,
      objectType: lastCaPair.objB.objectType,
      epoch: lastCaPair.objB.epoch?.toISOString?.() || null
    } : null,
    activePairScreening: lastCaResult && lastCaPair ? {
      objectA: { id: lastCaPair.objA.id, name: lastCaPair.objA.name, epoch: lastCaPair.objA.epoch?.toISOString?.() || null },
      objectB: { id: lastCaPair.objB.id, name: lastCaPair.objB.name, epoch: lastCaPair.objB.epoch?.toISOString?.() || null },
      minSeparationKm: Number(lastCaResult.closest.separationKm.toFixed(3)),
      relativeVelocityKmS: Number(lastCaResult.closest.relativeVelocityKmS.toFixed(3)),
      tcaUtc: lastCaResult.closest.date.toISOString(),
      searchMeta: lastCaResult.searchMeta
    } : null,
    reportedConjunction: activeSocratesEvent ? {
      id: activeSocratesEvent.ID ?? null,
      sat1: String(activeSocratesEvent.SAT1 || '').trim(),
      sat1Name: activeSocratesEvent.SAT1_NAME || null,
      sat2: String(activeSocratesEvent.SAT2 || '').trim(),
      sat2Name: activeSocratesEvent.SAT2_NAME || null,
      toca: activeSocratesEvent.TOCA || activeSocratesEvent.TCA || null,
      minRangeKm: Number.isFinite(Number(activeSocratesEvent.MIN_RNG)) ? Number(activeSocratesEvent.MIN_RNG) : null,
      relSpeedKmS: Number.isFinite(Number(activeSocratesEvent.REL_SPEED)) ? Number(activeSocratesEvent.REL_SPEED) : null,
      maxProb: Number.isFinite(Number(activeSocratesEvent.MAX_PROB)) ? Number(activeSocratesEvent.MAX_PROB) : null,
      dilutionThreshold: activeSocratesEvent.DILUTION_THRESHOLD ?? null
    } : null,
    dataWarnings: warnings.slice(0, 6)
  };
}

// AI Analyst
mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Traffic Analyst',
  environment: 'observed',
  modes: [
    {
      key: 'traffic',
      label: 'Traffic',
      env: 'observed',
      presets: [
        'Which altitude shells are most congested right now?',
        'How does Starlink share compare to tracked debris?'
      ]
    },
    {
      key: 'conjunction',
      label: 'Conjunction',
      env: 'observed',
      presets: [
        'Compare the reported SOCRATES event with local SGP4 screening',
        'Explain why geometric miss distance is not operational Pc'
      ]
    },
    {
      key: 'general',
      label: 'Overview',
      env: 'observed',
      presets: [
        'Summarise the data quality and freshness of this snapshot'
      ]
    }
  ],
  getContext: buildTrafficContext,
  onAnalysisComplete: (analysis) => { lastAiAnalysis = analysis; }
});

// Export Scientific Report
el('taExportReportBtn')?.addEventListener('click', () => {
  const staleCount = allObjects.filter((o) => o.epoch && (Date.now() - o.epoch.getTime()) > STALE_MS).length;
  const warnings = [...currentWarnings, ...getSocratesFlags(activeSocratesEvent)];
  const objects = [];
  if (lastCaPair?.objA) {
    const a = lastCaPair.objA;
    objects.push({
      id: a.id,
      name: a.name,
      fields: [
        { label: 'Type / Regime', value: `${a.objectType || '—'} · ${a.regime || '—'}` },
        { label: 'Mean Altitude', value: Number.isFinite(a.meanElements?.meanAltKm) ? `${Math.round(a.meanElements.meanAltKm)} km` : '—' },
        { label: 'Inclination / Eccentricity', value: `${Number.isFinite(a.meanElements?.inclinationDeg) ? a.meanElements.inclinationDeg.toFixed(2) : '—'}° · ${Number.isFinite(a.meanElements?.eccentricity) ? a.meanElements.eccentricity.toFixed(5) : '—'}` },
        { label: 'Element Epoch', value: a.epoch ? a.epoch.toISOString() : '—' }
      ]
    });
  }
  if (lastCaPair?.objB) {
    const b = lastCaPair.objB;
    objects.push({
      id: b.id,
      name: b.name,
      fields: [
        { label: 'Type / Regime', value: `${b.objectType || '—'} · ${b.regime || '—'}` },
        { label: 'Mean Altitude', value: Number.isFinite(b.meanElements?.meanAltKm) ? `${Math.round(b.meanElements.meanAltKm)} km` : '—' },
        { label: 'Inclination / Eccentricity', value: `${Number.isFinite(b.meanElements?.inclinationDeg) ? b.meanElements.inclinationDeg.toFixed(2) : '—'}° · ${Number.isFinite(b.meanElements?.eccentricity) ? b.meanElements.eccentricity.toFixed(5) : '—'}` },
        { label: 'Element Epoch', value: b.epoch ? b.epoch.toISOString() : '—' }
      ]
    });
  }

  const payloadBreakdown = lastPayloadBreakdown || computePayloadStatusBreakdown(allObjects);
  const results = [
    { label: 'Loaded Catalogue Objects', value: allObjects.length.toLocaleString(), tag: 'Provider-Reported' },
    { label: 'Confirmed Operational Payloads', value: payloadBreakdown.confirmedOperational.toLocaleString(), tag: 'Provider-Reported' },
    { label: 'Partial / Reserve / Extended Payloads', value: payloadBreakdown.limitedOrReserve.toLocaleString(), tag: 'Provider-Reported' },
    { label: 'Defunct / Inactive Payloads', value: payloadBreakdown.confirmedNonOperational.toLocaleString(), tag: 'Provider-Reported' },
    { label: 'Unknown / Missing Status Payloads', value: payloadBreakdown.uncertainStatus.toLocaleString(), tag: 'Provider-Reported' },
    { label: 'Debris & Rocket Bodies', value: allObjects.filter((o) => o.objectType === 'DEBRIS' || o.objectType === 'ROCKET BODY').length.toLocaleString(), tag: 'Provider-Reported' },
    { label: 'SOCRATES Events Loaded', value: String(socratesEvents.length), tag: 'Provider-Reported' }
  ];
  if (lastCaResult?.closest) {
    results.push(
      { label: 'Local Min Separation', value: `${lastCaResult.closest.separationKm.toFixed(3)} km`, tag: 'Locally Calculated' },
      { label: 'Local Relative Speed', value: `${lastCaResult.closest.relativeVelocityKmS.toFixed(3)} km/s`, tag: 'Locally Calculated' },
      { label: 'Local TCA (UTC)', value: lastCaResult.closest.date.toISOString(), tag: 'Locally Calculated' }
    );
  }

  let comparisons = null;
  if (activeSocratesEvent && lastCaResult?.closest) {
    const socProv = buildSocratesProvenance(activeSocratesEvent, { socratesMeta: lastSocratesMeta });
    const localProv = buildLocalScreeningProvenance({
      objA: lastCaPair?.objA || null,
      objB: lastCaPair?.objB || null,
      caResult: lastCaResult,
      windowStart: lastCaMeta?.startDate || null,
      windowHours: lastCaMeta?.windowHours || null,
      referenceFrame: REFERENCE_FRAME,
      computedAt: lastCaMeta?.computedAt || null,
      catalogSource: catalogData?.format || catalogData?.source || null
    });
    comparisons = {
      title: 'SOCRATES Reported vs Local SGP4 Screening',
      columns: ['Metric', 'Provider-Reported (SOCRATES)', 'Local SGP4 Screening'],
      rows: [
        ['Source / Method', socProv.source, localProv.method],
        ['Reference / Retrieved (UTC)', socProv.retrievedLabel, localProv.computedLabel],
        ['Element Epochs', socProv.epochSummary, localProv.epochSummary],
        ['Screening Window', socProv.screeningIntervalLabel, localProv.screeningIntervalLabel],
        ['TCA / TOCA', socProv.tocaLabel, localProv.tcaLabel],
        ['Miss Distance (km)', socProv.minRangeLabel, localProv.minDistanceLabel],
        ['Relative Speed (km/s)', socProv.relSpeedLabel, localProv.relSpeedLabel],
        ['Max Prob (unitless) / Pc', `${socProv.probabilityLabel} · Dil: ${socProv.dilutionLabel}`, localProv.probabilityLabel]
      ]
    };
  }

  openReportPreview({
    title: 'Traffic & Conjunction Screening Report',
    analysisType: 'Traffic Analysis',
    environment: 'observed',
    referenceFrame: REFERENCE_FRAME,
    provenance: [
      { label: 'Catalogue Source', value: catalogData?.format || 'Unavailable' },
      { label: 'Cache / Retrieval State', value: catalogData?.cacheHit ? 'Cached server snapshot' : 'Live fetch' },
      { label: 'Retrieved At (UTC)', value: catalogData?.fetchedAt?.toISOString?.() || 'Unavailable' },
      { label: 'Upstream Source Updated At (UTC)', value: catalogData?.sourceUpdatedAt?.toISOString?.() || 'Unavailable' },
      { label: 'Stale Elements (>14 days)', value: staleCount.toLocaleString() },
      { label: 'Covariance Matrices', value: 'Unavailable (geometric screening only)' }
    ],
    warnings,
    objects,
    results,
    comparisons,
    aiAnalysis: lastAiAnalysis
  });
});

el('taTzToggleBtn')?.addEventListener('click', () => {
  const prevDate = el('caStart').value ? parseUserDateTimeInput(el('caStart').value, timeMode) : new Date();
  timeMode = setTimeDisplayMode(timeMode === 'utc' ? 'local' : 'utc');
  syncTaTimeUI();
  el('caStart').value = toDateTimeLocalInputValue(prevDate, timeMode);
  if (catalogData) {
    const stale = allObjects.filter((o) => o.epoch && (Date.now() - o.epoch.getTime()) > STALE_MS).length;
    const updLabel = catalogData.sourceUpdatedAt ? formatDisplayDateTime(catalogData.sourceUpdatedAt, { mode: timeMode }) : 'Unavailable';
    el('kpiFreshness').textContent = `${catalogData.format} (${catalogData.cacheHit ? 'Cached' : 'Live'}) · Retrieved: ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })} · Updated: ${updLabel} · Stale (>14d): ${stale.toLocaleString()}`;
  }
  if (socratesEvents.length) renderSocrates({ ...lastSocratesMeta, events: socratesEvents });
  if (lastCaPair) renderPairMetadata(lastCaPair.objA, lastCaPair.objB);
  if (activeSocratesEvent) renderSocratesComparison(activeSocratesEvent, lastCaResult, lastMissingSocratesIds);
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

async function loadDataFeeds() {
  currentWarnings = [];
  const banner = el('feedWarningBanner');
  if (banner) banner.hidden = true;
  el('statusPill').classList.add('loading');
  el('statusPill').classList.remove('warn', 'fallback', 'demo');
  el('statusText').textContent = 'Loading…';

  const [catResult, socResult] = await Promise.allSettled([loadFullCatalogue(), loadSocrates()]);
  if (catResult.status === 'fulfilled') {
    catalogData = catResult.value;
    allObjects = catalogData.objects || [];

    const pill = el('statusPill');
    pill.classList.remove('loading', 'warn', 'fallback', 'demo');
    let freshnessLabel = 'Fallback';
    if (catalogData.source === 'keeptrack') {
      const freshness = classifyDataFreshness({
        fetchedAt: catalogData.fetchedAt ?? null,
        sourceUpdatedAt: catalogData.sourceUpdatedAt ?? catalogData.summary?.sourceUpdatedAt ?? null,
        cacheHit: Boolean(catalogData.cacheHit),
        medianTleAgeHours: catalogData.summary?.medianTleAgeHours ?? null,
        staleTleCount: catalogData.summary?.staleTleCount ?? null,
        totalObjects: catalogData.summary?.totalObjects ?? allObjects.length
      });
      const reasonNote = freshness.reasons?.length ? ` · ${freshness.reasons[0]}` : '';
      if (freshness.state === 'LIVE' && !catalogData.cacheHit) {
        freshnessLabel = 'Live';
        el('statusText').textContent = `Live (${allObjects.length.toLocaleString()})`;
        pill.title = `Verified live KeepTrack catalogue retrieved ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })}`;
      } else if (freshness.state === 'STALE') {
        freshnessLabel = 'Stale';
        pill.classList.add('warn');
        el('statusText').textContent = `Stale (${allObjects.length.toLocaleString()})`;
        pill.title = `KeepTrack catalogue elements or upstream update timestamp are stale${reasonNote}`;
      } else if (freshness.state === 'UNKNOWN') {
        freshnessLabel = catalogData.cacheHit ? 'Cached · Unverified' : 'Unverified';
        pill.classList.add('warn');
        el('statusText').textContent = `${catalogData.cacheHit ? 'Cached' : 'Unverified'} (${allObjects.length.toLocaleString()})`;
        pill.title = `Freshness could not be confirmed as LIVE${reasonNote}`;
      } else if (freshness.state === 'RECENT') {
        freshnessLabel = catalogData.cacheHit ? 'Cached · Recent' : 'Recent';
        if (!catalogData.cacheHit) pill.classList.add('loading');
        el('statusText').textContent = `${catalogData.cacheHit ? 'Cached' : 'Recent'} (${allObjects.length.toLocaleString()})`;
        pill.title = `Recent KeepTrack catalogue retrieved ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })}${reasonNote}`;
      } else {
        freshnessLabel = 'Cached';
        el('statusText').textContent = `Cached (${allObjects.length.toLocaleString()})`;
        pill.title = `Cached KeepTrack catalogue retrieved ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })}`;
      }
    } else if (catalogData.source === 'demo') {
      freshnessLabel = 'Synthetic';
      pill.classList.add('demo');
      el('statusText').textContent = `Synthetic (${allObjects.length})`;
      pill.title = 'Live feeds unavailable — showing synthetic demonstration orbits only';
    } else {
      freshnessLabel = 'Fallback';
      pill.classList.add('fallback');
      el('statusText').textContent = `Fallback (${allObjects.length})`;
      pill.title = 'Limited CelesTrak GP stations subset — NOT the complete tracked catalogue';
    }
    if (catalogData.warning) {
      currentWarnings.push(catalogData.warning);
      if (banner) banner.hidden = false;
      el('feedWarning').textContent = catalogData.warning;
    }

    // KPIs — explicit PAYLOAD status classification (never count Unknown/missing as Operational)
    lastPayloadBreakdown = computePayloadStatusBreakdown(allObjects);
    const debRb = allObjects.filter((o) => o.objectType === 'DEBRIS' || o.objectType === 'ROCKET BODY').length;
    const stale = allObjects.filter((o) => o.epoch && (Date.now() - o.epoch.getTime()) > STALE_MS).length;
    const updLabel = catalogData.sourceUpdatedAt ? formatDisplayDateTime(catalogData.sourceUpdatedAt, { mode: timeMode }) : 'Unavailable';
    el('kpiTotal').textContent = allObjects.length.toLocaleString();
    el('kpiActive').textContent = lastPayloadBreakdown.confirmedOperational.toLocaleString();
    if (el('kpiActiveBreakdown')) {
      el('kpiActiveBreakdown').textContent = formatPayloadBreakdownSummary(lastPayloadBreakdown);
    }
    el('kpiDebrisPct').textContent = allObjects.length ? `${((debRb / allObjects.length) * 100).toFixed(1)}%` : '0%';
    el('kpiFreshness').textContent = `${catalogData.format} (${freshnessLabel}) · Retrieved: ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })} · Updated: ${updLabel} · Stale (>14d): ${stale.toLocaleString()}`;

    lastAltBins = buildAltitudeBins(altMode);
    lastIncBins = buildInclinationBins();
    lastCountryBins = buildCountryBins();
    redrawAlt();
    redrawInc();
    redrawCountry();
    drawDonutChart();

    const params = new URLSearchParams(window.location.search);
    const paramA = params.get('objectA');
    const paramB = params.get('objectB');
    const prefA = paramA || allObjects[0]?.id || '';
    const prefB = paramB || allObjects[1]?.id || allObjects[0]?.id || '';
    const missingUrl = [];
    if (paramA && !allObjects.some((o) => String(o.id) === String(paramA))) missingUrl.push(paramA);
    if (paramB && !allObjects.some((o) => String(o.id) === String(paramB))) missingUrl.push(paramB);
    populatePairSelect(el('selectA'), '', prefA);
    populatePairSelect(el('selectB'), '', prefB);
    if (missingUrl.length) {
      clearComparisonState({
        message: `Requested URL object ID(s) not found in loaded catalogue: ${missingUrl.join(', ')}.`
      });
    } else if (allObjects.length >= 2) {
      runClosestApproach();
    }
  } else {
    el('statusPill').classList.remove('loading');
    el('statusPill').classList.add('warn');
    el('statusText').textContent = 'Error';
    const msg = 'Unable to load the orbital catalogue from the server. Check network connectivity and click Retry.';
    currentWarnings.push(msg);
    if (banner) banner.hidden = false;
    el('feedWarning').textContent = msg;
  }

  if (socResult.status === 'fulfilled') {
    const val = socResult.value;
    const isUnavail = Boolean(val?.source === 'unavailable' || val?.unavailable || (val?.warning && (!Array.isArray(val?.events) || !val.events.length)));
    renderSocrates(isUnavail ? { ...val, unavailable: true } : val);
  } else {
    const socMsg = 'SOCRATES endpoint unavailable. Click Retry to reload provider-reported conjunctions.';
    currentWarnings.push(socMsg);
    if (banner) banner.hidden = false;
    el('feedWarning').textContent = currentWarnings.join(' · ');
    renderSocrates({ events: [], source: 'unavailable', unavailable: true, warning: socMsg });
  }
  refreshLearnContext();
}

initExploreAndUnderstand({
  module: 'traffic',
  getLiveContext: () => ({
    totalObjects: allObjects.length,
    activePair: lastCaPair ? {
      nameA: lastCaPair.objA?.name || 'Object A',
      nameB: lastCaPair.objB?.name || 'Object B',
      minDistKm: lastCaResult?.closest?.separationKm ?? null,
      relSpeedKmS: lastCaResult?.closest?.relativeVelocityKmS ?? null
    } : null
  })
});

el('altChart')?.addEventListener('click', () => {
  reportLearnInteraction('chart-selected', {
    chartTitle: 'Altitude distribution histogram',
    conceptId: 'altitude',
    explain: 'Each bar counts tracked objects inside an altitude band. Tall peaks show crowded shells—especially around 500–850 km in LEO—while untracked tiny debris stays absent.'
  });
});
el('incChart')?.addEventListener('click', () => {
  reportLearnInteraction('chart-selected', {
    chartTitle: 'Inclination distribution chart',
    conceptId: 'inclination',
    explain: 'Inclination groups show popular orbital tilts—like ~53° broadband shells or ~97–99° Sun-synchronous lanes where many objects cross paths.'
  });
});
el('countryChart')?.addEventListener('click', () => {
  reportLearnInteraction('chart-selected', {
    chartTitle: 'Debris attribution by country code',
    conceptId: 'space-debris',
    explain: 'Attribution metadata reflects the launching/operating code recorded in public catalogues—useful context for historical breakup legacy, not a legal ruling.'
  });
});

el('retryFeedBtn')?.addEventListener('click', loadDataFeeds);
loadDataFeeds();
