import * as THREE from 'three';
import { EARTH_MU_KM3_S2, EARTH_RADIUS_KM, DEG, propagateKepler, stateToElements } from './orbital-core.js';
import { createOrbitalScene } from './orbital-scene.js';
import { mountAiAnalyst } from './ai-analyst.js';

const $ = (id) => document.getElementById(id);
let scene = null;
const originalGroup = new THREE.Group();
const modifiedGroup = new THREE.Group();
const scenarioGroup = new THREE.Group();
const population3dGroup = new THREE.Group();
let originalMarker = null;
let modifiedMarker = null;

try {
  scene = createOrbitalScene($('labCanvas'));
  scene.addLayer('LEO', 2000, 0x54bfd7);
  scene.root.add(originalGroup, modifiedGroup, scenarioGroup, population3dGroup);
  originalMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x67d8e8 })
  );
  modifiedMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xeeaa63 })
  );
  scene.root.add(originalMarker, modifiedMarker);
} catch (error) {
  console.error('Unable to initialise Trajectory Lab WebGL scene:', error);
  $('fragmentStatus').textContent = '3D view unavailable — WebGL could not be initialised.';
}

const epoch = new Date();
const originalElements = {
  a: EARTH_RADIUS_KM + 550,
  e: 0.02,
  i: 51.6 * DEG,
  raan: 42 * DEG,
  argp: 15 * DEG,
  meanAnomaly: 17 * DEG
};
const originalPeriodMin = (2 * Math.PI * Math.sqrt((originalElements.a ** 3) / EARTH_MU_KM3_S2)) / 60;
let lastSustainabilityResult = null;
let simElapsedSeconds = 0;
let animationHandle = 0;
let chartObserver = null;

$('menuBtn').addEventListener('click', () => {
  const nav = document.querySelector('.module-topbar nav');
  const open = nav.classList.toggle('open');
  $('menuBtn').setAttribute('aria-expanded', String(open));
});
document.querySelectorAll('.module-topbar nav a').forEach((link) => {
  link.addEventListener('click', () => {
    document.querySelector('.module-topbar nav').classList.remove('open');
    $('menuBtn').setAttribute('aria-expanded', 'false');
  });
});

function getElements() {
  return {
    a: EARTH_RADIUS_KM + Number($('altitude').value),
    e: Number($('eccentricity').value),
    i: Number($('inclination').value) * DEG,
    raan: Number($('raan').value) * DEG,
    argp: 15 * DEG,
    meanAnomaly: Number($('meanAnomaly').value) * DEG
  };
}

function clearGroup(group) {
  for (const child of [...group.children]) {
    group.remove(child);
    child.geometry?.dispose();
    child.material?.dispose();
  }
}

function orbitPoints(elements, count = 200) {
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const phased = { ...elements, meanAnomaly: elements.meanAnomaly + (Math.PI * 2 * index) / count };
    const state = propagateKepler(phased, epoch, epoch);
    if (state) points.push(state.position);
  }
  return points;
}

function makeReferenceOrbit() {
  if (!scene) return;
  clearGroup(originalGroup);
  const pts = orbitPoints(originalElements);
  scene.addOrbitLine(pts, 0x61d7e8, 0.85, originalGroup, true);
  if ($('showPlanes').checked) scene.addOrbitalPlane(pts, 0x61d7e8, 0.08, originalGroup);
}

