import {
  EARTH_RADIUS_KM,
  loadCachedCatalogue,
  loadCataloguePreview,
  loadFullCatalogue,
  propagateObject,
  eciToGeodetic,
  stateToElements,
  orbitalPeriodSeconds,
  vectorMagnitude,
  getLocalTimeZone,
  getTimeDisplayMode,
  setTimeDisplayMode,
  formatDisplayDateTime,
  formatElementAge,
  isSpaceStationObject
} from './orbital-core.js';
import { createOrbitalScene, getObjectColorHex } from './orbital-scene.js';
import { classifySpacecraftModel } from './spacecraft-models.js';
import { mountAiAnalyst } from './ai-analyst.js';
import { initOrbitalTransitions } from './orbital-transitions.js';
import { openReportPreview } from './report-export.js';
import { computeVisualiserCounters } from './visualiser-counters.js';
import { classifyDataFreshness } from './observatory-status.js';
import { initExploreAndUnderstand, reportLearnInteraction, refreshLearnContext } from './learn-ui.js';

const REFERENCE_FRAME = 'TEME / GMST / UTC';
let lastAiAnalysis = null;

// Mutually exclusive categories: precedence ensures every parsed object belongs to EXACTLY one bucket
function getCategoryKey(o) {
  if (o.objectType === 'DEBRIS') return 'Debris';
  if (o.objectType === 'ROCKET BODY') return 'RocketBody';
  if (o.constellation === 'Starlink') return 'Starlink';
  if (o.constellation === 'OneWeb') return 'OneWeb';
  if (o.constellation === 'GPS') return 'GPS';
  if (o.constellation === 'Galileo') return 'Galileo';
  if (o.constellation === 'GLONASS') return 'GLONASS';
  if (o.constellation === 'BeiDou') return 'BeiDou';
  if (o.constellation === 'Space Stations') return 'Stations';
  if (o.status === 'Defunct' && o.objectType === 'PAYLOAD') return 'Defunct';
  return 'Other';
}

const CATEGORY_DEFS = [
  { key: 'Starlink', label: 'Starlink', color: '#38d9f5' },
  { key: 'OneWeb', label: 'OneWeb', color: '#60a5fa' },
  { key: 'GPS', label: 'GPS', color: '#34d399' },
  { key: 'Galileo', label: 'Galileo', color: '#2dd4bf' },
  { key: 'GLONASS', label: 'GLONASS', color: '#4ade80' },
  { key: 'BeiDou', label: 'BeiDou', color: '#10b981' },
  { key: 'Debris', label: 'Debris', color: '#fb7185' },
  { key: 'RocketBody', label: 'Rocket Bodies', color: '#f59e0b' },
  { key: 'Stations', label: 'Space Stations', color: '#fde68a' },
  { key: 'Defunct', label: 'Defunct', color: '#c084fc' },
  { key: 'Other', label: 'Other Payloads', color: '#93c5fd' }
];
const CATEGORY_LABEL_BY_KEY = Object.fromEntries(CATEGORY_DEFS.map((d) => [d.key, d.label]));

const el = (id) => document.getElementById(id);
const canvas = el('orbitalCanvas');
const sceneApi = createOrbitalScene(canvas);
initOrbitalTransitions({
  page: 'visualiser',
  onArrive: (mode) => {
    if (mode === 'visualiser') {
      sceneApi.playEntryFlight('visualiser');
    }
  }
});

function formatOrUnavailable(value) {
  if (value === null || value === undefined) return 'Unavailable';
  const s = String(value).trim();
  if (!s || /^unknown$/i.test(s) || s === '—') return 'Unavailable';
  return s;
}

