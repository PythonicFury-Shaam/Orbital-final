import {
  EARTH_RADIUS_KM,
  loadFullCatalogue,
  propagateObject,
  stateToElements,
  orbitalPeriodSeconds,
  vectorMagnitude,
  getLocalTimeZone,
  getTimeDisplayMode,
  setTimeDisplayMode,
  formatDisplayDateTime,
  formatElementAge
} from './orbital-core.js';
import { createOrbitalScene, getObjectColorHex } from './orbital-scene.js';
import { mountAiAnalyst } from './ai-analyst.js';

const CATEGORY_DEFS = [
  { key: 'Starlink', label: 'Starlink', color: '#38d9f5', test: (o) => o.constellation === 'Starlink' },
  { key: 'OneWeb', label: 'OneWeb', color: '#60a5fa', test: (o) => o.constellation === 'OneWeb' },
  { key: 'GPS', label: 'GPS', color: '#34d399', test: (o) => o.constellation === 'GPS' },
  { key: 'Galileo', label: 'Galileo', color: '#2dd4bf', test: (o) => o.constellation === 'Galileo' },
  { key: 'GLONASS', label: 'GLONASS', color: '#4ade80', test: (o) => o.constellation === 'GLONASS' },
  { key: 'BeiDou', label: 'BeiDou', color: '#10b981', test: (o) => o.constellation === 'BeiDou' },
  { key: 'Debris', label: 'Debris', color: '#fb7185', test: (o) => o.objectType === 'DEBRIS' },
  { key: 'RocketBody', label: 'Rocket Bodies', color: '#f59e0b', test: (o) => o.objectType === 'ROCKET BODY' },
  { key: 'Stations', label: 'Space Stations', color: '#fde68a', test: (o) => o.constellation === 'Space Stations' },
  { key: 'Defunct', label: 'Defunct', color: '#c084fc', test: (o) => o.status === 'Defunct' && o.objectType === 'PAYLOAD' },
  { key: 'Other', label: 'Other Payloads', color: '#93c5fd', test: (o) => !isSpecificCategory(o) }
];

function isSpecificCategory(o) {
  return o.constellation === 'Starlink' ||
    o.constellation === 'OneWeb' ||
    o.constellation === 'GPS' ||
    o.constellation === 'Galileo' ||
    o.constellation === 'GLONASS' ||
    o.constellation === 'BeiDou' ||
    o.constellation === 'Space Stations' ||
    o.objectType === 'DEBRIS' ||
    o.objectType === 'ROCKET BODY' ||
    (o.status === 'Defunct' && o.objectType === 'PAYLOAD');
}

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