function updateDerived(elements) {
  const periapsisKm = elements.a * (1 - elements.e);
  const apoapsisKm = elements.a * (1 + elements.e);
  const periodMinutes = (2 * Math.PI * Math.sqrt((elements.a ** 3) / EARTH_MU_KM3_S2)) / 60;
  $('altitudeValue').textContent = `${Number($('altitude').value).toLocaleString()} km`;
  $('inclinationValue').textContent = `${Number($('inclination').value).toFixed(1)}°`;
  $('raanValue').textContent = `${Number($('raan').value).toFixed(0)}°`;
  $('meanAnomalyValue').textContent = `${Number($('meanAnomaly').value).toFixed(0)}°`;
  $('eccentricityValue').textContent = elements.e.toFixed(3);
  $('periodValue').textContent = `${(periodMinutes / 60).toFixed(2)} h`;
  $('periapsisValue').textContent = `${Math.round(periapsisKm - EARTH_RADIUS_KM).toLocaleString()} km`;
  $('apoapsisValue').textContent = `${Math.round(apoapsisKm - EARTH_RADIUS_KM).toLocaleString()} km`;
  $('fragmentCountValue').textContent = $('fragmentCount').value;
  $('fragmentImpulseValue').textContent = `${Number($('fragmentImpulse').value).toFixed(2)} km/s`;

  const dA = elements.a - originalElements.a;
  const dI = (elements.i - originalElements.i) / DEG;
  const dE = elements.e - originalElements.e;
  const dP = periodMinutes - originalPeriodMin;
  const fmt = (v, u, d = 1) => `${v >= 0 ? '+' : ''}${v.toFixed(d)} ${u}`;
  $('deltaA').textContent = fmt(dA, 'km', 0);
  $('deltaI').textContent = fmt(dI, '°', 1);
  $('deltaE').textContent = fmt(dE, '', 3);
  $('deltaPeriod').textContent = fmt(dP, 'min', 1);
}

function refreshModifiedOrbit() {
  const elements = getElements();
  const highestEccentricity = Math.max(0, Math.min(0.65, 1 - ((EARTH_RADIUS_KM + 80) / elements.a)));
  $('eccentricity').max = highestEccentricity.toFixed(3);
  if (elements.e > highestEccentricity) {
    $('eccentricity').value = highestEccentricity.toFixed(3);
    elements.e = highestEccentricity;
  }
  updateDerived(elements);
  clearGroup(modifiedGroup);
  if (scene) {
    const pts = orbitPoints(elements);
    scene.addOrbitLine(pts, 0xe9a15f, 0.92, modifiedGroup, true);
    if ($('showPlanes').checked) scene.addOrbitalPlane(pts, 0xe9a15f, 0.085, modifiedGroup);
  }
  return elements;
}

function pseudoRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (1664525 * value + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function runFragmentation() {
  clearGroup(scenarioGroup);
  const elements = getElements();
  const initialState = propagateKepler(elements, epoch, epoch);
  if (!initialState) {
    $('fragmentStatus').textContent = 'Invalid orbital parameters.';
    return;
  }
  const count = Number($('fragmentCount').value);
  const impulse = Number($('fragmentImpulse').value);
  const random = pseudoRandom(81031);
  const timeOffsets = Array.from({ length: 25 }, (_, i) => i * 50);
  let created = 0;

  for (let i = 0; i < count; i += 1) {
    let dx = random() * 2 - 1;
    let dy = random() * 2 - 1;
    let dz = random() * 2 - 1;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    const fEl = stateToElements({
      position: initialState.position,
      velocity: {
        x: initialState.velocity.x + dx * impulse,
        y: initialState.velocity.y + dy * impulse,
        z: initialState.velocity.z + dz * impulse
      }
    });
    if (!Number.isFinite(fEl.a) || fEl.e >= 1 || fEl.a * (1 - fEl.e) <= EARTH_RADIUS_KM) continue;
    const trail = timeOffsets.map((s) => propagateKepler(fEl, new Date(epoch.getTime() + s * 1000), epoch)?.position).filter(Boolean);
    if (trail.length < 2) continue;
    if (scene) {
      scene.addOrbitLine(trail, i % 4 === 0 ? 0xf2a361 : 0x9caab5, 0.44, scenarioGroup);
      const marker = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.025, 0),
        new THREE.MeshBasicMaterial({ color: i % 4 === 0 ? 0xf2a361 : 0xc3ced8 })
      );
      marker.position.copy(scene.toSceneVector(trail[trail.length - 1]));
      scenarioGroup.add(marker);
    }
    created += 1;
  }
  $('fragmentStatus').textContent = `${created} of ${count} synthetic fragments propagated for 20 min after idealised Δv impulses of ${impulse.toFixed(2)} km/s. Two-body only — not a real breakup model.`;
}

