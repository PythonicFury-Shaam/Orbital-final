import * as THREE from 'three';
import {
  EARTH_RADIUS_KM,
  DEG,
  propagateKepler,
  orbitalPeriodSeconds,
  stateToElements,
  applyDeltaV
} from './orbital-core.js';
import { createOrbitalScene } from './orbital-scene.js';
import { mountAiAnalyst } from './ai-analyst.js';
import { initOrbitalTransitions } from './orbital-transitions.js';
import { openReportPreview } from './report-export.js';
import { initExploreAndUnderstand, reportLearnInteraction } from './learn-ui.js';

const MU_KM3_S2 = 398600.4418;

function stateFromRV(position, velocity) {
  try {
    return stateToElements({ position, velocity });
  } catch {
    return null;
  }
}

const el = (id) => document.getElementById(id);

el('menuBtn')?.addEventListener('click', () => {
  const nav = el('crNav');
  const open = nav.classList.toggle('open');
  el('menuBtn').setAttribute('aria-expanded', String(open));
});

let activeTab = 'change';
let analystHandle = null;
let lastAiAnalysis = null;
let lastComparisonRows = [];
let lastSustainabilitySnap = null;

// Tab Switching
document.querySelectorAll('.lab-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const key = tab.dataset.tab;
    activeTab = key;
    document.querySelectorAll('.lab-tab').forEach((t) => {
      t.classList.toggle('active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });
    document.querySelectorAll('.lab-tab-panel').forEach((panel) => {
      panel.hidden = panel.id !== `panel-${key}`;
    });
    if (key === 'compare') {
      drawComparisonChart();
      analystHandle?.setMode('sustainability');
    } else if (key === 'fragment') {
      analystHandle?.setMode('lab');
    } else {
      analystHandle?.setMode('trajectory');
    }
  });
});

// Technical "?" tooltip popovers
document.querySelectorAll('.lab-help-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tip = el(btn.dataset.tip);
    if (tip) tip.hidden = !tip.hidden;
  });
});

// 3D Scene
const labScene = createOrbitalScene(el('labCanvas'));
labScene.camera.position.set(0, 2.0, 7.6);
labScene.resetCamera();
initOrbitalTransitions({
  page: 'trajectory',
  onArrive: (mode) => {
    if (mode === 'trajectory') {
      labScene.playEntryFlight('trajectory');
    }
  }
});

const overlayGroup = new THREE.Group();
labScene.root.add(overlayGroup);

const fragGroup = new THREE.Group();
labScene.root.add(fragGroup);

let baseEpoch = new Date();
let baseElements = {
  a: EARTH_RADIUS_KM + 550,
  e: 0.005,
  i: 53.2 * DEG,
  raan: 35 * DEG,
  argp: 20 * DEG,
  meanAnomaly: 0
};
let modElements = { ...baseElements };
let lastAppliedDv = 0;
let lastAppliedDir = 'Baseline orbit';
let showPlane = true;
let playing = true;
let simMinutes = 0;
let baseMarker = null;
let modMarker = null;
let fragments = [];

function clearGroup(group) {
  while (group.children.length) {
    const child = group.children[0];
    group.remove(child);
    child.traverse?.((n) => {
      n.geometry?.dispose();
      if (Array.isArray(n.material)) n.material.forEach((m) => m.dispose());
      else n.material?.dispose();
    });
  }
}

function sampleOrbitPoints(elements, steps = 140) {
  const period = orbitalPeriodSeconds(elements.a);
  if (!Number.isFinite(period) || period <= 0) return [];
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const dt = new Date(baseEpoch.getTime() + (period * i) / steps * 1000);
    const st = propagateKepler(elements, dt, baseEpoch);
    if (st?.position) pts.push(st.position);
  }
  return pts;
}

function rebuildOrbits() {
  clearGroup(overlayGroup);
  if (baseMarker) { labScene.root.remove(baseMarker); baseMarker = null; }
  if (modMarker) { labScene.root.remove(modMarker); modMarker = null; }

  const basePts = sampleOrbitPoints(baseElements);
  const modPts = sampleOrbitPoints(modElements);

  if (basePts.length >= 2) {
    labScene.addDashedOrbitLine(basePts, 0xdbeafe, 0.8, overlayGroup, 0.14, 0.11);
  }
  if (modPts.length >= 2) {
    labScene.addOrbitLine(modPts, 0x38d9f5, 0.96, overlayGroup, true);
    if (showPlane) {
      labScene.addOrbitalPlane(modPts, 0x38d9f5, 0.08, overlayGroup);
    }
  }

  baseMarker = labScene.addMarker({ objectType: 'PAYLOAD', name: 'Original' }, 0xcbd5e1, 0.72);
  modMarker = labScene.addMarker({ objectType: 'PAYLOAD', name: 'Modified' }, 0x38d9f5, 0.96);

  updateMetricsUI();
  updateMarkers(simMinutes);
}