function makeSpacecraftSvg(type, constellation) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 220 120');
  const node = (tag, attrs) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  if (type === 'ROCKET BODY') {
    svg.append(
      node('rect', { x: 58, y: 46, width: 92, height: 28, rx: 6, fill: '#cbd5e1', stroke: '#f59e0b', 'stroke-width': 2 }),
      node('rect', { x: 112, y: 46, width: 14, height: 28, fill: '#f59e0b', opacity: 0.85 }),
      node('polygon', { points: '150,48 172,56 172,64 150,72', fill: '#64748b' }),
      node('polygon', { points: '58,48 40,42 40,78 58,72', fill: '#475569' }),
      node('line', { x1: 68, y1: 54, x2: 108, y2: 54, stroke: '#f8fafc', 'stroke-width': 1.5, opacity: 0.6 })
    );
  } else if (type === 'DEBRIS') {
    svg.append(
      node('polygon', { points: '88,36 128,28 148,58 124,90 82,82 72,54', fill: '#475569', stroke: '#fb7185', 'stroke-width': 2 }),
      node('polygon', { points: '88,36 112,56 82,82 72,54', fill: '#64748b', opacity: 0.8 }),
      node('polygon', { points: '112,56 128,28 148,58', fill: '#94a3b8', opacity: 0.7 })
    );
  } else if (constellation === 'Space Stations') {
    svg.append(
      node('rect', { x: 40, y: 57, width: 140, height: 6, rx: 2, fill: '#cbd5e1' }),
      node('rect', { x: 96, y: 46, width: 28, height: 28, rx: 5, fill: '#e2e8f0', stroke: '#fde68a', 'stroke-width': 1.8 }),
      node('rect', { x: 48, y: 18, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 }),
      node('rect', { x: 48, y: 68, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 }),
      node('rect', { x: 154, y: 18, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 }),
      node('rect', { x: 154, y: 68, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 })
    );
  } else {
    const g = node('g', { transform: 'rotate(-16 110 60)' });
    g.append(
      node('rect', { x: 24, y: 42, width: 62, height: 36, rx: 2, fill: '#133b63', stroke: '#60a5fa', 'stroke-width': 1.6 }),
      node('line', { x1: 44, y1: 42, x2: 44, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      node('line', { x1: 65, y1: 42, x2: 65, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      node('line', { x1: 24, y1: 60, x2: 86, y2: 60, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      node('rect', { x: 134, y: 42, width: 62, height: 36, rx: 2, fill: '#133b63', stroke: '#60a5fa', 'stroke-width': 1.6 }),
      node('line', { x1: 154, y1: 42, x2: 154, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      node('line', { x1: 175, y1: 42, x2: 175, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      node('line', { x1: 134, y1: 60, x2: 196, y2: 60, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      node('rect', { x: 86, y: 57, width: 48, height: 6, fill: '#94a3b8' }),
      node('rect', { x: 94, y: 41, width: 32, height: 38, rx: 6, fill: '#cbd5e1', stroke: '#38d9f5', 'stroke-width': 1.8 }),
      node('circle', { cx: 110, cy: 52, r: 5, fill: '#0f172a', stroke: '#94a3b8', 'stroke-width': 1.4 }),
      node('path', { d: 'M102 79 L118 79 L114 91 L106 91 Z', fill: '#64748b' })
    );
    svg.append(g);
  }
  return svg;
}

// Accurate TEME/ECI axis gizmo matching toSceneVector(x, y, z) = (x, z, -y) and Euler XYZ = Rx * Ry
function drawAxesGizmo(svgEl, rotX, rotY) {
  if (!svgEl) return;
  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  // Apply Ry then Rx in scene coordinates
  const projScene = (sx, sy, sz) => {
    const x1 = sx * cosY + sz * sinY;
    const z1 = -sx * sinY + sz * cosY;
    const y2 = sy * cosX - z1 * sinX;
    const z2 = sy * sinX + z1 * cosX;
    return { x: x1 * 28, y: -y2 * 28, z: z2 };
  };
  const axes = [
    { label: 'X', v: projScene(1, 0, 0), color: '#f87171' },   // TEME +X (Vernal Equinox)
    { label: 'Y', v: projScene(0, 0, -1), color: '#4ade80' },  // TEME +Y (90° E along equator)
    { label: 'Z·N', v: projScene(0, 1, 0), color: '#60a5fa' }  // TEME +Z (North Celestial Pole)
  ].sort((a, b) => a.v.z - b.v.z);

  const ns = 'http://www.w3.org/2000/svg';
  svgEl.replaceChildren();
  for (const a of axes) {
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('y1', '0');
    line.setAttribute('x2', a.v.x.toFixed(1));
    line.setAttribute('y2', a.v.y.toFixed(1));
    line.setAttribute('stroke', a.color);
    line.setAttribute('stroke-width', '2.4');
    line.setAttribute('stroke-linecap', 'round');

    const tip = document.createElementNS(ns, 'circle');
    tip.setAttribute('cx', a.v.x.toFixed(1));
    tip.setAttribute('cy', a.v.y.toFixed(1));
    tip.setAttribute('r', '2.6');
    tip.setAttribute('fill', a.color);

    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', (a.v.x * 1.38).toFixed(1));
    text.setAttribute('y', (a.v.y * 1.38 + 3.5).toFixed(1));
    text.setAttribute('fill', a.color);
    text.setAttribute('font-size', '9.5');
    text.setAttribute('font-family', 'JetBrains Mono, monospace');
    text.setAttribute('font-weight', '600');
    text.setAttribute('text-anchor', 'middle');
    text.textContent = a.label;

    svgEl.append(line, tip, text);
  }
}

let timeMode = getTimeDisplayMode();

function formatClock(date) {
  return formatDisplayDateTime(date, { mode: timeMode, includeZone: true, includeSeconds: true });
}

function syncTzButtonUI() {
  const tzBtn = el('tzToggleBtn');
  const zoneLbl = el('clockZoneLabel');
  if (tzBtn) {
    tzBtn.textContent = timeMode === 'utc' ? 'Local' : 'UTC';
    tzBtn.title = timeMode === 'utc'
      ? `Switch to local time (${getLocalTimeZone()})`
      : 'Switch display to UTC';
  }
  if (zoneLbl) {
    zoneLbl.textContent = timeMode === 'utc' ? 'UTC:' : 'LOCAL:';
  }
}

function evaluateCatalogueFreshness(data) {
  return classifyDataFreshness({
    fetchedAt: data?.fetchedAt ?? null,
    sourceUpdatedAt: data?.sourceUpdatedAt ?? data?.summary?.sourceUpdatedAt ?? null,
    cacheHit: Boolean(data?.cacheHit),
    medianTleAgeHours: data?.summary?.medianTleAgeHours ?? null,
    staleTleCount: data?.summary?.staleTleCount ?? null,
    totalObjects: data?.summary?.totalObjects ?? data?.objects?.length ?? null
  });
}

function deriveDataStatusLabel(data) {
  if (!data || data.source === 'demo' || !data.objects?.length) return 'UNAVAILABLE';
  if (data.source !== 'keeptrack') return 'FALLBACK';
  const freshness = evaluateCatalogueFreshness(data);
  if (freshness.state === 'LIVE') return data.cacheHit ? 'CACHED' : 'LIVE';
  if (freshness.state === 'STALE') return 'STALE';
  if (freshness.state === 'RECENT') return data.cacheHit ? 'CACHED' : 'RECENT';
  return data.cacheHit ? 'CACHED' : 'UNVERIFIED';
}

// Mobile nav toggle
el('menuBtn')?.addEventListener('click', () => {
  const nav = el('crNav');
  const open = nav.classList.toggle('open');
  el('menuBtn').setAttribute('aria-expanded', String(open));
});

// Collapsible desktop/laptop side rails
function bindRailToggle(btnId, railId, collapsedLabel, expandedLabel, isLeft) {
  const btn = el(btnId);
  const rail = el(railId);
  if (!btn || !rail) return;
  btn.addEventListener('click', () => {
    const collapsed = rail.classList.toggle('is-collapsed');
    btn.classList.toggle('is-collapsed', collapsed);
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.replaceChildren();
    const span = document.createElement('span');
    span.textContent = collapsed ? collapsedLabel : expandedLabel;
    if (isLeft) {
      btn.append(document.createTextNode(collapsed ? '› ' : '‹ '), span);
    } else {
      btn.append(span, document.createTextNode(collapsed ? ' ‹' : ' ›'));
    }
  });
}
bindRailToggle('toggleLeftRailBtn', 'leftRail', 'Filters', 'Filters', true);
bindRailToggle('toggleRightRailBtn', 'rightRail', 'Info', 'Info', false);

// Add subtle LEO / MEO / GEO reference shells
sceneApi.addLayer('LEO', 2000, 0x38d9f5, true);
sceneApi.addLayer('MEO', 20200, 0x34d399, true);
sceneApi.addLayer('GEO', 35786, 0xf59e0b, true);

// Authoritative Simulation Clock State
// REAL-TIME tracks wall clock directly; ACCELERATED / HISTORICAL use explicit wall-clock anchor so drift never accumulates
let catalogData = null;
let allObjects = [];
let selectedObject = null;
let playing = true;
let speed = 1;
let clockMode = 'REAL-TIME'; // 'REAL-TIME' | 'ACCELERATED' | 'PAUSED' | 'HISTORICAL'
let anchorSimMs = Date.now();
let anchorPerfMs = performance.now();
let simDate = new Date(anchorSimMs);
let lastPopUpdateMs = 0;
let lastClockDrawMs = 0;
let lastPerfCheckMs = 0;
let perfHintDismissed = false;
let hoverEnabled = true;

// Trajectory Display Mode: 'objects' | 'selected' | 'category' | 'overview'
let orbitMode = 'selected';
let maxSampledOrbits = 45;

// Filter state: ALL ON by default (strict separation of catalogue vs visibility)
const enabledCategories = new Set(CATEGORY_DEFS.map((d) => d.key));
const attrFilters = {
  objectType: '',
  regime: '',
  status: '',
  altMin: NaN,
  altMax: NaN,
  incMin: NaN,
  incMax: NaN,
  eccMax: 1.0
};

const urlParams = new URLSearchParams(window.location.search);
const initialConstParam = (urlParams.get('constellation') || '').trim();
const initialSelectId = (urlParams.get('select') || '').trim();

if (initialConstParam) {
  const match = CATEGORY_DEFS.find(
    (d) => d.key.toLowerCase() === initialConstParam.toLowerCase() || d.label.toLowerCase() === initialConstParam.toLowerCase()
  );
  if (match) {
    enabledCategories.clear();
    enabledCategories.add(match.key);
  }
}

function countActiveAttrFilters() {
  let n = 0;
  if (attrFilters.objectType) n += 1;
  if (attrFilters.regime) n += 1;
  if (attrFilters.status) n += 1;
  if (Number.isFinite(attrFilters.altMin)) n += 1;
  if (Number.isFinite(attrFilters.altMax)) n += 1;
  if (Number.isFinite(attrFilters.incMin)) n += 1;
  if (Number.isFinite(attrFilters.incMax)) n += 1;
  if (attrFilters.eccMax < 0.999) n += 1;
  return n;
}

function isObjVisible(obj) {
  if (!enabledCategories.has(getCategoryKey(obj))) return false;
  if (attrFilters.objectType && obj.objectType !== attrFilters.objectType) return false;
  if (attrFilters.regime && obj.regime !== attrFilters.regime) return false;
  if (attrFilters.status && obj.status !== attrFilters.status) return false;

  const hasAltFilter = Number.isFinite(attrFilters.altMin) || Number.isFinite(attrFilters.altMax);
  const hasIncFilter = Number.isFinite(attrFilters.incMin) || Number.isFinite(attrFilters.incMax);
  const hasEccFilter = attrFilters.eccMax < 0.999;

  if (hasAltFilter || hasIncFilter || hasEccFilter) {
    const me = obj.meanElements;
    if (hasAltFilter) {
      const alt = me?.meanAltKm ?? (Number.isFinite(obj.elements?.a) ? obj.elements.a - EARTH_RADIUS_KM : NaN);
      if (!Number.isFinite(alt)) return false;
      if (Number.isFinite(attrFilters.altMin) && alt < attrFilters.altMin) return false;
      if (Number.isFinite(attrFilters.altMax) && alt > attrFilters.altMax) return false;
    }
    if (hasIncFilter) {
      const inc = me?.inclinationDeg ?? (Number.isFinite(obj.elements?.i) ? (obj.elements.i * 180) / Math.PI : NaN);
      if (!Number.isFinite(inc)) return false;
      if (Number.isFinite(attrFilters.incMin) && inc < attrFilters.incMin) return false;
      if (Number.isFinite(attrFilters.incMax) && inc > attrFilters.incMax) return false;
    }
    if (hasEccFilter) {
      const ecc = me?.eccentricity ?? obj.elements?.e;
      if (!Number.isFinite(ecc) || ecc > attrFilters.eccMax) return false;
    }
  }
  return true;
}

function getAuthoritativeSimDate(nowPerf = performance.now()) {
  if (clockMode === 'REAL-TIME') return new Date();
  if (clockMode === 'PAUSED') return new Date(anchorSimMs);
  return new Date(anchorSimMs + (nowPerf - anchorPerfMs) * speed);
}

function updateClockModeBadge() {
  const badge = el('clockModeBadge');
  if (!badge) return;
  badge.textContent = clockMode;
  badge.style.color = clockMode === 'REAL-TIME'
    ? '#34d399'
    : clockMode === 'ACCELERATED'
      ? '#38d9f5'
      : '#f59e0b';
}

function forcePropagateNow(targetDate) {
  simDate = targetDate;
  if (allObjects.length) {
    sceneApi.updatePopulation(simDate, allObjects.length);
  }
  sceneApi.updateFocusedObject(simDate);
  updateSelectedLiveTelemetry();
  el('utcClock').textContent = formatClock(simDate);
  updateClockModeBadge();
}

function resyncToRealTime() {
  playing = true;
  speed = 1;
  clockMode = 'REAL-TIME';
  el('speedSelect').value = '1';
  anchorSimMs = Date.now();
  anchorPerfMs = performance.now();
  updatePlayButtonUI();
  forcePropagateNow(new Date(anchorSimMs));
}

function populateDynamicFilterOptions() {
  const types = new Set();
  const regimes = new Set();
  const statuses = new Set();
  for (const o of allObjects) {
    if (o.objectType) types.add(o.objectType);
    if (o.regime) regimes.add(o.regime);
    if (o.status) statuses.add(o.status);
  }
  const fillSelect = (id, label, values, prevValue) => {
    const sel = el(id);
    if (!sel) return;
    sel.replaceChildren();
    const def = document.createElement('option');
    def.value = '';
    def.textContent = label;
    sel.append(def);
    for (const v of Array.from(values).sort()) {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      sel.append(opt);
    }
    sel.value = values.has(prevValue) ? prevValue : '';
  };
  fillSelect('filterType', 'All types', types, attrFilters.objectType);
  fillSelect('filterRegime', 'All regimes', regimes, attrFilters.regime);
  fillSelect('filterStatus', 'All statuses', statuses, attrFilters.status);
}

function syncCategoryUI() {
  el('categoryToggles').querySelectorAll('input[data-cat-key]').forEach((input) => {
    input.checked = enabledCategories.has(input.dataset.catKey);
  });
  const master = el('masterCatToggle');
  if (master) master.checked = enabledCategories.size === CATEGORY_DEFS.length;
}

function renderCategoryToggles() {
  const host = el('categoryToggles');
  host.replaceChildren();

  const counts = {};
  for (const d of CATEGORY_DEFS) counts[d.key] = 0;
  for (const o of allObjects) counts[getCategoryKey(o)] += 1;

  const masterLabel = document.createElement('label');
  masterLabel.className = 'vis-toggle';
  const masterSpan = document.createElement('span');
  masterSpan.className = 'vis-toggle-label';
  const masterName = document.createElement('span');
  masterName.className = 'vis-toggle-name';
  masterName.textContent = 'All Categories';
  masterName.style.fontWeight = '600';
  masterSpan.append(masterName);
  const masterCount = document.createElement('span');
  masterCount.className = 'vis-toggle-count';
  masterCount.textContent = allObjects.length.toLocaleString();
  const masterInput = document.createElement('input');
  masterInput.type = 'checkbox';
  masterInput.id = 'masterCatToggle';
  masterInput.checked = enabledCategories.size === CATEGORY_DEFS.length;
  masterInput.addEventListener('change', () => {
    if (masterInput.checked) {
      CATEGORY_DEFS.forEach((d) => enabledCategories.add(d.key));
    } else {
      enabledCategories.clear();
    }
    syncCategoryUI();
    applyFilters();
  });
  const masterTrack = document.createElement('span');
  masterTrack.className = 'vis-toggle-track';
  masterLabel.append(masterSpan, masterCount, masterInput, masterTrack);
  host.append(masterLabel);

  for (const def of CATEGORY_DEFS) {
    const row = document.createElement('div');
    row.className = 'vis-cat-row';

    const label = document.createElement('label');
    label.className = 'vis-toggle';
    const left = document.createElement('span');
    left.className = 'vis-toggle-label';
    const dot = document.createElement('span');
    dot.className = 'vis-toggle-dot';
    dot.style.background = def.color;
    const name = document.createElement('span');
    name.className = 'vis-toggle-name';
    name.textContent = def.label;
    left.append(dot, name);

    const countSpan = document.createElement('span');
    countSpan.className = 'vis-toggle-count';
    countSpan.textContent = (counts[def.key] || 0).toLocaleString();

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.catKey = def.key;
    input.checked = enabledCategories.has(def.key);
    input.addEventListener('change', () => {
      if (input.checked) enabledCategories.add(def.key);
      else enabledCategories.delete(def.key);
      syncCategoryUI();
      applyFilters();
    });

    const track = document.createElement('span');
    track.className = 'vis-toggle-track';
    label.append(left, countSpan, input, track);

    const isolateBtn = document.createElement('button');
    isolateBtn.type = 'button';
    isolateBtn.className = 'vis-isolate-btn';
    isolateBtn.textContent = 'Only';
    isolateBtn.title = `Isolate ${def.label} only`;
    isolateBtn.setAttribute('aria-label', `Isolate ${def.label} only`);
    isolateBtn.addEventListener('click', () => {
      enabledCategories.clear();
      enabledCategories.add(def.key);
      syncCategoryUI();
      applyFilters();
    });

    row.append(label, isolateBtn);
    host.append(row);
  }
}

function syncPopulationCounters(overrideStats = null) {
  const stats = overrideStats || sceneApi.getPopulationStats();
  const counters = computeVisualiserCounters(stats, allObjects.length);
  const loadedEl = el('loadedCountLabel');
  const visibleEl = el('visibleCountLabel');
  const densityNote = el('densityNote');
  const densityShownEl = el('densityShownLabel');
  if (loadedEl) loadedEl.textContent = counters.loadedText;
  if (visibleEl) visibleEl.textContent = counters.visibleText;
  if (densityShownEl) densityShownEl.textContent = counters.displayedText;
  if (densityNote) {
    densityNote.hidden = counters.loaded === 0 && !allObjects.length;
  }
  return counters;
}

function updateTransparencyPanel() {
  if (!el('tpRaw')) return;
  const stats = sceneApi.getPopulationStats();
  const acc = catalogData?.accounting || {};
  const loaded = allObjects.length;
  const validEl = acc.usableElements ?? loaded;
  const excludedTotal = acc.missingOrInvalidElements ?? (
    (acc.missingIdCount ?? 0) + (acc.missingElementsCount ?? 0) + (acc.invalidElementsCount ?? 0)
  );
  const summary = catalogData?.summary || {};
  const statusLabel = deriveDataStatusLabel(catalogData);

  el('tpStatusLabel').textContent = statusLabel;
  el('tpSource').textContent = catalogData?.source === 'keeptrack'
    ? 'KeepTrack V4'
    : catalogData?.source === 'demo'
      ? 'Synthetic demo'
      : 'CelesTrak fallback';
  el('tpCache').textContent = catalogData?.source === 'demo'
    ? 'UNAVAILABLE'
    : (catalogData?.cacheHit ? 'CACHED' : 'LIVE FETCH');
  el('tpFetched').textContent = catalogData?.fetchedAt
    ? formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode, includeZone: true, includeSeconds: false })
    : 'Unavailable';
  el('tpRaw').textContent = (acc.rawReturned ?? loaded).toLocaleString();
  el('tpParsed').textContent = loaded.toLocaleString();
  el('tpValid').textContent = validEl.toLocaleString();
  el('tpPropOk').textContent = stats.propagated.toLocaleString();
  el('tpPropFail').textContent = stats.failed.toLocaleString();
  el('tpExcluded').textContent = excludedTotal.toLocaleString();
  el('tpFilteredIn').textContent = stats.visible.toLocaleString();
  el('tpFiltered').textContent = stats.hiddenByFilter.toLocaleString();
  el('tpRendered').textContent = stats.displayVisible.toLocaleString();

  if (Number.isFinite(summary.medianTleAgeHours)) {
    el('tpFreshness').textContent = summary.medianTleAgeHours < 48
      ? `${summary.medianTleAgeHours.toFixed(1)}h`
      : `${(summary.medianTleAgeHours / 24).toFixed(1)}d`;
  } else {
    el('tpFreshness').textContent = 'Unavailable';
  }
  el('tpStaleCount').textContent = Number.isFinite(summary.staleTleCount)
    ? summary.staleTleCount.toLocaleString()
    : 'Unavailable';
}

function syncOrbitDisplay() {
  const showSelectedOrbit = orbitMode === 'selected' || orbitMode === 'overview';
  const showPlane = el('togglePlane').checked;
  sceneApi.setSelectedOrbitVisible(showSelectedOrbit, showPlane);

  const limitWrap = el('orbitLimitWrap');
  if (limitWrap) {
    limitWrap.hidden = !(orbitMode === 'category' || orbitMode === 'overview');
  }

  if (orbitMode === 'objects' || orbitMode === 'selected') {
    sceneApi.clearSampleOrbits();
    sceneApi.setSampleOrbitsVisible(false);
    return;
  }

  // Mode C ('category') & Mode D ('overview')
  const visSubset = allObjects.filter(isObjVisible);
  if (orbitMode === 'category') {
    // Only sample up to maxSampledOrbits distributed evenly across currently enabled categories
    const activeByCat = new Map();
    for (const o of visSubset) {
      const k = getCategoryKey(o);
      if (!activeByCat.has(k)) activeByCat.set(k, []);
      activeByCat.get(k).push(o);
    }
    const perCat = activeByCat.size ? Math.max(1, Math.floor(maxSampledOrbits / activeByCat.size)) : 0;
    const sampled = [];
    for (const list of activeByCat.values()) {
      const stride = Math.max(1, Math.floor(list.length / perCat));
      for (let i = 0; i < list.length && sampled.length < maxSampledOrbits; i += stride) {
        sampled.push(list[i]);
      }
    }
    sceneApi.setSampleOrbits(sampled, simDate, { maxPaths: maxSampledOrbits, opacity: 0.28, visible: true });
  } else {
    // Mode D: full orbital structure overview (bounded cleanly for performance & Earth legibility)
    sceneApi.setSampleOrbits(visSubset, simDate, { maxPaths: maxSampledOrbits, opacity: 0.17, visible: true });
  }
}

function applyFilters() {
  sceneApi.applyVisibilityFilter(isObjVisible);
  syncPopulationCounters();
  el('activeFilterBadge').textContent = `${countActiveAttrFilters()} active`;
  updateTransparencyPanel();
  syncOrbitDisplay();
  renderSearchResults();
  if (allObjects.length) {
    reportLearnInteraction('filter-changed', { visibleCount: allObjects.filter(isObjVisible).length });
  }
}

function resetAllFilters() {
  CATEGORY_DEFS.forEach((d) => enabledCategories.add(d.key));
  attrFilters.objectType = '';
  attrFilters.regime = '';
  attrFilters.status = '';
  attrFilters.altMin = NaN;
  attrFilters.altMax = NaN;
  attrFilters.incMin = NaN;
  attrFilters.incMax = NaN;
  attrFilters.eccMax = 1.0;

  if (el('filterType')) el('filterType').value = '';
  if (el('filterRegime')) el('filterRegime').value = '';
  if (el('filterStatus')) el('filterStatus').value = '';
  if (el('filterAltMin')) el('filterAltMin').value = '';
  if (el('filterAltMax')) el('filterAltMax').value = '';
  if (el('filterIncMin')) el('filterIncMin').value = '';
  if (el('filterIncMax')) el('filterIncMax').value = '';
  if (el('filterEccMax')) el('filterEccMax').value = '1';
  if (el('filterEccVal')) el('filterEccVal').textContent = '1.00';
  if (el('searchInput')) el('searchInput').value = '';

  syncCategoryUI();
  applyFilters();
}

function renderSearchResults() {
  const query = el('searchInput').value.trim().toLowerCase();
  const list = el('searchResults');
  list.replaceChildren();
  const pool = query
    ? allObjects.filter((o) =>
        o.name.toLowerCase().includes(query) ||
        String(o.id).toLowerCase().includes(query) ||
        (o.altName || '').toLowerCase().includes(query) ||
        (o.constellation || '').toLowerCase().includes(query)
      )
    : allObjects.filter(isObjVisible);
  el('searchCount').textContent = pool.length.toLocaleString();

  const shown = pool.slice(0, 35);
  for (const obj of shown) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vis-search-item';
    btn.setAttribute('aria-pressed', String(selectedObject?.id === obj.id));
    const nameSpan = document.createElement('span');
    nameSpan.textContent = obj.name;
    nameSpan.style.overflow = 'hidden';
    nameSpan.style.textOverflow = 'ellipsis';
    nameSpan.style.whiteSpace = 'nowrap';
    const idSpan = document.createElement('span');
    idSpan.textContent = `${obj.id} · ${obj.regime}`;
    btn.append(nameSpan, idSpan);
    btn.addEventListener('click', () => selectObject(obj, true));
    list.append(btn);
  }
  if (!shown.length) {
    const empty = document.createElement('div');
    empty.className = 'field-note';
    empty.textContent = 'No matching objects in catalogue.';
    list.append(empty);
  }
}

function clearSelection() {
  selectedObject = null;
  sceneApi.clearFocusVisuals();
  el('objRegimeTag').textContent = '—';
  el('objName').textContent = 'Select an object';
  [
    'objId', 'objCategory', 'objType', 'objConst', 'objCountry', 'objStatus',
    'objAlt', 'objApsides', 'objSma', 'objEcc', 'objInc', 'objRaan', 'objArgp',
    'objMa', 'objMeanMotion', 'objPeriod', 'objSource', 'objEpoch', 'objAge',
    'objRetrieved', 'objPropStatus', 'objModelClass', 'objModelDims', 'objModelBasis'
  ].forEach((id) => {
    const node = el(id);
    if (node) {
      node.textContent = 'Unavailable';
      node.style.color = '';
    }
  });
  el('objSvgWrap').replaceChildren();
  el('compareObjLink').href = '/traffic-analysis';
  renderSearchResults();
  refreshLearnContext();
}

function selectObject(obj, focusCamera = false) {
  if (!obj) return;
  selectedObject = obj;
  const showOrbit = orbitMode === 'selected' || orbitMode === 'overview';
  sceneApi.setFocusedObject(obj, simDate, {
    showOrbit,
    showPlane: el('togglePlane').checked
  });
  if (focusCamera) sceneApi.focusCameraOnObject(obj, simDate);

  el('objRegimeTag').textContent = formatOrUnavailable(obj.regime);
  el('objName').textContent = formatOrUnavailable(obj.name);
  el('objId').textContent = formatOrUnavailable(obj.id);
  el('objCategory').textContent = CATEGORY_LABEL_BY_KEY[getCategoryKey(obj)] || 'Unavailable';
  el('objType').textContent = formatOrUnavailable(obj.objectType);
  el('objConst').textContent = formatOrUnavailable(obj.constellation);
  el('objCountry').textContent = formatOrUnavailable(obj.country);
  el('objStatus').textContent = formatOrUnavailable(obj.status);
  el('objSource').textContent = formatOrUnavailable(obj.source);

  el('objSvgWrap').replaceChildren(makeSpacecraftSvg(obj.objectType, obj.constellation));

  const modelInfo = sceneApi.getFocusedModelInfo() || classifySpacecraftModel(obj);
  if (el('objModelClass')) el('objModelClass').textContent = modelInfo.label;
  if (el('objModelDims')) el('objModelDims').textContent = modelInfo.dimensionsText;
  if (el('objModelBasis')) el('objModelBasis').textContent = modelInfo.basis;

  if (obj.epoch && Number.isFinite(obj.epoch.getTime())) {
    el('objEpoch').textContent = formatDisplayDateTime(obj.epoch, { mode: timeMode, includeZone: true, includeSeconds: false });
    const age = formatElementAge(obj.epoch, simDate);
    el('objAge').textContent = age.text;
    el('objAge').style.color = age.stale ? '#fb923c' : '#eef6fc';
  } else {
    el('objEpoch').textContent = 'Unavailable';
    el('objAge').textContent = 'Unavailable';
    el('objAge').style.color = '';
  }

  el('objRetrieved').textContent = catalogData?.fetchedAt
    ? formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode, includeZone: true, includeSeconds: false })
    : 'Unavailable';

  el('compareObjLink').href = `/traffic-analysis?objectA=${encodeURIComponent(obj.id)}`;
  updateSelectedLiveTelemetry();
  renderSearchResults();
  reportLearnInteraction('object-selected');
}

function updateSelectedLiveTelemetry() {
  if (!selectedObject) return;
  const state = propagateObject(selectedObject, simDate);
  const me = selectedObject.meanElements;

  if (!state) {
    el('objAlt').textContent = 'Unavailable';
    el('objPropStatus').textContent = selectedObject._sgp4Reason
      ? `Failed (${selectedObject._sgp4Reason})`
      : 'Failed propagation';
    el('objPropStatus').style.color = '#fb7185';
  } else {
    const geo = eciToGeodetic(state.position, simDate);
    const altKm = geo && Number.isFinite(geo.heightKm)
      ? geo.heightKm
      : vectorMagnitude(state.position) - EARTH_RADIUS_KM;
    const osc = stateToElements(state);
    const periodSec = orbitalPeriodSeconds(osc.a);
    const peKm = Number.isFinite(osc.a) && Number.isFinite(osc.e) ? osc.a * (1 - osc.e) - EARTH_RADIUS_KM : NaN;
    const apKm = Number.isFinite(osc.a) && Number.isFinite(osc.e) ? osc.a * (1 + osc.e) - EARTH_RADIUS_KM : NaN;
    const meanMotion = me?.meanMotionRevPerDay ?? (Number.isFinite(periodSec) ? 86400 / periodSec : NaN);

    el('objAlt').textContent = Number.isFinite(altKm) ? `${altKm.toFixed(1)} km` : 'Unavailable';
    el('objApsides').textContent = Number.isFinite(peKm) && Number.isFinite(apKm)
      ? `${peKm.toFixed(0)} / ${apKm.toFixed(0)} km`
      : 'Unavailable';
    el('objSma').textContent = Number.isFinite(osc.a) ? `${osc.a.toFixed(1)} km` : 'Unavailable';
    el('objEcc').textContent = Number.isFinite(osc.e) ? osc.e.toFixed(5) : 'Unavailable';
    el('objInc').textContent = Number.isFinite(osc.i) ? `${((osc.i * 180) / Math.PI).toFixed(2)}°` : 'Unavailable';
    el('objPeriod').textContent = Number.isFinite(periodSec) ? `${(periodSec / 60).toFixed(1)} min` : 'Unavailable';
    el('objMeanMotion').textContent = Number.isFinite(meanMotion) ? `${meanMotion.toFixed(4)} rev/d` : 'Unavailable';

    const age = selectedObject.epoch ? formatElementAge(selectedObject.epoch, simDate) : null;
    if (age?.stale) {
      el('objPropStatus').textContent = 'Propagated OK (stale el.)';
      el('objPropStatus').style.color = '#fb923c';
    } else {
      el('objPropStatus').textContent = selectedObject.kind === 'kepler' ? 'Synthetic Kepler OK' : 'Propagated OK (SGP4)';
      el('objPropStatus').style.color = '#34d399';
    }
  }

  // Classical mean orbital angles from element set (degrees, 0–360)
  const normDeg = (v) => (Number.isFinite(v) ? `${(((v % 360) + 360) % 360).toFixed(2)}°` : 'Unavailable');
  el('objRaan').textContent = me ? normDeg(me.raanDeg) : (selectedObject.elements ? normDeg((selectedObject.elements.raan * 180) / Math.PI) : 'Unavailable');
  el('objArgp').textContent = me ? normDeg(me.argPericenterDeg) : (selectedObject.elements ? normDeg((selectedObject.elements.argp * 180) / Math.PI) : 'Unavailable');
  el('objMa').textContent = me ? normDeg(me.meanAnomalyDeg) : (selectedObject.elements ? normDeg((selectedObject.elements.meanAnomaly * 180) / Math.PI) : 'Unavailable');

  if (selectedObject.epoch) {
    const age = formatElementAge(selectedObject.epoch, simDate);
    el('objAge').textContent = age.text;
    el('objAge').style.color = age.stale ? '#fb923c' : '#eef6fc';
  }
}

// Hover & Click callbacks
const hoverCard = el('hoverCard');
sceneApi.onHover((hit) => {
  if (!hoverEnabled || !hit?.object) {
    hoverCard.hidden = true;
    return;
  }
  const obj = hit.object;
  el('hoverName').textContent = `${obj.name} (${obj.regime || '—'})`;
  el('hoverMeta').textContent = `NORAD ${obj.id} · ${CATEGORY_LABEL_BY_KEY[getCategoryKey(obj)] || obj.objectType}`;
  hoverCard.hidden = false;
  const hostW = el('canvasHost').clientWidth;
  const hostH = el('canvasHost').clientHeight;
  hoverCard.style.left = `${Math.min(Math.max(hit.x, 12), hostW - 250)}px`;
  hoverCard.style.top = `${Math.min(Math.max(hit.y, 44), hostH - 44)}px`;
});

sceneApi.onSelect((obj) => selectObject(obj, false));
sceneApi.onOrientationChange(({ rotationX, rotationY }) => drawAxesGizmo(el('axesGizmo'), rotationX, rotationY));
sceneApi.onCameraModeChange(({ mode, modelInfo }) => {
  const chip = el('cameraModeChip');
  const txt = el('cameraModeText');
  const focusBtn = el('focusObjBtn');
  if (chip) {
    chip.hidden = mode !== 'track';
  }
  if (mode === 'track' && txt) {
    const label = modelInfo?.label || 'spacecraft';
    txt.textContent = `Tracking ${label} (representative) · Drag to orbit · Scroll to zoom`;
  }
  if (focusBtn) {
    focusBtn.textContent = mode === 'track' ? 'Re-center' : 'Inspect 3D';
  }
});

// Category quick buttons
el('catsAllBtn')?.addEventListener('click', () => {
  CATEGORY_DEFS.forEach((d) => enabledCategories.add(d.key));
  syncCategoryUI();
  applyFilters();
});
el('catsNoneBtn')?.addEventListener('click', () => {
  enabledCategories.clear();
  syncCategoryUI();
  applyFilters();
});
el('resetFiltersBtn')?.addEventListener('click', resetAllFilters);

// Advanced Orbital Filters
el('filterType')?.addEventListener('change', (e) => { attrFilters.objectType = e.target.value; applyFilters(); });
el('filterRegime')?.addEventListener('change', (e) => { attrFilters.regime = e.target.value; applyFilters(); });
el('filterStatus')?.addEventListener('change', (e) => { attrFilters.status = e.target.value; applyFilters(); });
const parseOptNum = (val) => {
  const s = String(val ?? '').trim();
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
el('filterAltMin')?.addEventListener('input', (e) => { attrFilters.altMin = parseOptNum(e.target.value); applyFilters(); });
el('filterAltMax')?.addEventListener('input', (e) => { attrFilters.altMax = parseOptNum(e.target.value); applyFilters(); });
el('filterIncMin')?.addEventListener('input', (e) => { attrFilters.incMin = parseOptNum(e.target.value); applyFilters(); });
el('filterIncMax')?.addEventListener('input', (e) => { attrFilters.incMax = parseOptNum(e.target.value); applyFilters(); });
el('filterEccMax')?.addEventListener('input', (e) => {
  const v = Number(e.target.value);
  attrFilters.eccMax = Number.isFinite(v) ? v : 1.0;
  el('filterEccVal').textContent = attrFilters.eccMax.toFixed(2);
  applyFilters();
});

// Trajectory Display Mode Segmented Buttons
document.querySelectorAll('#orbitModeGroup [data-orbit-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    orbitMode = btn.dataset.orbitMode;
    document.querySelectorAll('#orbitModeGroup [data-orbit-mode]').forEach((b) => {
      const active = b.dataset.orbitMode === orbitMode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', String(active));
    });
    reportLearnInteraction('orbit-mode-changed', { mode: orbitMode });
    syncOrbitDisplay();
  });
});
el('orbitLimitSlider')?.addEventListener('input', (e) => {
  maxSampledOrbits = Number(e.target.value) || 45;
  el('orbitLimitVal').textContent = String(maxSampledOrbits);
});
el('orbitLimitSlider')?.addEventListener('change', () => {
  if (orbitMode === 'category' || orbitMode === 'overview') syncOrbitDisplay();
});

// GPU Marker Controls
el('markerSizeSlider')?.addEventListener('input', (e) => {
  const v = Number(e.target.value);
  el('markerSizeVal').textContent = `${v.toFixed(2)}×`;
  sceneApi.setMarkerOptions({ sizeScale: v });
});
el('markerOpacitySlider')?.addEventListener('input', (e) => {
  const v = Number(e.target.value);
  el('markerOpacityVal').textContent = `${Math.round(v * 100)}%`;
  sceneApi.setMarkerOptions({ opacityScale: v });
});
el('markerDensitySlider')?.addEventListener('input', (e) => {
  const v = Number(e.target.value);
  el('markerDensityVal').textContent = `${Math.round(v * 100)}%`;
  sceneApi.setMarkerOptions({ density: v });
  syncPopulationCounters();
  updateTransparencyPanel();
});
el('toggleBoost')?.addEventListener('change', (e) => {
  sceneApi.setMarkerOptions({ enhancedVisibility: e.target.checked });
});
el('toggleHighlight')?.addEventListener('change', (e) => {
  sceneApi.setMarkerOptions({ highlightSelected: e.target.checked });
});

// View Options Toggles
el('toggleShells')?.addEventListener('change', (e) => {
  const show = e.target.checked;
  sceneApi.layers.forEach((mesh) => { mesh.visible = show; });
  reportLearnInteraction('shells-toggled', { visible: show });
});
el('togglePlane')?.addEventListener('change', (e) => {
  sceneApi.setSelectedPlaneVisible(e.target.checked);
  reportLearnInteraction('plane-toggled', { visible: e.target.checked });
});
el('toggleHover')?.addEventListener('change', (e) => {
  hoverEnabled = e.target.checked;
  if (!hoverEnabled) hoverCard.hidden = true;
});
el('resetCameraBtn')?.addEventListener('click', () => sceneApi.resetCamera());
el('exitTrackBtn')?.addEventListener('click', () => sceneApi.exitTrackMode());
el('focusObjBtn')?.addEventListener('click', () => {
  if (selectedObject) {
    sceneApi.inspectObject(selectedObject, simDate);
    reportLearnInteraction('inspect-3d');
  }
});
el('clearSelectionBtn')?.addEventListener('click', clearSelection);
el('searchInput')?.addEventListener('input', renderSearchResults);

// Performance notice chip actions
el('perfReduceBtn')?.addEventListener('click', () => {
  const nextDensity = 0.5;
  el('markerDensitySlider').value = String(nextDensity);
  el('markerDensityVal').textContent = '50%';
  sceneApi.setMarkerOptions({ density: nextDensity });
  syncPopulationCounters();
  updateTransparencyPanel();
  el('perfChip').hidden = true;
  perfHintDismissed = true;
});
el('perfDismissBtn')?.addEventListener('click', () => {
  el('perfChip').hidden = true;
  perfHintDismissed = true;
});

// Clock Dock
const playBtn = el('playPauseBtn');
const playIcon = el('playIcon');
function updatePlayButtonUI() {
  playBtn.setAttribute('aria-pressed', String(playing));
  playBtn.setAttribute('aria-label', playing ? 'Pause simulation' : 'Play simulation');
  playIcon.replaceChildren();
  const ns = 'http://www.w3.org/2000/svg';
  if (playing) {
    const r1 = document.createElementNS(ns, 'rect');
    r1.setAttribute('x', '3'); r1.setAttribute('y', '2.5'); r1.setAttribute('width', '3.5'); r1.setAttribute('height', '11'); r1.setAttribute('rx', '1');
    const r2 = document.createElementNS(ns, 'rect');
    r2.setAttribute('x', '9.5'); r2.setAttribute('y', '2.5'); r2.setAttribute('width', '3.5'); r2.setAttribute('height', '11'); r2.setAttribute('rx', '1');
    playIcon.append(r1, r2);
  } else {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M4.5 2.6l8.8 5.4-8.8 5.4V2.6z');
    playIcon.append(p);
  }
}

function togglePlayPause() {
  if (playing) {
    anchorSimMs = getAuthoritativeSimDate().getTime();
    anchorPerfMs = performance.now();
    playing = false;
    clockMode = 'PAUSED';
  } else {
    playing = true;
    anchorPerfMs = performance.now();
    if (speed === 1 && Math.abs(Date.now() - anchorSimMs) < 5000) {
      clockMode = 'REAL-TIME';
    } else if (speed > 1) {
      clockMode = 'ACCELERATED';
    } else {
      clockMode = 'HISTORICAL';
    }
  }
  updatePlayButtonUI();
  updateClockModeBadge();
}

function stepMinutes(deltaMin) {
  const base = getAuthoritativeSimDate().getTime();
  anchorSimMs = base + deltaMin * 60 * 1000;
  anchorPerfMs = performance.now();
  clockMode = playing ? 'HISTORICAL' : 'PAUSED';
  forcePropagateNow(new Date(anchorSimMs));
}

playBtn.addEventListener('click', togglePlayPause);
el('stepBackBtn').addEventListener('click', () => stepMinutes(-5));
el('stepFwdBtn').addEventListener('click', () => stepMinutes(5));

el('speedSelect').addEventListener('change', (e) => {
  const nextSpeed = Number(e.target.value) || 1;
  if (nextSpeed === 1) {
    // Returning to 1x ALWAYS re-synchronises to wall-clock real time and immediately recomputes positions
    resyncToRealTime();
    return;
  }
  anchorSimMs = getAuthoritativeSimDate().getTime();
  anchorPerfMs = performance.now();
  speed = nextSpeed;
  playing = true;
  clockMode = 'ACCELERATED';
  updatePlayButtonUI();
  forcePropagateNow(new Date(anchorSimMs));
});

el('tzToggleBtn').addEventListener('click', () => {
  timeMode = setTimeDisplayMode(timeMode === 'utc' ? 'local' : 'utc');
  syncTzButtonUI();
  el('utcClock').textContent = formatClock(simDate);
  reportLearnInteraction('time-mode-toggled', { mode: timeMode });
  if (selectedObject?.epoch) {
    el('objEpoch').textContent = formatDisplayDateTime(selectedObject.epoch, { mode: timeMode, includeZone: true, includeSeconds: false });
  }
  if (selectedObject && catalogData?.fetchedAt) {
    el('objRetrieved').textContent = formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode, includeZone: true, includeSeconds: false });
  }
  updateTransparencyPanel();
});

el('nowBtn').addEventListener('click', resyncToRealTime);

// Keyboard accessibility (ignored while typing inside form controls)
window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
  if (el('accountingDialog')?.open) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
  } else if (e.key === 'r' || e.key === 'R') {
    sceneApi.resetCamera();
  } else if (e.key === 'f' || e.key === 'F') {
    if (selectedObject) sceneApi.inspectObject(selectedObject, simDate);
  } else if (e.key === 'ArrowLeft') {
    stepMinutes(-5);
  } else if (e.key === 'ArrowRight') {
    stepMinutes(5);
  } else if (e.key === 'Escape') {
    hoverCard.hidden = true;
    if (sceneApi.getCameraMode() === 'track') sceneApi.exitTrackMode();
  }
});