function makeSustainabilityPopulation(scale, bandKey, debrisMult) {
  const baseCount = Math.round(24 * scale * debrisMult);
  const random = pseudoRandom(4312026);
  const population = Array.from({ length: baseCount }, (_, index) => {
    let altitudeKm;
    let eccentricity;
    if (bandKey === 'leo_low') {
      altitudeKm = 400 + random() * 200;
      eccentricity = 0.001 + random() * 0.008;
    } else if (bandKey === 'leo_mid') {
      altitudeKm = 600 + random() * 250;
      eccentricity = 0.001 + random() * 0.012;
    } else if (bandKey === 'leo_high') {
      altitudeKm = 850 + random() * 350;
      eccentricity = 0.001 + random() * 0.012;
    } else {
      const band = index % 12;
      altitudeKm = band < 9 ? 450 + random() * 1350 : band < 11 ? 8000 + random() * 22000 : 35786 + random() * 500;
      eccentricity = band < 9 ? 0.001 + random() * 0.01 : band < 11 ? 0.001 + random() * 0.02 : 0.0001 + random() * 0.002;
    }
    return {
      id: `SYN-DEBRIS-${String(index + 1).padStart(3, '0')}`,
      kind: 'kepler',
      epoch,
      elements: {
        a: EARTH_RADIUS_KM + altitudeKm,
        e: eccentricity,
        i: random() * 120 * DEG,
        raan: random() * Math.PI * 2,
        argp: random() * Math.PI * 2,
        meanAnomaly: random() * Math.PI * 2
      }
    };
  });
  // Deliberate near-co-orbital pair for observable intervention sensitivity
  if (population.length > 1) {
    population[1].elements = {
      ...population[0].elements,
      meanAnomaly: (population[0].elements.meanAnomaly + 0.0001) % (Math.PI * 2)
    };
  }
  return population;
}

function isValidScenarioOrbit(el) {
  return Number.isFinite(el.a) && Number.isFinite(el.e) && el.e >= 0 && el.e < 1 && el.a * (1 - el.e) > EARTH_RADIUS_KM;
}

function applySustainabilityScenario(population, scenario) {
  const objects = population.map((o) => ({ ...o, elements: { ...o.elements } }));
  if (scenario === 'removal25' || scenario === 'removal50') {
    const mod = scenario === 'removal50' ? 2 : 4;
    const remaining = objects.filter((_, i) => i % mod !== 0);
    return {
      objects: remaining,
      description: `Removed ${objects.length - remaining.length} of ${objects.length} synthetic objects (${scenario === 'removal50' ? '50%' : '25%'} active debris removal proxy).`
    };
  }
  if (scenario === 'avoidance' || scenario === 'disposal') {
    const target = objects.find((o) => o.elements.a - EARTH_RADIUS_KM < 2000) || objects[0];
    const initialState = target && propagateKepler(target.elements, epoch, epoch);
    if (!target || !initialState) throw new Error('Target could not be propagated.');
    const { position, velocity } = initialState;
    const r = Math.hypot(position.x, position.y, position.z);
    const h = {
      x: position.y * velocity.z - position.z * velocity.y,
      y: position.z * velocity.x - position.x * velocity.z,
      z: position.x * velocity.y - position.y * velocity.x
    };
    const hMag = Math.hypot(h.x, h.y, h.z);
    let modVel;
    if (scenario === 'avoidance') {
      const dv = 0.01;
      modVel = { x: velocity.x + (h.x / hMag) * dv, y: velocity.y + (h.y / hMag) * dv, z: velocity.z + (h.z / hMag) * dv };
    } else {
      const rp = EARTH_RADIUS_KM + 300;
      if (r <= rp) throw new Error('Target is already below 300 km perigee.');
      const aNew = (r + rp) / 2;
      const vAp = Math.sqrt(EARTH_MU_KM3_S2 * (2 / r - 1 / aNew));
      const hu = { x: h.x / hMag, y: h.y / hMag, z: h.z / hMag };
      const ru = { x: position.x / r, y: position.y / r, z: position.z / r };
      const t = { x: hu.y * ru.z - hu.z * ru.y, y: hu.z * ru.x - hu.x * ru.z, z: hu.x * ru.y - hu.y * ru.x };
      modVel = { x: t.x * vAp, y: t.y * vAp, z: t.z * vAp };
    }
    const modEl = stateToElements({ position, velocity: modVel });
    if (!isValidScenarioOrbit(modEl)) throw new Error('Maneuver produced an invalid orbit.');
    target.elements = modEl;
    const dv = Math.hypot(modVel.x - velocity.x, modVel.y - velocity.y, modVel.z - velocity.z);
    return {
      objects,
      description: scenario === 'avoidance'
        ? `Applied an illustrative ${(dv * 1000).toFixed(1)} m/s cross-track maneuver to ${target.id}.`
        : `Applied an illustrative ${(dv * 1000).toFixed(1)} m/s de-orbit transfer lowering ${target.id} perigee to 300 km (atmospheric decay not modelled).`
    };
  }
  return { objects, description: 'Baseline — no intervention applied.' };
}