function updateMarkers(minutes) {
  const date = new Date(baseEpoch.getTime() + minutes * 60 * 1000);
  const stBase = propagateKepler(baseElements, date, baseEpoch);
  const stMod = propagateKepler(modElements, date, baseEpoch);
  if (stBase?.position && baseMarker) baseMarker.position.copy(labScene.toSceneVector(stBase.position));
  if (stMod?.position && modMarker) modMarker.position.copy(labScene.toSceneVector(stMod.position));

  fragments.forEach((f) => {
    const st = propagateKepler(f.elements, date, baseEpoch);
    if (st?.position) f.mesh.position.copy(labScene.toSceneVector(st.position));
  });
}

function parseStrictInputNumber(raw) {
  if (raw === null || raw === undefined) return NaN;
  if (typeof raw === 'string' && raw.trim() === '') return NaN;
  const num = Number(raw);
  return Number.isFinite(num) ? num : NaN;
}

function validateEllipticElements(elements) {
  if (!elements || typeof elements !== 'object') {
    return { valid: false, error: 'Orbital elements are missing or malformed. Previous valid baseline preserved.' };
  }
  const { a, e, i, raan, argp, meanAnomaly } = elements;
  if (![a, e, i, raan, argp, meanAnomaly].every(Number.isFinite)) {
    return { valid: false, error: 'All orbital element inputs must be finite numbers. Previous valid baseline preserved.' };
  }
  if (a <= EARTH_RADIUS_KM) {
    return {
      valid: false,
      error: `Semi-major axis (${a.toFixed(1)} km) must exceed Earth radius (${EARTH_RADIUS_KM.toFixed(1)} km). Previous valid baseline preserved.`
    };
  }
  if (e < 0 || e >= 1) {
    return {
      valid: false,
      error: `Eccentricity (${e.toFixed(4)}) must satisfy 0 ≤ e < 1 for a bound elliptic orbit. Previous valid baseline preserved.`
    };
  }
  const incDeg = i / DEG;
  if (!Number.isFinite(incDeg) || incDeg < 0 || incDeg > 180) {
    return {
      valid: false,
      error: `Inclination (${Number.isFinite(incDeg) ? incDeg.toFixed(1) : 'non-finite'}°) must be between 0° and 180°. Previous valid baseline preserved.`
    };
  }
  const peRadius = a * (1 - e);
  const peAlt = peRadius - EARTH_RADIUS_KM;
  const apAlt = a * (1 + e) - EARTH_RADIUS_KM;
  if (!Number.isFinite(peRadius) || peRadius <= EARTH_RADIUS_KM) {
    return {
      valid: false,
      error: `Perigee altitude (${Number.isFinite(peAlt) ? peAlt.toFixed(1) : 'non-finite'} km) intersects Earth (requires perigee > 0 km). Previous valid baseline preserved.`
    };
  }
  const periodSec = orbitalPeriodSeconds(a);
  const periodMin = periodSec / 60;
  const energy = -MU_KM3_S2 / (2 * a);
  if (![peAlt, apAlt, periodSec, periodMin, energy].every(Number.isFinite) || periodMin <= 0) {
    return { valid: false, error: 'Derived orbital parameters are non-finite or invalid. Previous valid baseline preserved.' };
  }
  return { valid: true, peAlt, apAlt, periodMin, energy };
}

function setElementsNote(text, isError = false) {
  const note = el('elementsNote');
  if (!note) return;
  if (!text) {
    note.textContent = '';
    note.hidden = true;
    return;
  }
  note.textContent = text;
  note.hidden = false;
  note.style.color = isError ? '#fb923c' : '';
}

function fmtFinite(value, decimals = 1, unit = '') {
  return Number.isFinite(value) ? `${value.toFixed(decimals)}${unit}` : '—';
}

function computeOrbitStats(elements) {
  const check = validateEllipticElements(elements);
  if (!check.valid) {
    return {
      valid: false,
      aKm: NaN,
      peKm: NaN,
      apKm: NaN,
      e: NaN,
      incDeg: NaN,
      periodMin: NaN,
      energyKm2S2: NaN
    };
  }
  return {
    valid: true,
    aKm: elements.a,
    peKm: check.peAlt,
    apKm: check.apAlt,
    e: elements.e,
    incDeg: elements.i / DEG,
    periodMin: check.periodMin,
    energyKm2S2: check.energy
  };
}