// Accounting Dialog
const accDialog = el('accountingDialog');
el('accountingBtn').addEventListener('click', () => {
  const stats = sceneApi.getPopulationStats();
  const rStats = sceneApi.getRenderStats();
  const acc = catalogData?.accounting || {};
  const statusLabel = deriveDataStatusLabel(catalogData);
  el('accSourceLine').textContent = `Status: ${statusLabel} · Source: ${catalogData?.format || 'Unavailable'} · Retrieved: ${formatDisplayDateTime(catalogData?.fetchedAt, { mode: timeMode })} · Catalogue Updated: ${formatDisplayDateTime(catalogData?.sourceUpdatedAt, { mode: timeMode })}`;
  const items = [
    ['Raw Returned', acc.rawReturned ?? allObjects.length],
    ['Parsed / Loaded', allObjects.length],
    ['Duplicates Removed', acc.duplicatesRemoved ?? 0],
    ['Missing ID (excluded)', acc.missingIdCount ?? 0],
    ['Missing/Invalid Elem', (acc.missingElementsCount ?? 0) + (acc.invalidElementsCount ?? 0)],
    ['TLE / OMM Records', `${acc.tleRecords ?? 0} / ${acc.ommRecords ?? 0}`],
    ['Propagated OK', stats.propagated],
    ['Propagation Failed', stats.failed],
    ['Match Filters / Hidden', `${stats.visible} / ${stats.hiddenByFilter}`],
    ['Displayed / Thinned', `${stats.displayVisible} / ${stats.thinnedByDensity}`],
    ['Median / Stale >14d', `${Number.isFinite(catalogData?.summary?.medianTleAgeHours) ? `${catalogData.summary.medianTleAgeHours.toFixed(1)}h` : 'Unavailable'} / ${(catalogData?.summary?.staleTleCount ?? 0).toLocaleString()}`],
    ['Prop. Init / Tick', `${stats.initialPropagationMs ?? 0} ms / ${stats.lastTickMs ?? 0} ms`],
    ['Render Draw Calls', `${rStats.drawCalls} (${rStats.frameMs} ms)`],
    ['Sampled Orbits', rStats.sampleOrbitCount],
    ['Renderer Mode', rStats.isSoftwareRenderer ? 'Software WebGL' : 'Hardware GPU']
  ];
  const grid = el('accGrid');
  grid.replaceChildren();
  for (const [k, v] of items) {
    const box = document.createElement('div');
    box.className = 'acc-box';
    const s = document.createElement('span'); s.textContent = k;
    const st = document.createElement('strong'); st.textContent = typeof v === 'number' ? v.toLocaleString() : v;
    box.append(s, st);
    grid.append(box);
  }
  const failReasons = sceneApi.getFailureReasons();
  const failEntries = Object.entries(failReasons).sort((a, b) => b[1] - a[1]);
  el('accPropFailList').textContent = failEntries.length
    ? failEntries.map(([reason, count]) => `${count.toLocaleString()} × ${reason}`).join('\n')
    : 'No runtime SGP4/SDP4 propagation failures recorded.';
  const ex = acc.excludedSamples || [];
  el('accExcludedList').textContent = ex.length
    ? ex.map((item) => `[${item.id}] ${item.name} — ${item.reason}`).join('\n')
    : 'No malformed or excluded records reported.';
  accDialog.showModal();
});
el('closeAccountingBtn').addEventListener('click', () => accDialog.close());