function summarizePopulation(objects) {
  const s = { total: objects.length, meanAltitudeKm: 0, leoLow: 0, leoMid: 0, leoHigh: 0, meo: 0, geo: 0 };
  objects.forEach((o) => {
    const alt = o.elements.a - EARTH_RADIUS_KM;
    s.meanAltitudeKm += alt;
    if (alt < 600) s.leoLow += 1;
    else if (alt < 850) s.leoMid += 1;
    else if (alt < 2000) s.leoHigh += 1;
    else if (alt < 35000) s.meo += 1;
    else s.geo += 1;
  });
  if (s.total) s.meanAltitudeKm /= s.total;
  return s;
}

function screenPopulation(objects) {
  const divisions = 24;
  const stepSeconds = 300;
  const samples = objects.map((o) => Array.from({ length: divisions + 1 }, (_, i) => {
    const date = new Date(epoch.getTime() + (1800 + i * stepSeconds) * 1000);
    return propagateKepler(o.elements, date, epoch)?.position || null;
  }));
  let closePairs = 0;
  let minSepKm = Infinity;
  for (let i = 0; i < samples.length; i += 1) {
    for (let j = i + 1; j < samples.length; j += 1) {
      let pairMin = Infinity;
      for (let k = 0; k <= divisions; k += 1) {
        const a = samples[i][k];
        const b = samples[j][k];
        if (!a || !b) continue;
        pairMin = Math.min(pairMin, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      }
      if (pairMin < 10) closePairs += 1;
      minSepKm = Math.min(minSepKm, pairMin);
    }
  }
  return { closePairs, minimumSeparationKm: minSepKm };
}

function drawSustainabilityChart(baseSum, scenSum) {
  const canvas = $('sustainabilityChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(bounds.width * dpr);
  canvas.height = Math.round(bounds.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, bounds.width, bounds.height);

  const bands = [
    ['400–600', baseSum.leoLow, scenSum.leoLow],
    ['600–850', baseSum.leoMid, scenSum.leoMid],
    ['850–2k', baseSum.leoHigh, scenSum.leoHigh],
    ['MEO', baseSum.meo, scenSum.meo],
    ['GEO+', baseSum.geo, scenSum.geo]
  ];
  const maxVal = Math.max(...bands.flatMap((b) => [b[1], b[2]]), 1);
  const pad = { left: 36, right: 16, top: 24, bottom: 30 };
  const w = bounds.width - pad.left - pad.right;
  const h = bounds.height - pad.top - pad.bottom;

  ctx.font = '8px "DM Mono", monospace';
  ctx.fillStyle = '#8fa4b8';
  ctx.fillText('BASELINE (CYAN) VS SCENARIO (AMBER) — OBJECT COUNT BY BAND', pad.left, 12);

  const slot = w / bands.length;
  const barW = Math.max(Math.min(slot * 0.28, 22), 6);
  bands.forEach(([label, baseV, scenV], idx) => {
    const cx = pad.left + idx * slot + slot / 2;
    const hB = (baseV / maxVal) * h;
    const hS = (scenV / maxVal) * h;
    ctx.fillStyle = 'rgba(97, 215, 232, 0.85)';
    ctx.fillRect(cx - barW - 2, pad.top + h - hB, barW, hB);
    ctx.fillStyle = 'rgba(233, 161, 95, 0.9)';
    ctx.fillRect(cx + 2, pad.top + h - hS, barW, hS);
    ctx.fillStyle = '#92a8bc';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, bounds.height - 10);
  });
}

function renderPopulation3d(objects) {
  if (!scene) return;
  clearGroup(population3dGroup);
  if (!$('showPopulation3d').checked) return;
  objects.forEach((o) => {
    const st = propagateKepler(o.elements, epoch, epoch);
    if (!st) return;
    const m = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.026, 0),
      new THREE.MeshBasicMaterial({ color: 0xf08c7d })
    );
    m.position.copy(scene.toSceneVector(st.position));
    population3dGroup.add(m);
  });
}