function fmtSigned(delta, decimals = 1, unit = '') {
  if (!Number.isFinite(delta)) return '—';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(decimals)}${unit}`;
}

function updateMetricsUI() {
  const baseStats = computeOrbitStats(baseElements);
  const modStats = computeOrbitStats(modElements);
  const meanAlt = Number.isFinite(modStats.aKm) ? modStats.aKm - EARTH_RADIUS_KM : NaN;

  el('metricAlt').textContent = Number.isFinite(modStats.apKm) ? `~ ${Math.round(modStats.apKm).toLocaleString()} km` : '—';
  el('metricApsides').textContent = Number.isFinite(modStats.peKm) && Number.isFinite(modStats.apKm) && Number.isFinite(meanAlt)
    ? `Pe ${Math.round(modStats.peKm)} · Ap ${Math.round(modStats.apKm)} km · Mean ${Math.round(meanAlt)} km (a − Earth radius)`
    : 'Unavailable';
  el('metricPeriod').textContent = Number.isFinite(modStats.periodMin) ? `~ ${modStats.periodMin.toFixed(1)} min` : '—';
  el('metricDeltaInc').textContent = Number.isFinite(modStats.incDeg) && Number.isFinite(modStats.e)
    ? `i = ${modStats.incDeg.toFixed(2)}° · e = ${modStats.e.toFixed(4)}`
    : '—';
  el('metricDv').textContent = Number.isFinite(lastAppliedDv) ? `${lastAppliedDv.toFixed(0)} m/s` : '—';
  el('metricDirLabel').textContent = lastAppliedDir;

  lastComparisonRows = [
    ['Semi-major axis (a)', fmtFinite(baseStats.aKm, 1, ' km'), fmtFinite(modStats.aKm, 1, ' km'), fmtSigned(modStats.aKm - baseStats.aKm, 1, ' km')],
    ['Perigee altitude (Pe)', fmtFinite(baseStats.peKm, 1, ' km'), fmtFinite(modStats.peKm, 1, ' km'), fmtSigned(modStats.peKm - baseStats.peKm, 1, ' km')],
    ['Apoapsis altitude (Ap)', fmtFinite(baseStats.apKm, 1, ' km'), fmtFinite(modStats.apKm, 1, ' km'), fmtSigned(modStats.apKm - baseStats.apKm, 1, ' km')],
    ['Eccentricity (e)', fmtFinite(baseStats.e, 5, ''), fmtFinite(modStats.e, 5, ''), fmtSigned(modStats.e - baseStats.e, 5, '')],
    ['Inclination (i)', fmtFinite(baseStats.incDeg, 2, '°'), fmtFinite(modStats.incDeg, 2, '°'), fmtSigned(modStats.incDeg - baseStats.incDeg, 2, '°')],
    ['Orbital period (T)', fmtFinite(baseStats.periodMin, 2, ' min'), fmtFinite(modStats.periodMin, 2, ' min'), fmtSigned(modStats.periodMin - baseStats.periodMin, 2, ' min')],
    ['Specific energy (ε)', fmtFinite(baseStats.energyKm2S2, 3, ' km²/s²'), fmtFinite(modStats.energyKm2S2, 3, ' km²/s²'), fmtSigned(modStats.energyKm2S2 - baseStats.energyKm2S2, 3, ' km²/s²')]
  ];

  const deltaBody = el('labDeltaTableBody');
  if (deltaBody) {
    deltaBody.replaceChildren();
    lastComparisonRows.forEach((row) => {
      const tr = document.createElement('tr');
      row.forEach((cell) => {
        const td = document.createElement('td');
        td.textContent = cell;
        tr.append(td);
      });
      deltaBody.append(tr);
    });
  }
}

// Run Maneuver (Orbital Change tab)
el('dvRange').addEventListener('input', (e) => {
  el('dvOut').textContent = `${e.target.value} m/s`;
  reportLearnInteraction('dv-changed', { dvMs: Number(e.target.value) });
});
el('dvDir')?.addEventListener('change', (e) => {
  reportLearnInteraction('dir-changed', { direction: e.target.value });
});

function runManeuver() {
  const dv = parseStrictInputNumber(el('dvRange').value);
  const dir = el('dvDir').value;
  if (!Number.isFinite(dv) || dv < 0) {
    el('maneuverNote').textContent = 'Δv magnitude must be a finite non-negative number.';
    return false;
  }
  const baseCheck = validateEllipticElements(baseElements);
  if (!baseCheck.valid) {
    el('maneuverNote').textContent = baseCheck.error;
    return false;
  }
  try {
    const res = applyDeltaV(baseElements, dv, dir, baseEpoch);
    if (res.hyperbolic) {
      el('maneuverNote').textContent = 'Maneuver produces a hyperbolic escape trajectory; lower Δv to remain bound.';
      return false;
    }
    const modCheck = validateEllipticElements(res.newElements);
    if (!modCheck.valid) {
      el('maneuverNote').textContent = modCheck.error;
      return false;
    }
    modElements = res.newElements;
    lastAppliedDv = Number.isFinite(res.deltaVAppliedMps) ? res.deltaVAppliedMps : dv;
    lastAppliedDir = dir.charAt(0).toUpperCase() + dir.slice(1);
    const pe = modCheck.peAlt;
    const ap = modCheck.apAlt;
    el('maneuverNote').textContent = pe < 120
      ? `Note: idealised perigee drops to ${Math.round(pe)} km. This two-body model omits atmospheric drag and does not simulate re-entry or predict de-orbit lifetime.`
      : `Applied ${lastAppliedDv} m/s ${lastAppliedDir} in RSW frame. New Pe ${Math.round(pe)} km / Ap ${Math.round(ap)} km.`;
    rebuildOrbits();
    const bStats = computeOrbitStats(baseElements);
    reportLearnInteraction('maneuver-run', {
      dvMs: lastAppliedDv,
      direction: dir,
      directionLabel: lastAppliedDir,
      peKm: modCheck.peAlt,
      apKm: modCheck.apAlt,
      deltaPeKm: Number.isFinite(bStats.peKm) ? modCheck.peAlt - bStats.peKm : NaN,
      deltaApKm: Number.isFinite(bStats.apKm) ? modCheck.apAlt - bStats.apKm : NaN,
      deltaIncDeg: Number.isFinite(bStats.incDeg) ? (modElements.i / DEG) - bStats.incDeg : NaN,
      deltaPeriodMin: Number.isFinite(bStats.periodMin) ? modCheck.periodMin - bStats.periodMin : NaN
    });
    return true;
  } catch (err) {
    el('maneuverNote').textContent = err?.message || 'Maneuver failed.';
    return false;
  }
}
el('runManeuverBtn').addEventListener('click', runManeuver);
document.querySelectorAll('.lab-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dv = btn.dataset.dv || '100';
    const dir = btn.dataset.dir || 'prograde';
    el('dvRange').value = dv;
    el('dvOut').textContent = `${dv} m/s`;
    el('dvDir').value = dir;
    runManeuver();
  });
});

// Classical Element Sliders (Impulse tab)
const syncElOuts = () => {
  const alt = parseStrictInputNumber(el('elAlt').value);
  const inc = parseStrictInputNumber(el('elInc').value);
  const raan = parseStrictInputNumber(el('elRaan').value);
  const ecc = parseStrictInputNumber(el('elEcc').value);
  el('elAltOut').textContent = Number.isFinite(alt) ? `${alt} km` : '—';
  el('elIncOut').textContent = Number.isFinite(inc) ? `${inc.toFixed(1)}°` : '—';
  el('elRaanOut').textContent = Number.isFinite(raan) ? `${raan}°` : '—';
  el('elEccOut').textContent = Number.isFinite(ecc) ? ecc.toFixed(3) : '—';
};
['elAlt', 'elInc', 'elRaan', 'elEcc'].forEach((id) => el(id).addEventListener('input', () => {
  syncElOuts();
  reportLearnInteraction('element-changed', { field: id });
}));

el('applyElementsBtn').addEventListener('click', () => {
  const alt = parseStrictInputNumber(el('elAlt').value);
  const ecc = parseStrictInputNumber(el('elEcc').value);
  const incDeg = parseStrictInputNumber(el('elInc').value);
  const raanDeg = parseStrictInputNumber(el('elRaan').value);
  if (![alt, ecc, incDeg, raanDeg].every(Number.isFinite)) {
    const msg = 'All orbital element inputs must be finite numbers. Previous valid baseline preserved.';
    el('maneuverNote').textContent = msg;
    setElementsNote(msg, true);
    return;
  }
  const candidate = {
    a: EARTH_RADIUS_KM + alt,
    e: ecc,
    i: incDeg * DEG,
    raan: raanDeg * DEG,
    argp: 20 * DEG,
    meanAnomaly: 0
  };
  const check = validateEllipticElements(candidate);
  if (!check.valid) {
    el('maneuverNote').textContent = check.error;
    setElementsNote(check.error, true);
    return;
  }
  const prevBase = baseElements;
  baseElements = candidate;
  const ok = runManeuver();
  if (ok) {
    setElementsNote(`Applied baseline: Pe ${Math.round(check.peAlt)} km · Ap ${Math.round(check.apAlt)} km · T ${check.periodMin.toFixed(1)} min.`, false);
    reportLearnInteraction('elements-applied');
  } else {
    // Restore previous valid baseline if applying the maneuver against the candidate failed
    baseElements = prevBase;
    setElementsNote(el('maneuverNote').textContent || 'Maneuver failed for candidate baseline. Previous valid baseline preserved.', true);
  }
});
el('resetElementsBtn').addEventListener('click', () => {
  el('elAlt').value = '550';
  el('elInc').value = '53.2';
  el('elRaan').value = '35';
  el('elEcc').value = '0.005';
  el('dvRange').value = '100';
  el('dvOut').textContent = '100 m/s';
  el('dvDir').value = 'prograde';
  syncElOuts();
  baseElements = {
    a: EARTH_RADIUS_KM + 550,
    e: 0.005,
    i: 53.2 * DEG,
    raan: 35 * DEG,
    argp: 20 * DEG,
    meanAnomaly: 0
  };
  setElementsNote('', false);
  runManeuver();
});

// Fragmentation Tab
el('fragCount').addEventListener('input', (e) => { el('fragCountOut').textContent = e.target.value; });
el('fragSpread').addEventListener('input', (e) => { el('fragSpreadOut').textContent = `${e.target.value} m/s`; });

function clearFragments() {
  clearGroup(fragGroup);
  fragments = [];
}
el('clearFragBtn').addEventListener('click', clearFragments);
el('runFragBtn').addEventListener('click', () => {
  clearFragments();
  const count = Number(el('fragCount').value) || 32;
  const spread = Number(el('fragSpread').value) || 140;
  const baseState = propagateKepler(baseElements, baseEpoch, baseEpoch);
  if (!baseState) return;
  const r = baseState.position;
  const v = baseState.velocity;
  const geom = new THREE.SphereGeometry(0.022, 8, 6);
  const mat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });

  // Deterministic seeded PRNG (Mulberry32) for reproducible isotropic unit-sphere directions
  let seed = 0x5f3759df ^ (count * 2654435761) ^ Math.round(spread);
  const rand = () => {
    seed += 0x6d2b79f5;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < count; i += 1) {
    // Fibonacci-jittered uniform sphere sampling over 4*pi steradians
    const z = 1 - 2 * ((i + 0.5) / count);
    const phi = i * 2.399963229728653 + (rand() - 0.5) * 0.25;
    const rho = Math.sqrt(Math.max(0, 1 - z * z));
    const ux = rho * Math.cos(phi);
    const uy = rho * Math.sin(phi);
    const uz = z;
    // Uniform radial speed magnitude inside [0.15, 1.0] * spread
    const dvKmS = (spread * (0.15 + 0.85 * Math.cbrt(rand()))) / 1000;
    const newVel = {
      x: v.x + ux * dvKmS,
      y: v.y + uy * dvKmS,
      z: v.z + uz * dvKmS
    };
    const energy = (newVel.x ** 2 + newVel.y ** 2 + newVel.z ** 2) / 2 - 398600.4418 / Math.hypot(r.x, r.y, r.z);
    if (!Number.isFinite(energy) || energy >= 0) continue;
    const newElements = stateFromRV(r, newVel);
    if (!newElements || !Number.isFinite(newElements.a) || newElements.e >= 1 || newElements.a * (1 - newElements.e) <= EARTH_RADIUS_KM) {
      continue;
    }
    const mesh = new THREE.Mesh(geom, mat);
    fragGroup.add(mesh);
    if (i < 16) {
      const pts = sampleOrbitPoints(newElements, 84);
      if (pts.length >= 2) labScene.addOrbitLine(pts, 0xfb7185, 0.24, fragGroup, true);
    }
    fragments.push({ elements: newElements, mesh });
  }
  updateMarkers(simMinutes);
  reportLearnInteraction('fragmentation-run', { count: fragments.length, spread });
});

// Sustainability Comparison Tab
const SCENARIOS = {
  '5yr': { label: '5-Yr PMD', residual: 0.34, risk: 0.42, dragClear: 0.92 },
  '25yr': { label: '25-Yr Legacy', residual: 0.78, risk: 0.85, dragClear: 0.46 },
  'adr': { label: 'ADR (10/yr)', residual: 0.24, risk: 0.29, dragClear: 0.95 },
  'bau': { label: 'BAU Low Comp', residual: 1.48, risk: 1.62, dragClear: 0.18 }
};
const BAND_FACTORS = { '550': 1.0, '850': 1.38, '1200': 1.65 };

function drawComparisonChart() {
  const scKey = el('compScenario').value;
  const bandKey = el('compBand').value;
  const baselineSc = SCENARIOS['25yr'];
  const sc = SCENARIOS[scKey] || baselineSc;
  const bf = BAND_FACTORS[bandKey] || 1.0;
  // Illustrative educational sensitivity index normalised to 100 at 550 km baseline
  const baseIdx = Math.round(100 * bf);
  const scIdx = Math.round(baseIdx * sc.residual);
  const baseRisk = Math.round(100 * bf);
  const scRisk = Math.round(baseRisk * sc.risk);
  const baseCompliancePct = Math.round(baselineSc.dragClear * 100);
  const scCompliancePct = Math.round(sc.dragClear * 100);

  lastSustainabilitySnap = {
    scenario: sc.label,
    baselineLabel: `${baselineSc.label} (illustrative, normalised = 100 at 550 km)`,
    altitudeBandKm: `${bandKey} km`,
    baselineDebrisIndex: baseIdx,
    scenarioDebrisIndex: scIdx,
    baselineFluxIndex: baseRisk,
    scenarioFluxIndex: scRisk,
    baselineComplianceScorePct: baseCompliancePct,
    complianceScorePct: scCompliancePct
  };

  const tbody = el('compTableBody');
  tbody.replaceChildren();
  [
    ['Long-term debris index (illustrative)', baseIdx, scIdx],
    ['Relative flux index (illustrative)', baseRisk, scRisk],
    ['Disposal clearance index (vs 25-Yr)', `${baseCompliancePct}%`, `${scCompliancePct}%`]
  ].forEach(([m, b, s]) => {
    const tr = document.createElement('tr');
    [m, String(b), String(s)].forEach((v) => {
      const td = document.createElement('td'); td.textContent = v; tr.append(td);
    });
    tbody.append(tr);
  });

  const canvas = el('compChart');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(canvas.clientWidth || 340, 1);
  const h = 170;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const pairs = [
    { label: 'Debris Idx', b: baseIdx, s: scIdx },
    { label: 'Flux Idx', b: baseRisk, s: scRisk }
  ];
  const maxV = Math.max(baseIdx, scIdx, baseRisk, scRisk, 1);
  const barW = 36;
  pairs.forEach((p, idx) => {
    const gx = 56 + idx * 145;
    const bh = (p.b / maxV) * 110;
    const sh = (p.s / maxV) * 110;
    ctx.fillStyle = '#64748b';
    ctx.fillRect(gx, 132 - bh, barW, bh);
    ctx.fillStyle = '#38d9f5';
    ctx.fillRect(gx + barW + 8, 132 - sh, barW, sh);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(p.label, gx + barW + 4, 154);
    ctx.fillText(String(p.b), gx + barW / 2, 126 - bh);
    ctx.fillStyle = '#7cebff';
    ctx.fillText(String(p.s), gx + barW + 8 + barW / 2, 126 - sh);
  });
}
el('compScenario').addEventListener('change', () => {
  drawComparisonChart();
  reportLearnInteraction('comparison-changed', { scenario: SCENARIOS[el('compScenario').value]?.label || el('compScenario').value });
});
el('compBand').addEventListener('change', () => {
  drawComparisonChart();
  reportLearnInteraction('comparison-changed', { scenario: `${SCENARIOS[el('compScenario').value]?.label || ''} (${el('compBand').value} km)` });
});

const SIM_DURATION_MIN = 120;
const SIM_SPEED_MIN_PER_SEC = 4.5;
const MAX_DT_SEC = 0.1;
let lastFrameMs = null;

function normalizeSimMinutes(value, { wrap = true } = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  if (wrap) {
    const wrapped = num % SIM_DURATION_MIN;
    return wrapped < 0 ? wrapped + SIM_DURATION_MIN : wrapped;
  }
  return Math.max(0, Math.min(SIM_DURATION_MIN, num));
}

function syncSimClockUI() {
  simMinutes = normalizeSimMinutes(simMinutes, { wrap: false });
  const scrub = el('labScrub');
  if (scrub) scrub.value = String(Math.round(simMinutes));
  const out = el('labTimeOut');
  if (out) out.textContent = `+${simMinutes.toFixed(0)} min`;
}

// Scene Toolbar & Animation
el('labPlayBtn').addEventListener('click', () => {
  playing = !playing;
  // Reset frame baseline on resume so paused wall-clock time never produces a dt jump
  lastFrameMs = null;
  el('labPlayBtn').textContent = playing ? 'Pause' : 'Play';
  el('labPlayBtn').setAttribute('aria-pressed', String(playing));
});
el('labPlaneBtn').addEventListener('click', () => {
  showPlane = !showPlane;
  el('labPlaneBtn').setAttribute('aria-pressed', String(showPlane));
  rebuildOrbits();
});
el('labResetCamBtn').addEventListener('click', () => labScene.resetCamera());
el('labScrub').addEventListener('input', (e) => {
  const parsed = parseStrictInputNumber(e.target.value);
  if (Number.isFinite(parsed)) {
    simMinutes = normalizeSimMinutes(parsed, { wrap: false });
  }
  lastFrameMs = null;
  syncSimClockUI();
  updateMarkers(simMinutes);
});

if (typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    // Discard elapsed time accrued while backgrounded
    lastFrameMs = null;
  });
}

function tick(now) {
  const ts = Number.isFinite(now) ? now : null;
  let dt = 0;
  if (ts !== null && lastFrameMs !== null && Number.isFinite(lastFrameMs)) {
    const rawDt = (ts - lastFrameMs) / 1000;
    if (Number.isFinite(rawDt) && rawDt > 0) {
      dt = Math.min(rawDt, MAX_DT_SEC);
    }
  }
  if (ts !== null) {
    lastFrameMs = ts;
  }

  simMinutes = normalizeSimMinutes(simMinutes, { wrap: false });
  if (playing && dt > 0) {
    simMinutes = normalizeSimMinutes(simMinutes + dt * SIM_SPEED_MIN_PER_SEC, { wrap: true });
    syncSimClockUI();
    updateMarkers(simMinutes);
  }

  const epochMs = baseEpoch instanceof Date && Number.isFinite(baseEpoch.getTime()) ? baseEpoch.getTime() : Date.now();
  labScene.render(new Date(epochMs + simMinutes * 60 * 1000));
  requestAnimationFrame(tick);
}

syncSimClockUI();
{
  const initialEpochMs = baseEpoch instanceof Date && Number.isFinite(baseEpoch.getTime()) ? baseEpoch.getTime() : Date.now();
  labScene.render(new Date(initialEpochMs + simMinutes * 60 * 1000));
}
requestAnimationFrame(tick);

// AI Lab Analyst (tab-aware multi-mode)
function buildLabContext() {
  const b = computeOrbitStats(baseElements);
  const m = computeOrbitStats(modElements);
  const numOrNull = (val, decimals) => Number.isFinite(val) ? Number(val.toFixed(decimals)) : null;
  return {
    syntheticModel: true,
    activeTab,
    referenceFrame: 'Idealised Earth-centered two-body frame (RSW/RTN maneuver)',
    modelAssumptions: 'Idealised two-body Keplerian (omits J2, atmospheric drag, SRP, third-body perturbations)',
    deltaVMps: Number.isFinite(lastAppliedDv) ? lastAppliedDv : null,
    direction: lastAppliedDir,
    baseAltitudeKm: numOrNull(b.aKm - EARTH_RADIUS_KM, 1),
    modSemiMajorAxisKm: numOrNull(m.aKm, 1),
    modPerigeeAltKm: numOrNull(m.peKm, 1),
    modApogeeAltKm: numOrNull(m.apKm, 1),
    modPeriodMin: numOrNull(m.periodMin, 2),
    modEccentricity: numOrNull(m.e, 5),
    modInclinationDeg: numOrNull(m.incDeg, 2),
    baselineScenario: {
      aKm: numOrNull(b.aKm, 1),
      peKm: numOrNull(b.peKm, 1),
      apKm: numOrNull(b.apKm, 1),
      e: numOrNull(b.e, 5),
      incDeg: numOrNull(b.incDeg, 2),
      periodMin: numOrNull(b.periodMin, 2),
      energyKm2S2: numOrNull(b.energyKm2S2, 3)
    },
    modifiedScenario: {
      aKm: numOrNull(m.aKm, 1),
      peKm: numOrNull(m.peKm, 1),
      apKm: numOrNull(m.apKm, 1),
      e: numOrNull(m.e, 5),
      incDeg: numOrNull(m.incDeg, 2),
      periodMin: numOrNull(m.periodMin, 2),
      energyKm2S2: numOrNull(m.energyKm2S2, 3)
    },
    scenarioComparison: {
      deltaAKm: numOrNull(m.aKm - b.aKm, 2),
      deltaPeKm: numOrNull(m.peKm - b.peKm, 2),
      deltaApKm: numOrNull(m.apKm - b.apKm, 2),
      deltaIncDeg: numOrNull(m.incDeg - b.incDeg, 3),
      deltaPeriodMin: numOrNull(m.periodMin - b.periodMin, 3),
      deltaEnergyKm2S2: numOrNull(m.energyKm2S2 - b.energyKm2S2, 4)
    },
    sustainabilityScenario: lastSustainabilitySnap,
    fragmentCount: fragments.length,
    fragmentModel: 'Deterministic Fibonacci-jittered isotropic unit-sphere velocity directions (educational only)'
  };
}

analystHandle = mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Trajectory Analyst',
  environment: 'exploratory',
  modes: [
    {
      key: 'trajectory',
      label: 'Maneuver',
      env: 'exploratory',
      presets: [
        'Explain how this Δv burn changes periapsis and apoapsis',
        'Compare a prograde burn vs a normal plane-change burn'
      ]
    },
    {
      key: 'lab',
      label: 'Fragmentation',
      env: 'exploratory',
      presets: [
        'What perturbations are missing from this fragmentation model?',
        'Why do fragments spread along the orbital track over time?'
      ]
    },
    {
      key: 'sustainability',
      label: 'Sustainability',
      env: 'mixed',
      presets: [
        'Explain the qualitative trade-off between 5-yr PMD and ADR',
        'Why are these sustainability indices illustrative rather than forecasts?'
      ]
    },
    {
      key: 'general',
      label: 'Overview',
      env: 'exploratory',
      presets: ['Summarise the assumptions of this exploratory sandbox']
    }
  ],
  getContext: buildLabContext,
  onAnalysisComplete: (analysis) => { lastAiAnalysis = analysis; }
});

// Export Scientific Analysis Report
el('labExportReportBtn')?.addEventListener('click', () => {
  const b = computeOrbitStats(baseElements);
  const m = computeOrbitStats(modElements);
  const results = [
    { label: 'Applied Δv', value: Number.isFinite(lastAppliedDv) ? `${lastAppliedDv.toFixed(0)} m/s (${lastAppliedDir})` : '—', tag: 'Synthetic Model' },
    { label: 'Modified Apogee / Perigee', value: Number.isFinite(m.apKm) && Number.isFinite(m.peKm) ? `${Math.round(m.apKm)} km / ${Math.round(m.peKm)} km` : '—', tag: 'Synthetic Model' },
    { label: 'Modified Period', value: fmtFinite(m.periodMin, 2, ' min'), tag: 'Synthetic Model' },
    { label: 'Active Synthetic Fragments', value: String(fragments.length), tag: 'Synthetic Model' }
  ];
  if (lastSustainabilitySnap) {
    results.push({
      label: `Illustrative Debris Index (${lastSustainabilitySnap.scenario})`,
      value: `${lastSustainabilitySnap.baselineDebrisIndex} → ${lastSustainabilitySnap.scenarioDebrisIndex} (${lastSustainabilitySnap.altitudeBandKm})`,
      tag: 'Synthetic Model'
    });
  }
  openReportPreview({
    title: 'Trajectory & Orbital Mechanics Lab Report',
    analysisType: `Trajectory Lab (${activeTab})`,
    environment: 'exploratory',
    referenceFrame: 'Idealised two-body ECI / RSW maneuver frame',
    provenance: [
      { label: 'Data Type', value: 'Synthetic exploratory simulation (user-defined parameters)' },
      { label: 'Gravitational Parameter (μ)', value: `${MU_KM3_S2} km³/s²` },
      { label: 'Earth Equatorial Radius (Rₑ)', value: `${EARTH_RADIUS_KM} km` },
      { label: 'Tracked Catalogue Used', value: 'No — pure two-body Keplerian scenario' }
    ],
    results,
    comparisons: {
      title: 'Baseline vs Modified Orbital Elements',
      columns: ['Parameter', 'Baseline', 'Modified', 'Delta (Δ)'],
      rows: lastComparisonRows
    },
    parameters: [
      { label: 'Baseline Mean Altitude', value: fmtFinite(b.aKm - EARTH_RADIUS_KM, 1, ' km') },
      { label: 'Baseline Inclination', value: fmtFinite(b.incDeg, 2, '°') },
      { label: 'Δv Magnitude / Direction', value: Number.isFinite(lastAppliedDv) ? `${lastAppliedDv.toFixed(0)} m/s · ${lastAppliedDir}` : '—' },
      { label: 'Fragmentation Cloud', value: `${fragments.length} fragments · spread ${el('fragSpread').value} m/s` }
    ],
    aiAnalysis: lastAiAnalysis,
    assumptions: [
      'Two-body point-mass gravity (μ = 398,600.4418 km³/s²) with instantaneous impulsive RSW/RTN velocity change.',
      'Fragmentation uses deterministic seeded Fibonacci-jittered isotropic unit-sphere velocity directions (not NASA EVOLVE/SBM).'
    ],
    limitations: [
      'Omits J2/higher-order geopotential harmonics, atmospheric drag, solar radiation pressure, and third-body perturbations.',
      'Sustainability indices are illustrative educational comparisons — not certified multi-decade debris evolutionary forecasts.'
    ]
  });
});

initExploreAndUnderstand({
  module: 'trajectory',
  getLiveContext: () => ({
    dvMs: Number(el('dvRange')?.value ?? lastAppliedDv),
    direction: el('dvDir')?.value || 'prograde',
    directionLabel: el('dvDir')?.selectedOptions?.[0]?.textContent || lastAppliedDir
  })
});

// Initial run matching reference screenshot (100 m/s prograde)
runManeuver();
drawComparisonChart();