// Animation Loop (authoritative wall-clock synced; skips heavy propagation while PAUSED)
function tick(nowMs) {
  simDate = getAuthoritativeSimDate(nowMs);
  if (clockMode !== 'PAUSED' && nowMs - lastPopUpdateMs > 180) {
    lastPopUpdateMs = nowMs;
    const changed = sceneApi.updatePopulation(simDate, 5500);
    if (changed) {
      syncPopulationCounters();
      updateTransparencyPanel();
    }
    sceneApi.updateFocusedObject(simDate);
  }
  if (nowMs - lastClockDrawMs > 350) {
    lastClockDrawMs = nowMs;
    el('utcClock').textContent = formatClock(simDate);
    if (clockMode !== 'PAUSED') updateSelectedLiveTelemetry();
  }
  if (!perfHintDismissed && nowMs - lastPerfCheckMs > 3500 && allObjects.length > 10000) {
    lastPerfCheckMs = nowMs;
    const rStats = sceneApi.getRenderStats();
    if (!rStats.isSoftwareRenderer && rStats.frameMs > 75 && sceneApi.getMarkerOptions().density > 0.6) {
      el('perfChipText').textContent = `Slow render (${rStats.frameMs} ms/frame) — thin display density?`;
      el('perfChip').hidden = false;
    }
  }
  sceneApi.render(simDate);
  requestAnimationFrame(tick);
}