async function runSustainabilityComparison() {
  const button = $('compareSustainability');
  const status = $('sustainabilityStatus');
  button.disabled = true;
  status.classList.remove('error');
  status.textContent = 'Propagating synthetic population…';
  await new Promise((r) => requestAnimationFrame(r));
  try {
    const scale = Number($('populationScale').value);
    const bandKey = $('altitudeBand').value;
    const debrisMult = Number($('debrisMultiplier').value);
    const scenarioKey = $('sustainabilityScenario').value;

    const baseline = makeSustainabilityPopulation(scale, bandKey, debrisMult);
    const scenario = applySustainabilityScenario(baseline, scenarioKey);
    const baseSum = summarizePopulation(baseline);
    const scenSum = summarizePopulation(scenario.objects);
    const baseScreen = screenPopulation(baseline);
    const scenScreen = screenPopulation(scenario.objects);

    lastSustainabilityResult = {
      scenario: scenarioKey,
      altitudeBand: bandKey,
      populationScale: scale,
      fragmentationFactor: debrisMult,
      description: scenario.description,
      baseline: { ...baseSum, ...baseScreen },
      intervention: { ...scenSum, ...scenScreen }
    };

    const rows = [
      ['Synthetic object count', baseSum.total, scenSum.total],
      ['LEO 400–600 km', baseSum.leoLow, scenSum.leoLow],
      ['LEO 600–850 km', baseSum.leoMid, scenSum.leoMid],
      ['LEO 850–2,000 km', baseSum.leoHigh, scenSum.leoHigh],
      ['Mean semi-major altitude', `${baseSum.meanAltitudeKm.toFixed(1)} km`, `${scenSum.meanAltitudeKm.toFixed(1)} km`],
      ['Sampled pairs < 10 km', baseScreen.closePairs, scenScreen.closePairs],
      [
        'Min sampled separation',
        Number.isFinite(baseScreen.minimumSeparationKm) ? `${baseScreen.minimumSeparationKm.toFixed(1)} km` : '—',
        Number.isFinite(scenScreen.minimumSeparationKm) ? `${scenScreen.minimumSeparationKm.toFixed(1)} km` : '—'
      ]
    ];
    const tbody = $('sustainabilityRows');
    tbody.replaceChildren();
    rows.forEach(([label, b, s]) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = label;
      tr.append(th);
      [b, s].forEach((val) => {
        const td = document.createElement('td');
        td.textContent = String(val);
        tr.append(td);
      });
      tbody.append(tr);
    });

    drawSustainabilityChart(baseSum, scenSum);
    renderPopulation3d(scenario.objects);
    $('sustainabilityAssumptions').textContent = scenario.description;
    status.textContent = `Compared ${baseline.length} synthetic objects (${scale.toFixed(2)}× scale, ${debrisMult.toFixed(1)}× fragmentation factor).`;
  } catch (error) {
    status.textContent = `Scenario comparison failed: ${error instanceof Error ? error.message : 'Unknown error'}`;
    status.classList.add('error');
  } finally {
    button.disabled = false;
  }
}

function resetLab() {
  $('altitude').value = '550';
  $('inclination').value = '51.6';
  $('raan').value = '42';
  $('meanAnomaly').value = '17';
  $('eccentricity').value = '0.02';
  $('fragmentCount').value = '24';
  $('fragmentImpulse').value = '0.08';
  clearGroup(scenarioGroup);
  $('fragmentStatus').textContent = 'No scenario running.';
  refreshModifiedOrbit();
}

