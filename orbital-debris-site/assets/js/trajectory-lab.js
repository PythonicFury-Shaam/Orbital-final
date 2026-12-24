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

function computeOrbitStats(elements) {
  const pe = elements.a * (1 - elements.e) - EARTH_RADIUS_KM;
  const ap = elements.a * (1 + elements.e) - EARTH_RADIUS_KM;
  const periodMin = orbitalPeriodSeconds(elements.a) / 60;
  const energy = -MU_KM3_S2 / (2 * elements.a);
  return {
    aKm: elements.a,
    peKm: pe,
    apKm: ap,
    e: elements.e,
    incDeg: elements.i / DEG,
    periodMin,
    energyKm2S2: energy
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
  const meanAlt = modStats.aKm - EARTH_RADIUS_KM;

  el('metricAlt').textContent = Number.isFinite(modStats.apKm) ? `~ ${Math.round(modStats.apKm).toLocaleString()} km` : 'Escape';
  el('metricApsides').textContent = Number.isFinite(modStats.peKm) && Number.isFinite(modStats.apKm)
    ? `Pe ${Math.round(modStats.peKm)} · Ap ${Math.round(modStats.apKm)} km · Mean ${Math.round(meanAlt)}`
    : 'Hyperbolic trajectory';
  el('metricPeriod').textContent = Number.isFinite(modStats.periodMin) ? `~ ${modStats.periodMin.toFixed(1)} min` : 'Unbound';
  el('metricDeltaInc').textContent = `i = ${modStats.incDeg.toFixed(2)}° · e = ${modStats.e.toFixed(4)}`;
  el('metricDv').textContent = `${lastAppliedDv.toFixed(0)} m/s`;
  el('metricDirLabel').textContent = lastAppliedDir;

  lastComparisonRows = [
    ['Semi-major axis (a)', `${baseStats.aKm.toFixed(1)} km`, `${modStats.aKm.toFixed(1)} km`, fmtSigned(modStats.aKm - baseStats.aKm, 1, ' km')],
    ['Perigee altitude (Pe)', `${baseStats.peKm.toFixed(1)} km`, `${modStats.peKm.toFixed(1)} km`, fmtSigned(modStats.peKm - baseStats.peKm, 1, ' km')],
    ['Apoapsis altitude (Ap)', `${baseStats.apKm.toFixed(1)} km`, `${modStats.apKm.toFixed(1)} km`, fmtSigned(modStats.apKm - baseStats.apKm, 1, ' km')],
    ['Eccentricity (e)', baseStats.e.toFixed(5), modStats.e.toFixed(5), fmtSigned(modStats.e - baseStats.e, 5, '')],
    ['Inclination (i)', `${baseStats.incDeg.toFixed(2)}°`, `${modStats.incDeg.toFixed(2)}°`, fmtSigned(modStats.incDeg - baseStats.incDeg, 2, '°')],
    ['Orbital period (T)', `${baseStats.periodMin.toFixed(2)} min`, `${modStats.periodMin.toFixed(2)} min`, fmtSigned(modStats.periodMin - baseStats.periodMin, 2, ' min')],
    ['Specific energy (ε)', `${baseStats.energyKm2S2.toFixed(3)} km²/s²`, `${modStats.energyKm2S2.toFixed(3)} km²/s²`, fmtSigned(modStats.energyKm2S2 - baseStats.energyKm2S2, 3, ' km²/s²')]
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
});

function runManeuver() {
  const dv = Number(el('dvRange').value) || 0;
  const dir = el('dvDir').value;
  try {
    const res = applyDeltaV(baseElements, dv, dir, baseEpoch);
    if (res.hyperbolic) {
      el('maneuverNote').textContent = 'Maneuver produces a hyperbolic escape trajectory; lower Δv to remain bound.';
      return;
    }
    modElements = res.newElements;
    lastAppliedDv = res.deltaVAppliedMps;
    lastAppliedDir = dir.charAt(0).toUpperCase() + dir.slice(1);
    const pe = modElements.a * (1 - modElements.e) - EARTH_RADIUS_KM;
    const ap = modElements.a * (1 + modElements.e) - EARTH_RADIUS_KM;
    el('maneuverNote').textContent = pe < 120
      ? `Note: idealised perigee drops to ${Math.round(pe)} km. This two-body model omits atmospheric drag and does not simulate re-entry or predict de-orbit lifetime.`
      : `Applied ${lastAppliedDv} m/s ${lastAppliedDir} in RSW frame. New Pe ${Math.round(pe)} km / Ap ${Math.round(ap)} km.`;
    rebuildOrbits();
  } catch (err) {
    el('maneuverNote').textContent = err?.message || 'Maneuver failed.';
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
  el('elAltOut').textContent = `${el('elAlt').value} km`;
  el('elIncOut').textContent = `${Number(el('elInc').value).toFixed(1)}°`;
  el('elRaanOut').textContent = `${el('elRaan').value}°`;
  el('elEccOut').textContent = Number(el('elEcc').value).toFixed(3);
};
['elAlt', 'elInc', 'elRaan', 'elEcc'].forEach((id) => el(id).addEventListener('input', syncElOuts));

el('applyElementsBtn').addEventListener('click', () => {
  baseElements = {
    a: EARTH_RADIUS_KM + Number(el('elAlt').value),
    e: Number(el('elEcc').value),
    i: Number(el('elInc').value) * DEG,
    raan: Number(el('elRaan').value) * DEG,
    argp: 20 * DEG,
    meanAnomaly: 0
  };
  runManeuver();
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
  const sc = SCENARIOS[scKey];
  const bf = BAND_FACTORS[bandKey];
  const baseIdx = Math.round(100 * bf);
  const scIdx = Math.round(baseIdx * sc.residual);
  const baseRisk = Math.round(100 * bf);
  const scRisk = Math.round(baseRisk * sc.risk);

  lastSustainabilitySnap = {
    scenario: sc.label,
    altitudeBandKm: `${bandKey} km`,
    baselineDebrisIndex: baseIdx,
    scenarioDebrisIndex: scIdx,
    baselineFluxIndex: baseRisk,
    scenarioFluxIndex: scRisk,
    complianceScorePct: Math.round(sc.dragClear * 100)
  };

  const tbody = el('compTableBody');
  tbody.replaceChildren();
  [
    ['Long-term debris index', baseIdx, scIdx],
    ['Relative flux index', baseRisk, scRisk],
    ['Decay compliance score', '38%', `${Math.round(sc.dragClear * 100)}%`]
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
el('compScenario').addEventListener('change', drawComparisonChart);
el('compBand').addEventListener('change', drawComparisonChart);

// Scene Toolbar & Animation
el('labPlayBtn').addEventListener('click', () => {
  playing = !playing;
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
  simMinutes = Number(e.target.value) || 0;
  el('labTimeOut').textContent = `+${simMinutes.toFixed(0)} min`;
  updateMarkers(simMinutes);
});

let lastMs = performance.now();
(function tick(now) {
  const dt = Math.min((now - lastMs) / 1000, 0.1);
  lastMs = now;
  if (playing) {
    simMinutes = (simMinutes + dt * 4.5) % 120;
    el('labScrub').value = String(Math.round(simMinutes));
    el('labTimeOut').textContent = `+${simMinutes.toFixed(0)} min`;
    updateMarkers(simMinutes);
  }
  labScene.render(new Date(baseEpoch.getTime() + simMinutes * 60 * 1000));
  requestAnimationFrame(tick);
})();

// AI Lab Analyst (tab-aware multi-mode)
function buildLabContext() {
  const b = computeOrbitStats(baseElements);
  const m = computeOrbitStats(modElements);
  return {
    syntheticModel: true,
    activeTab,
    referenceFrame: 'Idealised Earth-centered two-body frame (RSW/RTN maneuver)',
    modelAssumptions: 'Idealised two-body Keplerian (omits J2, atmospheric drag, SRP, third-body perturbations)',
    deltaVMps: lastAppliedDv,
    direction: lastAppliedDir,
    baseAltitudeKm: Number((baseElements.a - EARTH_RADIUS_KM).toFixed(1)),
    modSemiMajorAxisKm: Number(m.aKm.toFixed(1)),
    modPerigeeAltKm: Number(m.peKm.toFixed(1)),
    modApogeeAltKm: Number(m.apKm.toFixed(1)),
    modPeriodMin: Number(m.periodMin.toFixed(2)),
    modEccentricity: Number(m.e.toFixed(5)),
    modInclinationDeg: Number(m.incDeg.toFixed(2)),
    baselineScenario: {
      aKm: Number(b.aKm.toFixed(1)),
      peKm: Number(b.peKm.toFixed(1)),
      apKm: Number(b.apKm.toFixed(1)),
      e: Number(b.e.toFixed(5)),
      incDeg: Number(b.incDeg.toFixed(2)),
      periodMin: Number(b.periodMin.toFixed(2)),
      energyKm2S2: Number(b.energyKm2S2.toFixed(3))
    },
    modifiedScenario: {
      aKm: Number(m.aKm.toFixed(1)),
      peKm: Number(m.peKm.toFixed(1)),
      apKm: Number(m.apKm.toFixed(1)),
      e: Number(m.e.toFixed(5)),
      incDeg: Number(m.incDeg.toFixed(2)),
      periodMin: Number(m.periodMin.toFixed(2)),
      energyKm2S2: Number(m.energyKm2S2.toFixed(3))
    },
    scenarioComparison: {
      deltaAKm: Number((m.aKm - b.aKm).toFixed(2)),
      deltaPeKm: Number((m.peKm - b.peKm).toFixed(2)),
      deltaApKm: Number((m.apKm - b.apKm).toFixed(2)),
      deltaIncDeg: Number((m.incDeg - b.incDeg).toFixed(3)),
      deltaPeriodMin: Number((m.periodMin - b.periodMin).toFixed(3)),
      deltaEnergyKm2S2: Number((m.energyKm2S2 - b.energyKm2S2).toFixed(4))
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
    { label: 'Applied Δv', value: `${lastAppliedDv.toFixed(0)} m/s (${lastAppliedDir})`, tag: 'Synthetic Model' },
    { label: 'Modified Apogee / Perigee', value: `${Math.round(m.apKm)} km / ${Math.round(m.peKm)} km`, tag: 'Synthetic Model' },
    { label: 'Modified Period', value: `${m.periodMin.toFixed(2)} min`, tag: 'Synthetic Model' },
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
      { label: 'Baseline Mean Altitude', value: `${(b.aKm - EARTH_RADIUS_KM).toFixed(1)} km` },
      { label: 'Baseline Inclination', value: `${b.incDeg.toFixed(2)}°` },
      { label: 'Δv Magnitude / Direction', value: `${lastAppliedDv.toFixed(0)} m/s · ${lastAppliedDir}` },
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

// Initial run matching reference screenshot (100 m/s prograde)
runManeuver();
drawComparisonChart();