// Mount AI Analyst (multi-mode with full orbital element grounding)
function buildSelectedObjectContext() {
  if (!selectedObject) return null;
  const m = selectedObject.meanElements;
  const normDeg = (v) => (Number.isFinite(v) ? Number((((v % 360) + 360) % 360).toFixed(2)) : null);
  const st = propagateObject(selectedObject, simDate);
  const osc = st ? stateToElements(st) : null;
  const periodSec = osc ? orbitalPeriodSeconds(osc.a) : NaN;
  const peKm = osc && Number.isFinite(osc.a) && Number.isFinite(osc.e) ? Math.round(osc.a * (1 - osc.e) - EARTH_RADIUS_KM) : null;
  const apKm = osc && Number.isFinite(osc.a) && Number.isFinite(osc.e) ? Math.round(osc.a * (1 + osc.e) - EARTH_RADIUS_KM) : null;
  const ageObj = selectedObject.epoch ? formatElementAge(selectedObject.epoch, simDate) : null;
  return {
    id: selectedObject.id,
    name: selectedObject.name,
    type: selectedObject.objectType,
    constellation: selectedObject.constellation,
    status: selectedObject.status,
    regime: selectedObject.regime,
    country: selectedObject.country,
    referenceFrame: REFERENCE_FRAME,
    meanAltKm: Number.isFinite(m?.meanAltKm) ? Math.round(m.meanAltKm) : null,
    semiMajorAxisKm: osc && Number.isFinite(osc.a) ? Number(osc.a.toFixed(1)) : null,
    perigeeAltKm: peKm,
    apogeeAltKm: apKm,
    eccentricity: osc && Number.isFinite(osc.e) ? Number(osc.e.toFixed(5)) : (Number.isFinite(m?.eccentricity) ? Number(m.eccentricity.toFixed(5)) : null),
    inclinationDeg: Number.isFinite(m?.inclinationDeg) ? Number(m.inclinationDeg.toFixed(2)) : null,
    raanDeg: m ? normDeg(m.raanDeg) : (selectedObject.elements ? normDeg((selectedObject.elements.raan * 180) / Math.PI) : null),
    argpDeg: m ? normDeg(m.argPericenterDeg) : (selectedObject.elements ? normDeg((selectedObject.elements.argp * 180) / Math.PI) : null),
    meanAnomalyDeg: m ? normDeg(m.meanAnomalyDeg) : (selectedObject.elements ? normDeg((selectedObject.elements.meanAnomaly * 180) / Math.PI) : null),
    meanMotionRevDay: Number.isFinite(m?.meanMotionRevPerDay) ? Number(m.meanMotionRevPerDay.toFixed(4)) : null,
    periodMin: Number.isFinite(periodSec) ? Number((periodSec / 60).toFixed(1)) : null,
    modelClass: classifySpacecraftModel(selectedObject).label,
    epoch: selectedObject.epoch?.toISOString?.() || null,
    elementAge: ageObj?.text || null,
    propStatus: el('objPropStatus')?.textContent || null
  };
}

mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Orbital Analyst',
  environment: 'observed',
  modes: [
    {
      key: 'visualiser',
      label: 'Population',
      env: 'observed',
      presets: [
        'Explain why LEO hosts the densest constellation traffic',
        'What are the limitations of SGP4 TLE propagation?'
      ]
    },
    {
      key: 'object',
      label: 'Selected Object',
      env: 'observed',
      presets: [
        'Summarise the selected object and orbital regime',
        'Assess the element freshness and caveats for this object'
      ]
    },
    {
      key: 'general',
      label: 'Overview',
      env: 'observed',
      presets: [
        'What can and cannot be concluded from mean-element catalogues?'
      ]
    }
  ],
  getContext: () => ({
    source: catalogData?.format || 'unknown',
    dataState: catalogData?.partial ? 'partial' : deriveDataStatusLabel(catalogData).toLowerCase(),
    referenceFrame: REFERENCE_FRAME,
    fetchedAt: catalogData?.fetchedAt?.toISOString?.() || null,
    simulationTimeUtc: simDate.toISOString(),
    simulationSpeed: speed,
    clockMode,
    totalLoaded: allObjects.length,
    visibleCount: sceneApi.getPopulationStats().visible,
    enabledCategories: Array.from(enabledCategories),
    selectedObject: buildSelectedObjectContext()
  }),
  onAnalysisComplete: (analysis) => { lastAiAnalysis = analysis; }
});

