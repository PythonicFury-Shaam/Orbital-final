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

// Tab Switching
document.querySelectorAll('.lab-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const key = tab.dataset.tab;
    document.querySelectorAll('.lab-tab').forEach((t) => {
      t.classList.toggle('active', t === tab);
      t.setAttribute('aria-selected', String(t === tab));
    });
    document.querySelectorAll('.lab-tab-panel').forEach((panel) => {
      panel.hidden = panel.id !== `panel-${key}`;
    });
    if (key === 'compare') drawComparisonChart();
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

function updateMetricsUI() {
  const pe = modElements.a * (1 - modElements.e) - EARTH_RADIUS_KM;
  const ap = modElements.a * (1 + modElements.e) - EARTH_RADIUS_KM;
  const meanAlt = modElements.a - EARTH_RADIUS_KM;
  const periodMin = orbitalPeriodSeconds(modElements.a) / 60;

  el('metricAlt').textContent = Number.isFinite(ap) ? `~ ${Math.round(ap).toLocaleString()} km` : 'Escape';
  el('metricApsides').textContent = Number.isFinite(pe) && Number.isFinite(ap)
    ? `Pe ${Math.round(pe)} · Ap ${Math.round(ap)} km · Mean ${Math.round(meanAlt)}`
    : 'Hyperbolic trajectory';
  el('metricPeriod').textContent = Number.isFinite(periodMin) ? `~ ${periodMin.toFixed(1)} min` : 'Unbound';
  el('metricDeltaInc').textContent = `i = ${(modElements.i / DEG).toFixed(2)}° · e = ${modElements.e.toFixed(4)}`;
  el('metricDv').textContent = `${lastAppliedDv.toFixed(0)} m/s`;
  el('metricDirLabel').textContent = lastAppliedDir;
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
      ? `Warning: periapsis drops to ${Math.round(pe)} km (sub-orbital / rapid reentry).`
      : `Applied ${lastAppliedDv} m/s ${lastAppliedDir} in RSW frame. New Pe ${Math.round(pe)} km / Ap ${Math.round(ap)} km.`;
    rebuildOrbits();
  } catch (err) {
    el('maneuverNote').textContent = err?.message || 'Maneuver failed.';
  }
}
el('runManeuverBtn').addEventListener('click', runManeuver);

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

// AI Lab Analyst
mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Trajectory Analyst',
  mode: 'trajectory',
  presets: [
    'Explain how this Δv burn changes periapsis and apoapsis',
    'Compare a prograde burn vs a normal plane-change burn',
    'What perturbations are missing from this two-body model?'
  ],
  getContext: () => ({
    syntheticModel: true,
    modelAssumptions: 'Idealised two-body Keplerian (omits J2, atmospheric drag, SRP, third-body perturbations)',
    deltaVMps: lastAppliedDv,
    direction: lastAppliedDir,
    baseAltitudeKm: Number((baseElements.a - EARTH_RADIUS_KM).toFixed(1)),
    modSemiMajorAxisKm: Number(modElements.a.toFixed(1)),
    modPerigeeAltKm: Number((modElements.a * (1 - modElements.e) - EARTH_RADIUS_KM).toFixed(1)),
    modApogeeAltKm: Number((modElements.a * (1 + modElements.e) - EARTH_RADIUS_KM).toFixed(1)),
    modPeriodMin: Number((orbitalPeriodSeconds(modElements.a) / 60).toFixed(2)),
    modEccentricity: Number(modElements.e.toFixed(5)),
    modInclinationDeg: Number((modElements.i / DEG).toFixed(2)),
    fragmentCount: fragments.length,
    fragmentModel: 'Deterministic Fibonacci-jittered isotropic unit-sphere velocity directions (educational only)'
  })
});

// Initial run matching reference screenshot (100 m/s prograde)
runManeuver();
drawComparisonChart();