function handleOrbitChange() {
  clearGroup(scenarioGroup);
  $('fragmentStatus').textContent = 'Orbit changed; previous fragmentation cleared.';
  refreshModifiedOrbit();
}

['altitude', 'inclination', 'raan', 'meanAnomaly', 'eccentricity'].forEach((id) => $(id).addEventListener('input', handleOrbitChange));
$('showPlanes').addEventListener('change', () => { makeReferenceOrbit(); refreshModifiedOrbit(); });
$('fragmentCount').addEventListener('input', () => { $('fragmentCountValue').textContent = $('fragmentCount').value; });
$('fragmentImpulse').addEventListener('input', () => { $('fragmentImpulseValue').textContent = `${Number($('fragmentImpulse').value).toFixed(2)} km/s`; });
$('runFragmentation').addEventListener('click', runFragmentation);
$('resetLab').addEventListener('click', resetLab);
const updateScaleLabel = () => {
  const s = Number($('populationScale').value);
  const d = Number($('debrisMultiplier').value);
  $('populationScaleValue').textContent = `${s.toFixed(2)}× · ${Math.round(24 * s * d)} objects`;
  $('debrisMultiplierValue').textContent = `${d.toFixed(1)}×`;
};
$('populationScale').addEventListener('input', updateScaleLabel);
$('debrisMultiplier').addEventListener('input', updateScaleLabel);
$('compareSustainability').addEventListener('click', runSustainabilityComparison);
$('showPopulation3d').addEventListener('change', runSustainabilityComparison);

makeReferenceOrbit();
refreshModifiedOrbit();
updateScaleLabel();
runSustainabilityComparison();

chartObserver = new ResizeObserver(() => {
  if (lastSustainabilityResult) drawSustainabilityChart(lastSustainabilityResult.baseline, lastSustainabilityResult.intervention);
});
chartObserver.observe($('sustainabilityChart'));

mountAiAnalyst($('labAiPanel'), {
  title: 'AI Orbital Lab Analyst',
  subtitle: 'GEMINI · SCENARIO & PHYSICS INTERPRETER',
  mode: 'sustainability',
  presets: [
    { label: 'Compare orbit delta', question: 'Explain how the modified orbit differs physically from the original orbit in period, periapsis, apoapsis, and inclination.', mode: 'lab' },
    { label: 'Interpret sustainability test', question: 'Interpret the latest synthetic sustainability comparison and clearly state the key model assumptions and limitations.', mode: 'sustainability' },
    { label: 'Explain Kessler feedback', question: 'Explain the general mechanism of the Kessler Syndrome using the altitude-band assumptions explored here, without predicting a real onset date.', mode: 'sustainability' }
  ],
  getContext: () => ({
    originalElements: {
      altitudeKm: 550,
      eccentricity: 0.02,
      inclinationDeg: 51.6,
      raanDeg: 42,
      periodMin: Number(originalPeriodMin.toFixed(2))
    },
    modifiedElements: {
      altitudeKm: Number($('altitude').value),
      eccentricity: Number($('eccentricity').value),
      inclinationDeg: Number($('inclination').value),
      raanDeg: Number($('raan').value)
    },
    sustainabilityComparison: lastSustainabilityResult
  })
});

let lastTick = performance.now();
const animate = (now) => {
  const dt = Math.min((now - lastTick) / 1000, 0.25);
  lastTick = now;
  if ($('animateMarkers').checked) {
    simElapsedSeconds += dt * 120; // 120x smooth visual orbit progression
  }
  const simDate = new Date(epoch.getTime() + simElapsedSeconds * 1000);
  if (scene && originalMarker && modifiedMarker) {
    const sO = propagateKepler(originalElements, simDate, epoch);
    const sM = propagateKepler(getElements(), simDate, epoch);
    if (sO) originalMarker.position.copy(scene.toSceneVector(sO.position));
    if (sM) modifiedMarker.position.copy(scene.toSceneVector(sM.position));
  }
  scene?.render(simDate);
  animationHandle = requestAnimationFrame(animate);
};
if (scene) animate(performance.now());
window.addEventListener('pagehide', () => {
  cancelAnimationFrame(animationHandle);
  chartObserver?.disconnect();
  scene?.dispose();
}, { once: true });