// Export Scientific Analysis Report
el('visExportReportBtn')?.addEventListener('click', () => {
  const sel = buildSelectedObjectContext();
  const warnings = [];
  const summary = catalogData?.summary || {};
  if (sel && selectedObject?.epoch) {
    const age = formatElementAge(selectedObject.epoch, simDate);
    if (age.stale) warnings.push(`Selected object ${sel.name} (${sel.id}) has stale orbital elements (${age.text}).`);
  }
  if (catalogData?.source === 'celestrak-fallback') {
    warnings.push('Using CelesTrak GP Stations fallback dataset rather than the full KeepTrack V4 catalogue.');
  }
  const objects = sel ? [{
    id: sel.id,
    name: sel.name,
    fields: [
      { label: 'Category / Type', value: `${sel.constellation || sel.type || '—'} (${sel.type || '—'})` },
      { label: 'Regime / Status', value: `${sel.regime || '—'} · ${sel.status || '—'}` },
      { label: 'Semi-major Axis / Mean Alt', value: `${sel.semiMajorAxisKm ?? '—'} km / ${sel.meanAltKm ?? '—'} km` },
      { label: 'Perigee / Apogee', value: `${sel.perigeeAltKm ?? '—'} / ${sel.apogeeAltKm ?? '—'} km` },
      { label: 'Eccentricity / Inclination', value: `${sel.eccentricity ?? '—'} · ${sel.inclinationDeg ?? '—'}°` },
      { label: 'RAAN (Ω) / Arg. Perigee (ω) / M', value: `${sel.raanDeg ?? '—'}° / ${sel.argpDeg ?? '—'}° / ${sel.meanAnomalyDeg ?? '—'}°` },
      { label: 'Mean Motion / Period', value: `${sel.meanMotionRevDay ?? '—'} rev/d · ${sel.periodMin ?? '—'} min` },
      { label: 'Element Epoch / Age', value: `${sel.epoch || '—'} (${sel.elementAge || '—'})` }
    ]
  }] : [];

  openReportPreview({
    title: sel ? `Object Telemetry Report — ${sel.name}` : '3D Orbital Population Report',
    analysisType: sel ? 'Object Inspection (Visualiser)' : 'Population Overview (Visualiser)',
    environment: 'observed',
    referenceFrame: REFERENCE_FRAME,
    provenance: [
      { label: 'Catalogue Source', value: catalogData?.format || 'Unavailable' },
      { label: 'Data State', value: deriveDataStatusLabel(catalogData) },
      { label: 'Retrieved At (UTC)', value: catalogData?.fetchedAt?.toISOString?.() || 'Unavailable' },
      { label: 'Median Element Age', value: Number.isFinite(summary.medianTleAgeHours) ? `${summary.medianTleAgeHours.toFixed(1)} hours` : 'Unavailable' },
      { label: 'Stale Elements (>14d)', value: Number.isFinite(summary.staleTleCount) ? summary.staleTleCount.toLocaleString() : 'Unavailable' }
    ],
    warnings,
    objects,
    results: [
      { label: 'Simulation Time (UTC)', value: simDate.toISOString(), tag: 'Locally Calculated' },
      { label: 'Catalogue Loaded / Visible', value: `${allObjects.length.toLocaleString()} / ${sceneApi.getPopulationStats().visible.toLocaleString()}`, tag: 'Provider-Reported' },
      { label: 'Selected Object Propagation', value: sel?.propStatus || 'No object selected', tag: 'Locally Calculated' }
    ],
    aiAnalysis: lastAiAnalysis
  });
});

function updateStatusBadge(data) {
  const pill = el('statusPill');
  pill.classList.remove('loading', 'warn', 'fallback', 'demo');
  if (data?.partial) {
    pill.classList.add('loading');
    const total = Number(data.totalObjectsReported || data.totalObjects || 0);
    el('statusText').textContent = total > data.objects.length
      ? `PARTIAL (${data.objects.length.toLocaleString()} / ${total.toLocaleString()})`
      : `PARTIAL (${data.objects.length.toLocaleString()})`;
    pill.title = 'Progressive preview loaded while full tracked orbital catalogue finishes downloading.';
    return;
  }
  const label = deriveDataStatusLabel(data);
  const freshness = data?.source === 'keeptrack' ? evaluateCatalogueFreshness(data) : null;
  const reasonNote = freshness?.reasons?.length ? ` · ${freshness.reasons[0]}` : '';
  if (label === 'LIVE') {
    el('statusText').textContent = `LIVE (${data.objects.length.toLocaleString()})`;
    pill.title = `Verified live KeepTrack catalogue retrieved ${formatDisplayDateTime(data.fetchedAt, { mode: timeMode })}`;
  } else if (label === 'CACHED') {
    el('statusText').textContent = `CACHED (${data.objects.length.toLocaleString()})`;
    pill.title = `Cached KeepTrack catalogue retrieved ${formatDisplayDateTime(data.fetchedAt, { mode: timeMode })}${reasonNote}`;
  } else if (label === 'RECENT') {
    pill.classList.add('loading');
    el('statusText').textContent = `RECENT (${data.objects.length.toLocaleString()})`;
    pill.title = `Recent KeepTrack catalogue retrieved ${formatDisplayDateTime(data.fetchedAt, { mode: timeMode })}${reasonNote}`;
  } else if (label === 'UNVERIFIED') {
    pill.classList.add('warn');
    el('statusText').textContent = `UNVERIFIED (${data.objects.length.toLocaleString()})`;
    pill.title = `KeepTrack catalogue loaded, but freshness could not be confirmed as LIVE${reasonNote}`;
  } else if (label === 'STALE') {
    pill.classList.add('warn');
    el('statusText').textContent = `STALE (${data.objects.length.toLocaleString()})`;
    pill.title = `KeepTrack catalogue elements or upstream update timestamp are stale${reasonNote}`;
  } else if (label === 'FALLBACK') {
    pill.classList.add('fallback');
    el('statusText').textContent = `FALLBACK (${data.objects.length.toLocaleString()})`;
    pill.title = 'Limited CelesTrak GP stations subset — NOT the complete tracked catalogue';
  } else {
    pill.classList.add('demo');
    el('statusText').textContent = `UNAVAILABLE (${data.objects.length})`;
    pill.title = 'Live feeds unavailable — showing synthetic demonstration orbits only';
  }
}

let loadGeneration = 0;
let hideChipTimer = null;

function setLoadingChip({ visible = true, text = '', meta = '', isError = false, showRetry = false } = {}) {
  const chip = el('loadingChip');
  const txt = el('loadingChipText');
  const prog = el('loadingProgressText');
  const retry = el('loadingRetryBtn');
  if (hideChipTimer) {
    clearTimeout(hideChipTimer);
    hideChipTimer = null;
  }
  if (!chip) return;
  chip.hidden = !visible;
  chip.classList.toggle('is-error', Boolean(isError));
  if (txt && text !== undefined) txt.textContent = text;
  if (prog && meta !== undefined) prog.textContent = meta;
  if (retry) retry.hidden = !showRetry;
}

async function mountCatalogueDataset(dataset, { myGen, isPartial = false, stageText = 'Propagating orbital objects…' } = {}) {
  if (myGen !== loadGeneration) return false;
  catalogData = dataset;
  allObjects = dataset.objects || [];
  updateStatusBadge(dataset);

  const warnings = [];
  if (dataset.warning) warnings.push(dataset.warning);
  if (dataset.refreshCooldownSeconds) {
    warnings.push(`Refresh cooldown active (${dataset.refreshCooldownSeconds}s remaining); showing cached dataset.`);
  }
  if (warnings.length) {
    el('feedBanner').hidden = false;
    el('feedBanner').textContent = warnings.join(' ');
  } else {
    el('feedBanner').hidden = true;
  }

  const label = isPartial ? 'PARTIAL PREVIEW' : deriveDataStatusLabel(dataset);
  el('footerSourceInfo').textContent = `Status: ${label} · Source: ${dataset.format} · Retrieved ${formatDisplayDateTime(dataset.fetchedAt, { mode: timeMode })} · Estimated propagated positions (SGP4/SDP4, not live telemetry)`;

  populateDynamicFilterOptions();
  renderCategoryToggles();
  syncPopulationCounters({ totalLoaded: allObjects.length, visible: 0, displayVisible: 0, thinnedByDensity: 0 });

  const result = await sceneApi.setPopulationProgressive(allObjects, simDate, {
    colorFn: getObjectColorHex,
    visibilityFn: isObjVisible,
    chunkSize: 2800,
    frameBudgetMs: 13,
    isCancelled: () => myGen !== loadGeneration,
    onProgress: ({ processed, total }) => {
      if (myGen !== loadGeneration) return;
      const pct = total > 0 ? Math.round((processed / total) * 100) : 100;
      const stats = sceneApi.getPopulationStats();
      syncPopulationCounters({
        totalLoaded: total,
        visible: stats.visible,
        displayVisible: stats.displayVisible,
        thinnedByDensity: stats.thinnedByDensity
      });
      setLoadingChip({
        visible: true,
        text: stageText,
        meta: `${processed.toLocaleString()} / ${total.toLocaleString()} (${pct}%)`
      });
    }
  });

  if (result.cancelled || myGen !== loadGeneration) return false;
  applyFilters();

  const keepSelected = selectedObject && allObjects.find((o) => String(o.id) === String(selectedObject.id));
  const defaultPick =
    keepSelected ||
    (initialSelectId && allObjects.find((o) => String(o.id) === initialSelectId)) ||
    allObjects.find((o) => String(o.id ?? '').trim().replace(/^0+(?=\d)/, '') === '25544' && isObjVisible(o)) ||
    allObjects.find((o) => isSpaceStationObject(o) && isObjVisible(o)) ||
    allObjects.find((o) => isObjVisible(o) && o.constellation === 'Starlink') ||
    allObjects.find(isObjVisible) ||
    allObjects[0];
  if (defaultPick) selectObject(defaultPick, false);
  return true;
}