function makeSpacecraftSvg(type, constellation) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 220 120');
  const el = (tag, attrs) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };

  if (type === 'ROCKET BODY') {
    svg.append(
      el('rect', { x: 58, y: 46, width: 92, height: 28, rx: 6, fill: '#cbd5e1', stroke: '#f59e0b', 'stroke-width': 2 }),
      el('rect', { x: 112, y: 46, width: 14, height: 28, fill: '#f59e0b', opacity: 0.85 }),
      el('polygon', { points: '150,48 172,56 172,64 150,72', fill: '#64748b' }),
      el('polygon', { points: '58,48 40,42 40,78 58,72', fill: '#475569' }),
      el('line', { x1: 68, y1: 54, x2: 108, y2: 54, stroke: '#f8fafc', 'stroke-width': 1.5, opacity: 0.6 })
    );
  } else if (type === 'DEBRIS') {
    svg.append(
      el('polygon', { points: '88,36 128,28 148,58 124,90 82,82 72,54', fill: '#475569', stroke: '#fb7185', 'stroke-width': 2 }),
      el('polygon', { points: '88,36 112,56 82,82 72,54', fill: '#64748b', opacity: 0.8 }),
      el('polygon', { points: '112,56 128,28 148,58', fill: '#94a3b8', opacity: 0.7 })
    );
  } else if (constellation === 'Space Stations') {
    svg.append(
      el('rect', { x: 40, y: 57, width: 140, height: 6, rx: 2, fill: '#cbd5e1' }),
      el('rect', { x: 96, y: 46, width: 28, height: 28, rx: 5, fill: '#e2e8f0', stroke: '#fde68a', 'stroke-width': 1.8 }),
      el('rect', { x: 48, y: 18, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 }),
      el('rect', { x: 48, y: 68, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 }),
      el('rect', { x: 154, y: 18, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 }),
      el('rect', { x: 154, y: 68, width: 18, height: 34, fill: '#1e3a5f', stroke: '#38d9f5', 'stroke-width': 1.4 })
    );
  } else {
    svg.append(
      el('g', { transform: 'rotate(-16 110 60)' }, []),
    );
    const g = svg.firstChild;
    g.append(
      el('rect', { x: 24, y: 42, width: 62, height: 36, rx: 2, fill: '#133b63', stroke: '#60a5fa', 'stroke-width': 1.6 }),
      el('line', { x1: 44, y1: 42, x2: 44, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      el('line', { x1: 65, y1: 42, x2: 65, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      el('line', { x1: 24, y1: 60, x2: 86, y2: 60, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      el('rect', { x: 134, y: 42, width: 62, height: 36, rx: 2, fill: '#133b63', stroke: '#60a5fa', 'stroke-width': 1.6 }),
      el('line', { x1: 154, y1: 42, x2: 154, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      el('line', { x1: 175, y1: 42, x2: 175, y2: 78, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      el('line', { x1: 134, y1: 60, x2: 196, y2: 60, stroke: '#38d9f5', 'stroke-width': 0.9, opacity: 0.7 }),
      el('rect', { x: 86, y: 57, width: 48, height: 6, fill: '#94a3b8' }),
      el('rect', { x: 94, y: 41, width: 32, height: 38, rx: 6, fill: '#cbd5e1', stroke: '#38d9f5', 'stroke-width': 1.8 }),
      el('circle', { cx: 110, cy: 52, r: 5, fill: '#0f172a', stroke: '#94a3b8', 'stroke-width': 1.4 }),
      el('path', { d: 'M102 79 L118 79 L114 91 L106 91 Z', fill: '#64748b' })
    );
  }
  return svg;
}

function drawAxesGizmo(svgEl, rotX, rotY) {
  if (!svgEl) return;
  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const proj = (x, y, z) => {
    const x1 = x * cosY + z * sinY;
    const z1 = -x * sinY + z * cosY;
    const y2 = y * cosX - z1 * sinX;
    return { x: x1 * 29, y: -y2 * 29, z: z1 * cosX + y * sinX };
  };
  const axes = [
    { label: 'X', v: proj(1, 0, 0), color: '#f87171' },
    { label: 'Y', v: proj(0, 1, 0), color: '#4ade80' },
    { label: 'Z', v: proj(0, 0, 1), color: '#60a5fa' }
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
    line.setAttribute('stroke-width', '2.5');
    line.setAttribute('stroke-linecap', 'round');

    const tip = document.createElementNS(ns, 'circle');
    tip.setAttribute('cx', a.v.x.toFixed(1));
    tip.setAttribute('cy', a.v.y.toFixed(1));
    tip.setAttribute('r', '2.8');
    tip.setAttribute('fill', a.color);

    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', (a.v.x * 1.32).toFixed(1));
    text.setAttribute('y', (a.v.y * 1.32 + 4).toFixed(1));
    text.setAttribute('fill', a.color);
    text.setAttribute('font-size', '11');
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

const el = (id) => document.getElementById(id);
const canvas = el('orbitalCanvas');
const sceneApi = createOrbitalScene(canvas);

// Mobile nav toggle
el('menuBtn')?.addEventListener('click', () => {
  const nav = el('crNav');
  const open = nav.classList.toggle('open');
  el('menuBtn').setAttribute('aria-expanded', String(open));
});

// Add LEO / MEO / GEO reference shells
sceneApi.addLayer('LEO', 2000, 0x38d9f5, true);
sceneApi.addLayer('MEO', 20200, 0x34d399, true);
sceneApi.addLayer('GEO', 35786, 0xf59e0b, true);

// Authoritative Simulation Clock State
// REAL-TIME tracks wall clock directly; ACCELERATED / HISTORICAL use explicit wall-clock anchor so drift never accumulates
let catalogData = null;
let allObjects = [];
let selectedObject = null;
let playing = true;
let speed = 1; // Default 1x REAL-TIME
let clockMode = 'REAL-TIME'; // 'REAL-TIME' | 'ACCELERATED' | 'PAUSED' | 'HISTORICAL'
let anchorSimMs = Date.now();
let anchorPerfMs = performance.now();
let simDate = new Date(anchorSimMs);
let lastPopUpdateMs = 0;
let lastClockDrawMs = 0;
let hoverEnabled = true;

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

// Filter state: ALL ON by default (strict separation of catalogue vs visibility)
const enabledCategories = new Set(CATEGORY_DEFS.map((d) => d.key));
const urlParams = new URLSearchParams(window.location.search);
const initialConstParam = (urlParams.get('constellation') || '').trim();
const initialSelectId = (urlParams.get('select') || '').trim();

if (initialConstParam) {
  const match = CATEGORY_DEFS.find((d) => d.key.toLowerCase() === initialConstParam.toLowerCase() || d.label.toLowerCase() === initialConstParam.toLowerCase());
  if (match) {
    enabledCategories.clear();
    enabledCategories.add(match.key);
  }
}

const isObjVisible = (obj) => enabledCategories.has(getCategoryKey(obj));

function renderCategoryToggles() {
  const host = el('categoryToggles');
  host.replaceChildren();

  const counts = {};
  for (const d of CATEGORY_DEFS) counts[d.key] = 0;
  for (const o of allObjects) counts[getCategoryKey(o)] += 1;

  // Master toggle
  const masterLabel = document.createElement('label');
  masterLabel.className = 'vis-toggle';
  const masterSpan = document.createElement('span');
  masterSpan.className = 'vis-toggle-label';
  const masterName = document.createElement('span');
  masterName.className = 'vis-toggle-name';
  masterName.textContent = 'All Satellites';
  masterName.style.fontWeight = '600';
  masterSpan.append(masterName);
  const masterCount = document.createElement('span');
  masterCount.className = 'vis-toggle-count';
  masterCount.textContent = allObjects.length.toLocaleString();
  const masterInput = document.createElement('input');
  masterInput.type = 'checkbox';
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
      masterInput.checked = enabledCategories.size === CATEGORY_DEFS.length;
      applyFilters();
    });

    const track = document.createElement('span');
    track.className = 'vis-toggle-track';
    label.append(left, countSpan, input, track);
    host.append(label);
  }
}

function syncCategoryUI() {
  el('categoryToggles').querySelectorAll('input[data-cat-key]').forEach((input) => {
    input.checked = enabledCategories.has(input.dataset.catKey);
  });
}

function updateTransparencyPanel() {
  if (!el('tpRaw')) return;
  const stats = sceneApi.getPopulationStats();
  const acc = catalogData?.accounting || {};
  const loaded = allObjects.length;
  const validEl = acc.usableElements ?? loaded;
  const excludedTotal = acc.missingOrInvalidElements ?? ((acc.missingIdCount ?? 0) + (acc.missingElementsCount ?? 0) + (acc.invalidElementsCount ?? 0));
  const summary = catalogData?.summary || {};

  el('tpRaw').textContent = (acc.rawReturned ?? loaded).toLocaleString();
  el('tpParsed').textContent = loaded.toLocaleString();
  el('tpValid').textContent = validEl.toLocaleString();
  el('tpPropOk').textContent = stats.propagated.toLocaleString();
  el('tpPropFail').textContent = stats.failed.toLocaleString();
  el('tpRendered').textContent = stats.visible.toLocaleString();
  el('tpFiltered').textContent = stats.hiddenByFilter.toLocaleString();
  el('tpExcluded').textContent = excludedTotal.toLocaleString();
  el('tpSource').textContent = catalogData?.source === 'keeptrack'
    ? 'KeepTrack V4'
    : catalogData?.source === 'demo'
      ? 'Synthetic demo'
      : 'CelesTrak fallback';
  el('tpCache').textContent = catalogData?.source === 'demo'
    ? 'OFFLINE'
    : (catalogData?.cacheHit ? 'CACHED' : 'FRESH');
  el('tpFetched').textContent = catalogData?.fetchedAt
    ? formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode, includeZone: true, includeSeconds: false })
    : '—';
  if (Number.isFinite(summary.medianTleAgeHours)) {
    const medText = summary.medianTleAgeHours < 48
      ? `${summary.medianTleAgeHours.toFixed(1)}h`
      : `${(summary.medianTleAgeHours / 24).toFixed(1)}d`;
    el('tpFreshness').textContent = `${medText} (${(summary.staleTleCount ?? 0).toLocaleString()} stale)`;
  } else {
    el('tpFreshness').textContent = '—';
  }
}

function applyFilters() {
  const { visible } = sceneApi.applyVisibilityFilter(isObjVisible);
  const stats = sceneApi.getPopulationStats();
  el('visibleCountLabel').textContent = `Visible: ${visible.toLocaleString()}`;
  el('loadedCountLabel').textContent = `Loaded: ${stats.totalLoaded.toLocaleString()}`;
  updateTransparencyPanel();
  if (el('togglePaths').checked) {
    const visSubset = allObjects.filter(isObjVisible);
    sceneApi.setSampleOrbits(visSubset, simDate, { maxPaths: 110, opacity: 0.2, visible: true });
  }
  renderSearchResults();
}

function renderSearchResults() {
  const query = el('searchInput').value.trim().toLowerCase();
  const list = el('searchResults');
  list.replaceChildren();
  const pool = query
    ? allObjects.filter((o) => o.name.toLowerCase().includes(query) || String(o.id).toLowerCase().includes(query) || (o.constellation || '').toLowerCase().includes(query))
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

function selectObject(obj, focusCamera = false) {
  if (!obj) return;
  selectedObject = obj;
  sceneApi.setFocusedObject(obj, simDate, { showPlane: el('togglePlane').checked });
  if (focusCamera) sceneApi.focusCameraOnObject(obj, simDate);

  el('objRegimeTag').textContent = obj.regime || '—';
  el('objName').textContent = obj.name || 'Unnamed';
  el('objId').textContent = obj.id || '—';
  el('objType').textContent = obj.objectType || '—';
  el('objConst').textContent = obj.constellation || '—';
  el('objStatus').textContent = obj.status || '—';
  el('objCountry').textContent = obj.country || '—';
  el('objSource').textContent = obj.source || '—';

  const svgWrap = el('objSvgWrap');
  svgWrap.replaceChildren(makeSpacecraftSvg(obj.objectType, obj.constellation));

  if (obj.epoch && Number.isFinite(obj.epoch.getTime())) {
    el('objEpoch').textContent = formatDisplayDateTime(obj.epoch, { mode: timeMode, includeZone: true, includeSeconds: false });
    const age = formatElementAge(obj.epoch, simDate);
    el('objAge').textContent = age.text;
    el('objAge').style.color = age.stale ? '#fb923c' : '#eef6fc';
  } else {
    el('objEpoch').textContent = '—';
    el('objAge').textContent = '—';
  }

  el('compareObjLink').href = `/traffic-analysis?objectA=${encodeURIComponent(obj.id)}`;
  updateSelectedLiveTelemetry();
  renderSearchResults();
}

function updateSelectedLiveTelemetry() {
  if (!selectedObject) return;
  const state = propagateObject(selectedObject, simDate);
  if (!state) return;
  const rKm = vectorMagnitude(state.position);
  const altKm = rKm - EARTH_RADIUS_KM;
  const osc = stateToElements(state);
  const periodSec = orbitalPeriodSeconds(osc.a);
  const peKm = Number.isFinite(osc.a) && Number.isFinite(osc.e) ? osc.a * (1 - osc.e) - EARTH_RADIUS_KM : NaN;
  const apKm = Number.isFinite(osc.a) && Number.isFinite(osc.e) ? osc.a * (1 + osc.e) - EARTH_RADIUS_KM : NaN;
  const meanMotion = selectedObject.meanElements?.meanMotionRevPerDay ?? (Number.isFinite(periodSec) ? 86400 / periodSec : NaN);

  el('objAlt').textContent = Number.isFinite(altKm) ? `${altKm.toFixed(1)} km` : '—';
  el('objApsides').textContent = Number.isFinite(peKm) && Number.isFinite(apKm) ? `${peKm.toFixed(0)} / ${apKm.toFixed(0)} km` : '—';
  el('objSma').textContent = Number.isFinite(osc.a) ? `${osc.a.toFixed(1)} km` : '—';
  el('objInc').textContent = Number.isFinite(osc.i) ? `${(osc.i * 180 / Math.PI).toFixed(2)}°` : '—';
  el('objPeriod').textContent = Number.isFinite(periodSec) ? `${(periodSec / 60).toFixed(1)} min` : '—';
  el('objMeanMotion').textContent = Number.isFinite(meanMotion) ? `${meanMotion.toFixed(4)} rev/d` : '—';
  el('objEcc').textContent = Number.isFinite(osc.e) ? osc.e.toFixed(5) : '—';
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
  el('hoverMeta').textContent = `NORAD ${obj.id} · ${obj.constellation !== 'Other' ? obj.constellation : obj.objectType}`;
  hoverCard.hidden = false;
  const hostW = el('canvasHost').clientWidth;
  const hostH = el('canvasHost').clientHeight;
  const clampedX = Math.min(Math.max(hit.x, 12), hostW - 250);
  const clampedY = Math.min(Math.max(hit.y, 44), hostH - 44);
  hoverCard.style.left = `${clampedX}px`;
  hoverCard.style.top = `${clampedY}px`;
});

sceneApi.onSelect((obj) => selectObject(obj, false));
sceneApi.onOrientationChange(({ rotationX, rotationY }) => drawAxesGizmo(el('axesGizmo'), rotationX, rotationY));

// View Options Toggles
el('togglePaths').addEventListener('change', (e) => {
  const show = e.target.checked;
  if (show) {
    sceneApi.setSampleOrbits(allObjects.filter(isObjVisible), simDate, { maxPaths: 110, opacity: 0.2, visible: true });
  } else {
    sceneApi.setSampleOrbitsVisible(false);
  }
});
el('toggleShells').addEventListener('change', (e) => {
  const show = e.target.checked;
  sceneApi.layers.forEach((mesh) => { mesh.visible = show; });
});
el('togglePlane').addEventListener('change', (e) => {
  if (selectedObject) sceneApi.setFocusedObject(selectedObject, simDate, { showPlane: e.target.checked });
});
el('toggleHover').addEventListener('change', (e) => {
  hoverEnabled = e.target.checked;
  if (!hoverEnabled) hoverCard.hidden = true;
});
el('resetCameraBtn').addEventListener('click', () => sceneApi.resetCamera());
el('focusObjBtn').addEventListener('click', () => {
  if (selectedObject) sceneApi.focusCameraOnObject(selectedObject, simDate);
});
el('searchInput').addEventListener('input', renderSearchResults);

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
playBtn.addEventListener('click', () => {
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
});

el('stepBackBtn').addEventListener('click', () => {
  const base = getAuthoritativeSimDate().getTime();
  anchorSimMs = base - 5 * 60 * 1000;
  anchorPerfMs = performance.now();
  clockMode = playing ? 'HISTORICAL' : 'PAUSED';
  forcePropagateNow(new Date(anchorSimMs));
});

el('stepFwdBtn').addEventListener('click', () => {
  const base = getAuthoritativeSimDate().getTime();
  anchorSimMs = base + 5 * 60 * 1000;
  anchorPerfMs = performance.now();
  clockMode = playing ? 'HISTORICAL' : 'PAUSED';
  forcePropagateNow(new Date(anchorSimMs));
});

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
  if (selectedObject?.epoch) {
    el('objEpoch').textContent = formatDisplayDateTime(selectedObject.epoch, { mode: timeMode, includeZone: true, includeSeconds: false });
  }
  updateTransparencyPanel();
});

el('nowBtn').addEventListener('click', resyncToRealTime);

// Accounting Dialog
const accDialog = el('accountingDialog');
el('accountingBtn').addEventListener('click', () => {
  const stats = sceneApi.getPopulationStats();
  const acc = catalogData?.accounting || {};
  const cacheLabel = catalogData?.cacheHit ? 'CACHED' : 'FRESH';
  el('accSourceLine').textContent = `Source: ${catalogData?.format || '—'} (${cacheLabel}) · Retrieved: ${formatDisplayDateTime(catalogData?.fetchedAt, { mode: timeMode })} · Catalogue Updated: ${formatDisplayDateTime(catalogData?.sourceUpdatedAt, { mode: timeMode })}`;
  const items = [
    ['Raw Returned', acc.rawReturned ?? allObjects.length],
    ['Deduplicated Loaded', allObjects.length],
    ['Duplicates Removed', acc.duplicatesRemoved ?? 0],
    ['Missing ID (excluded)', acc.missingIdCount ?? 0],
    ['Missing/Invalid Elem', (acc.missingElementsCount ?? 0) + (acc.invalidElementsCount ?? 0)],
    ['TLE / OMM Records', `${acc.tleRecords ?? 0} / ${acc.ommRecords ?? 0}`],
    ['Propagated OK', stats.propagated],
    ['Propagation Failed', stats.failed],
    ['Visible / Hidden', `${stats.visible} / ${stats.hiddenByFilter}`],
    ['Median / Stale >14d', `${Number.isFinite(catalogData?.summary?.medianTleAgeHours) ? `${catalogData.summary.medianTleAgeHours.toFixed(1)}h` : '—'} / ${(catalogData?.summary?.staleTleCount ?? 0).toLocaleString()}`],
    ['Initial / Tick Prop.', `${stats.initialPropagationMs ?? 0} ms / ${stats.lastTickMs ?? 0} ms`]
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
  const ex = acc.excludedSamples || [];
  el('accExcludedList').textContent = ex.length
    ? ex.map((item) => `[${item.id}] ${item.name} — ${item.reason}`).join('\n')
    : 'No malformed or excluded records reported.';
  accDialog.showModal();
});
el('closeAccountingBtn').addEventListener('click', () => accDialog.close());

// Animation Loop (authoritative wall-clock synced)
function tick(nowMs) {
  simDate = getAuthoritativeSimDate(nowMs);
  if (nowMs - lastPopUpdateMs > 180) {
    lastPopUpdateMs = nowMs;
    const changed = sceneApi.updatePopulation(simDate, 5500);
    if (changed) {
      const stats = sceneApi.getPopulationStats();
      el('visibleCountLabel').textContent = `Visible: ${stats.visible.toLocaleString()}`;
      updateTransparencyPanel();
    }
    sceneApi.updateFocusedObject(simDate);
  }
  if (nowMs - lastClockDrawMs > 350) {
    lastClockDrawMs = nowMs;
    el('utcClock').textContent = formatClock(simDate);
    updateSelectedLiveTelemetry();
  }
  sceneApi.render(simDate);
  requestAnimationFrame(tick);
}

// Mount AI Analyst
mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Orbital Analyst',
  mode: 'visualiser',
  presets: [
    'Summarise the selected object and orbital regime',
    'Explain why LEO hosts the densest constellation traffic',
    'What are the limitations of SGP4 TLE propagation?'
  ],
  getContext: () => ({
    source: catalogData?.format || 'unknown',
    dataState: catalogData?.source === 'demo' ? 'synthetic' : (catalogData?.cacheHit ? 'cached' : 'live'),
    fetchedAt: catalogData?.fetchedAt?.toISOString?.() || null,
    simulationTimeUtc: simDate.toISOString(),
    simulationSpeed: speed,
    clockMode,
    totalLoaded: allObjects.length,
    visibleCount: sceneApi.getPopulationStats().visible,
    enabledCategories: Array.from(enabledCategories),
    selectedObject: selectedObject ? {
      id: selectedObject.id,
      name: selectedObject.name,
      type: selectedObject.objectType,
      constellation: selectedObject.constellation,
      status: selectedObject.status,
      regime: selectedObject.regime,
      country: selectedObject.country,
      epoch: selectedObject.epoch?.toISOString?.() || null,
      elementAge: selectedObject.epoch ? formatElementAge(selectedObject.epoch, simDate).text : null
    } : null
  })
});

function updateStatusBadge(data) {
  const pill = el('statusPill');
  pill.classList.remove('loading', 'warn', 'fallback', 'demo');
  if (data.source === 'keeptrack') {
    if (data.cacheHit) {
      el('statusText').textContent = `Cached (${data.objects.length.toLocaleString()})`;
      pill.title = `Cached KeepTrack catalogue retrieved ${formatDisplayDateTime(data.fetchedAt, { mode: timeMode })}`;
    } else {
      el('statusText').textContent = `Live (${data.objects.length.toLocaleString()})`;
      pill.title = `Live KeepTrack catalogue retrieved ${formatDisplayDateTime(data.fetchedAt, { mode: timeMode })}`;
    }
  } else if (data.source === 'demo') {
    pill.classList.add('demo');
    el('statusText').textContent = `Synthetic (${data.objects.length})`;
  } else {
    pill.classList.add('fallback');
    el('statusText').textContent = `Fallback (${data.objects.length})`;
  }
}

async function loadCatalogueAndMount({ refresh = false } = {}) {
  const refreshBtn = el('refreshBtn');
  const loadingChip = el('loadingChip');
  const loadingChipText = el('loadingChipText');
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Refreshing…';
  }
  if (loadingChip) {
    loadingChip.hidden = false;
    loadingChipText.textContent = refresh ? 'Refreshing orbital catalogue…' : 'Loading orbital catalogue…';
  }
  try {
    catalogData = await loadFullCatalogue({ refresh });
    allObjects = catalogData.objects || [];
    updateStatusBadge(catalogData);

    const warnings = [];
    if (catalogData.warning) warnings.push(catalogData.warning);
    if (catalogData.refreshCooldownSeconds) {
      warnings.push(`Refresh cooldown active (${catalogData.refreshCooldownSeconds}s remaining); showing cached dataset.`);
    }
    if (warnings.length) {
      el('feedBanner').hidden = false;
      el('feedBanner').textContent = warnings.join(' ');
    } else {
      el('feedBanner').hidden = true;
    }

    el('footerSourceInfo').textContent = `Source: ${catalogData.format} · Retrieved ${formatDisplayDateTime(catalogData.fetchedAt, { mode: timeMode })} · Estimated SGP4/SDP4 positions (not live telemetry)`;

    if (loadingChipText) {
      loadingChipText.textContent = `Propagating ${allObjects.length.toLocaleString()} orbital objects…`;
    }
    // Yield one frame so the loading state renders before initial SGP4 compile
    await new Promise((resolve) => requestAnimationFrame(resolve));

    renderCategoryToggles();
    sceneApi.setPopulation(allObjects, simDate, { colorFn: getObjectColorHex, visibilityFn: isObjVisible });
    applyFilters();

    const keepSelected = selectedObject && allObjects.find((o) => String(o.id) === String(selectedObject.id));
    const defaultPick =
      keepSelected ||
      (initialSelectId && allObjects.find((o) => String(o.id) === initialSelectId)) ||
      allObjects.find((o) => isObjVisible(o) && o.constellation === 'Starlink') ||
      allObjects.find((o) => /ISS|ZARYA/i.test(o.name)) ||
      allObjects.find(isObjVisible) ||
      allObjects[0];
    if (defaultPick) selectObject(defaultPick, false);
    if (loadingChip) loadingChip.hidden = true;
  } catch (err) {
    el('statusPill').classList.add('warn');
    el('statusText').textContent = 'Error';
    el('feedBanner').hidden = false;
    el('feedBanner').textContent = `Catalogue load failed: ${err?.message || 'Unknown error'}`;
    if (loadingChipText) loadingChipText.textContent = 'Catalogue load failed';
  } finally {
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Refresh';
    }
  }
}

el('refreshBtn')?.addEventListener('click', () => loadCatalogueAndMount({ refresh: true }));

// Boot Catalogue
syncTzButtonUI();
updateClockModeBadge();
(async () => {
  await loadCatalogueAndMount({ refresh: false });
  el('utcClock').textContent = formatClock(simDate);
  requestAnimationFrame(tick);
})();