async function loadCatalogueAndMount({ refresh = false } = {}) {
  loadGeneration += 1;
  const myGen = loadGeneration;
  const tBootStart = performance.now();
  const refreshBtn = el('refreshBtn');
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Refreshing…';
  }
  setLoadingChip({
    visible: true,
    text: refresh ? 'Refreshing orbital catalogue…' : 'Connecting to orbital data source…',
    meta: '',
    isError: false,
    showRetry: false
  });

  let mountedSomething = false;
  let fullArrived = false;
  const previewCtrl = new AbortController();

  try {
    // Stage A: Instant browser IndexedDB cache hydration when available (background ETag check follows)
    let cached = null;
    if (!refresh) {
      cached = await loadCachedCatalogue();
      if (myGen !== loadGeneration) return;
      if (cached?.objects?.length) {
        const ok = await mountCatalogueDataset(cached, {
          myGen,
          isPartial: false,
          stageText: 'Mounting cached catalogue…'
        });
        if (ok) {
          mountedSomething = true;
          setLoadingChip({
            visible: true,
            text: 'Checking for newer orbital elements…',
            meta: `${cached.objects.length.toLocaleString()} cached`
          });
        }
      }
    }

    // Stage B & C: If nothing mounted yet, fetch preview slice + full catalogue in parallel
    const fullPromise = loadFullCatalogue({
      refresh,
      useBrowserCache: true,
      onStage: (stage, message) => {
        if (myGen !== loadGeneration || fullArrived) return;
        if (!mountedSomething) {
          setLoadingChip({ visible: true, text: message, meta: stage === 'download' ? 'Full dataset' : '' });
        }
      }
    });

    if (!mountedSomething) {
      loadCataloguePreview({ signal: previewCtrl.signal })
        .then(async (previewData) => {
          if (fullArrived || myGen !== loadGeneration || mountedSomething) return;
          if (!previewData?.objects?.length) return;
          const totalLabel = previewData.totalObjectsReported || previewData.totalObjects || previewData.objects.length;
          const ok = await mountCatalogueDataset(previewData, {
            myGen,
            isPartial: previewData.partial !== false,
            stageText: `Loading preview (${totalLabel.toLocaleString()} total)…`
          });
          if (ok && !fullArrived && myGen === loadGeneration) {
            mountedSomething = true;
            setLoadingChip({
              visible: true,
              text: 'Downloading full catalogue…',
              meta: `Showing ${previewData.objects.length.toLocaleString()} / ${totalLabel.toLocaleString()}`
            });
          }
        })
        .catch(() => {
          // Preview is an optional fast path; full catalogue handles authoritative errors
        });
    }

    // Stage D: Wait for authoritative full catalogue
    const fullData = await fullPromise;
    fullArrived = true;
    previewCtrl.abort();
    if (myGen !== loadGeneration) return;

    // Skip redundant re-propagation if ETag verified our already-mounted browser cache
    const unchangedCache = mountedSomething && cached && fullData.fromBrowserCache && fullData.objects?.length === cached.objects?.length && fullData.etag && fullData.etag === cached.etag;
    if (unchangedCache) {
      catalogData = fullData;
      updateStatusBadge(fullData);
      const elapsedS = ((performance.now() - tBootStart) / 1000).toFixed(1);
      setLoadingChip({
        visible: true,
        text: `Catalogue verified · ${fullData.objects.length.toLocaleString()} objects`,
        meta: `${elapsedS}s`
      });
      hideChipTimer = setTimeout(() => setLoadingChip({ visible: false }), 1800);
      return;
    }

    const ok = await mountCatalogueDataset(fullData, {
      myGen,
      isPartial: false,
      stageText: `Propagating full catalogue…`
    });
    if (ok && myGen === loadGeneration) {
      const elapsedS = ((performance.now() - tBootStart) / 1000).toFixed(1);
      const isFallback = fullData.source !== 'keeptrack';
      if (isFallback) {
        setLoadingChip({
          visible: true,
          text: fullData.source === 'demo'
            ? `Synthetic demo only · ${fullData.objects.length.toLocaleString()} orbits`
            : `Limited fallback subset · ${fullData.objects.length.toLocaleString()} objects`,
          meta: `Not full catalogue · ${elapsedS}s`,
          isError: true,
          showRetry: true
        });
      } else {
        const statusLbl = deriveDataStatusLabel(fullData).toLowerCase();
        const srcNote = fullData.fromBrowserCache ? 'browser cache' : (fullData.cacheHit ? 'server cache' : statusLbl);
        setLoadingChip({
          visible: true,
          text: `Catalogue ready · ${fullData.objects.length.toLocaleString()} objects`,
          meta: `${srcNote} · ${elapsedS}s`
        });
        hideChipTimer = setTimeout(() => setLoadingChip({ visible: false }), 2200);
      }
    }
  } catch (err) {
    previewCtrl.abort();
    if (myGen !== loadGeneration) return;
    el('statusPill').classList.add('warn');
    el('statusText').textContent = 'UNAVAILABLE';
    el('feedBanner').hidden = false;
    el('feedBanner').textContent = `Catalogue load failed: ${err?.message || 'Unknown error'}`;
    setLoadingChip({
      visible: true,
      text: `Catalogue load failed: ${err?.message || 'Network error'}`,
      meta: '',
      isError: true,
      showRetry: true
    });
    reportLearnInteraction('catalogue-unavailable');
  } finally {
    if (myGen === loadGeneration && refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Refresh';
    }
  }
}

el('refreshBtn')?.addEventListener('click', () => loadCatalogueAndMount({ refresh: true }));
el('loadingRetryBtn')?.addEventListener('click', () => loadCatalogueAndMount({ refresh: true }));

// Hydrate relocated live catalogue snapshot strip from /api/catalogue/status
async function hydrateCatalogueSnapshot() {
  const totalEl = el('snapTotal');
  const ageEl = el('snapMedianAge');
  const staleEl = el('snapStale');
  const srcEl = el('snapSource');
  const noteEl = el('snapNote');
  if (!totalEl || !ageEl || !staleEl || !srcEl) return;
  try {
    const res = await fetch('/api/catalogue/status', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const state = data.catalogueState || (data.isPending ? 'pending' : null);
    if (state === 'pending' || state === 'loading') {
      totalEl.textContent = 'Pending…';
      ageEl.textContent = '—';
      staleEl.textContent = '—';
      srcEl.textContent = state === 'loading' ? 'Initialising…' : 'Pending init';
      if (noteEl) {
        noteEl.textContent = data.pendingReason || 'Server catalogue has not finished initializing on this instance yet.';
      }
      return;
    }
    if (state === 'failed') {
      totalEl.textContent = 'Unavailable';
      ageEl.textContent = '—';
      staleEl.textContent = '—';
      srcEl.textContent = 'Unavailable';
      if (noteEl) {
        noteEl.textContent = data.lastError || 'Server catalogue initialization failed.';
      }
      return;
    }
    const rawTotal = data.totalObjects ?? data.summary?.totalObjects;
    const rawMed = data.medianTleAgeHours ?? data.summary?.medianTleAgeHours;
    const rawStale = data.staleTleCount ?? data.summary?.staleTleCount;
    const total = rawTotal === null || rawTotal === undefined || rawTotal === '' ? NaN : Number(rawTotal);
    const medHours = rawMed === null || rawMed === undefined || rawMed === '' ? NaN : Number(rawMed);
    const stale = rawStale === null || rawStale === undefined || rawStale === '' ? NaN : Number(rawStale);
    totalEl.textContent = Number.isFinite(total) ? total.toLocaleString() : 'Unavailable';
    ageEl.textContent = Number.isFinite(medHours)
      ? (medHours < 48 ? `${medHours.toFixed(1)} h` : `${(medHours / 24).toFixed(1)} d`)
      : 'Unavailable';
    staleEl.textContent = Number.isFinite(stale) ? stale.toLocaleString() : 'Unavailable';
    const src = data.source || 'unavailable';
    srcEl.textContent = src === 'keeptrack' ? 'KeepTrack V4' : (src === 'celestrak-fallback' ? 'CelesTrak Fallback' : src);
    if (noteEl && data.fetchedAt) {
      noteEl.textContent = `Server snapshot retrieved ${data.fetchedAt}. Mean SGP4/SDP4 orbital elements (TEME / GMST / UTC) — not live telemetry or covariance.`;
    }
  } catch {
    totalEl.textContent = 'Unavailable';
    ageEl.textContent = '—';
    staleEl.textContent = '—';
    srcEl.textContent = 'Offline / Pending';
  }
}

// Boot Catalogue & start render loop immediately so Earth and progressive chunks display smoothly
syncTzButtonUI();
updateClockModeBadge();
el('utcClock').textContent = formatClock(simDate);
initExploreAndUnderstand({
  module: 'visualiser',
  getLiveContext: () => {
    let selectedCtx = null;
    if (selectedObject) {
      const state = propagateObject(selectedObject, simDate);
      const geo = state ? eciToGeodetic(state.position, simDate) : null;
      const altKm = geo && Number.isFinite(geo.heightKm)
        ? geo.heightKm
        : (state ? vectorMagnitude(state.position) - EARTH_RADIUS_KM : null);
      const osc = state ? stateToElements(state) : null;
      const periodSec = osc && Number.isFinite(osc.a) ? orbitalPeriodSeconds(osc.a) : null;
      const peKm = osc && Number.isFinite(osc.a) && Number.isFinite(osc.e) ? osc.a * (1 - osc.e) - EARTH_RADIUS_KM : null;
      const apKm = osc && Number.isFinite(osc.a) && Number.isFinite(osc.e) ? osc.a * (1 + osc.e) - EARTH_RADIUS_KM : null;
      const age = selectedObject.epoch ? formatElementAge(selectedObject.epoch, simDate) : null;
      selectedCtx = {
        id: selectedObject.id,
        name: selectedObject.name,
        objectType: selectedObject.objectType,
        regime: selectedObject.regime,
        status: selectedObject.status,
        altKm: Number.isFinite(altKm) ? Math.round(altKm) : null,
        perigeeKm: Number.isFinite(peKm) ? peKm : null,
        apogeeKm: Number.isFinite(apKm) ? apKm : null,
        incDeg: osc && Number.isFinite(osc.i) ? (osc.i * 180) / Math.PI : selectedObject.meanElements?.inclinationDeg,
        ecc: osc && Number.isFinite(osc.e) ? osc.e : selectedObject.meanElements?.eccentricity,
        periodMin: Number.isFinite(periodSec) ? periodSec / 60 : null,
        elementAge: age?.text || null
      };
    }
    return {
      totalLoaded: allObjects.length,
      statusLabel: catalogData ? deriveDataStatusLabel(catalogData) : 'LOADING',
      selectedObject: selectedCtx
    };
  }
});
requestAnimationFrame(tick);
void hydrateCatalogueSnapshot();
loadCatalogueAndMount({ refresh: false });
