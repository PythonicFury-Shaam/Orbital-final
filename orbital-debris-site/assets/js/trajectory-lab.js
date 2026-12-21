import * as THREE from 'three';
import { EARTH_MU_KM3_S2, EARTH_RADIUS_KM, DEG, propagateKepler, stateToElements } from './orbital-core.js';
import { createOrbitalScene } from './orbital-scene.js';

const $ = (id) => document.getElementById(id);
let scene = null;
const originalGroup = new THREE.Group();
const modifiedGroup = new THREE.Group();
const scenarioGroup = new THREE.Group();
try {
  scene = createOrbitalScene($('labCanvas'));
  scene.addLayer('LEO', 2000, 0x54bfd7);
  scene.root.add(originalGroup, modifiedGroup, scenarioGroup);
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
  meanAnomaly: 0.3
};
let animationHandle = 0;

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

function orbitPoints(elements, count = 220) {
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const phasedElements = {
      ...elements,
      meanAnomaly: elements.meanAnomaly + (Math.PI * 2 * index) / count
    };
    const state = propagateKepler(phasedElements, epoch, epoch);
    if (state) points.push(state.position);
  }
  return points;
}

function makeReferenceOrbit() {
  if (!scene) return;
  scene.addOrbitLine(orbitPoints(originalElements), 0x61d7e8, 0.82, originalGroup, true);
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
  if (scene) scene.addOrbitLine(orbitPoints(elements), 0xe9a15f, 0.9, modifiedGroup, true);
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
    $('fragmentStatus').textContent = 'This parameter set cannot be propagated. Adjust the orbit before running a scenario.';
    return;
  }
  const count = Number($('fragmentCount').value);
  const impulse = Number($('fragmentImpulse').value);
  const random = pseudoRandom(81031);
  const timeOffsets = Array.from({ length: 25 }, (_, index) => index * 50);
  let created = 0;

  for (let index = 0; index < count; index += 1) {
    let dx = random() * 2 - 1;
    let dy = random() * 2 - 1;
    let dz = random() * 2 - 1;
    const length = Math.hypot(dx, dy, dz) || 1;
    dx /= length;
    dy /= length;
    dz /= length;
    const perturbedState = {
      position: initialState.position,
      velocity: {
        x: initialState.velocity.x + dx * impulse,
        y: initialState.velocity.y + dy * impulse,
        z: initialState.velocity.z + dz * impulse
      }
    };
    const fragmentElements = stateToElements(perturbedState);
    if (!Number.isFinite(fragmentElements.a) || fragmentElements.e >= 1 ||
        fragmentElements.a * (1 - fragmentElements.e) <= EARTH_RADIUS_KM) continue;

    const trail = timeOffsets.map((seconds) => {
      const state = propagateKepler(fragmentElements, new Date(epoch.getTime() + seconds * 1000), epoch);
      return state?.position;
    }).filter(Boolean);
    if (trail.length < 2) continue;
    if (scene) {
      scene.addOrbitLine(trail, index % 4 === 0 ? 0xf2a361 : 0x9caab5, 0.42, scenarioGroup);
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 8, 8),
        new THREE.MeshBasicMaterial({ color: index % 4 === 0 ? 0xf2a361 : 0xc3ced8 })
      );
      marker.position.copy(scene.toSceneVector(trail[trail.length - 1]));
      scenarioGroup.add(marker);
    }
    created += 1;
  }

  $('fragmentStatus').textContent =
    `${created} of ${count} synthetic fragments propagated for 20 min after idealised Δv impulses of ${impulse.toFixed(2)} km/s. No impact physics or collision probability is modelled.`;
}

function makeSustainabilityPopulation(scale) {
  const count = Math.round(24 * scale);
  const random = pseudoRandom(4312026);
  const population = Array.from({ length: count }, (_, index) => {
    const band = index % 12;
    const altitudeKm = band < 9
      ? 450 + random() * 1350
      : band < 11
        ? 8000 + random() * 22000
        : 35786 + random() * 500;
    const eccentricity = band < 9
      ? 0.001 + random() * 0.01
      : band < 11
        ? 0.001 + random() * 0.02
        : 0.0001 + random() * 0.002;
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
  if (population.length > 1) {
    population[1].elements = {
      ...population[0].elements,
      meanAnomaly: (population[0].elements.meanAnomaly + 0.0001) % (Math.PI * 2)
    };
  }
  return population;
}

function isValidScenarioOrbit(elements) {
  return Number.isFinite(elements.a) && Number.isFinite(elements.e) &&
    elements.e >= 0 && elements.e < 1 &&
    elements.a * (1 - elements.e) > EARTH_RADIUS_KM;
}

function applySustainabilityScenario(population, scenario) {
  const objects = population.map((object) => ({
    ...object,
    elements: { ...object.elements }
  }));
  if (scenario === 'removal') {
    const remaining = objects.filter((_, index) => index % 4 !== 0);
    return {
      objects: remaining,
      description: `Removed ${objects.length - remaining.length} of ${objects.length} synthetic objects (25% by deterministic ID selection).`
    };
  }
  if (scenario === 'avoidance' || scenario === 'disposal') {
    const target = objects.find((object) => object.elements.a - EARTH_RADIUS_KM < 2000);
    const initialState = target && propagateKepler(target.elements, epoch, epoch);
    if (!target || !initialState) throw new Error('The selected synthetic target could not be propagated.');

    const position = initialState.position;
    const velocity = initialState.velocity;
    const radius = Math.hypot(position.x, position.y, position.z);
    const angularMomentum = {
      x: position.y * velocity.z - position.z * velocity.y,
      y: position.z * velocity.x - position.x * velocity.z,
      z: position.x * velocity.y - position.y * velocity.x
    };
    const angularMomentumMagnitude = Math.hypot(angularMomentum.x, angularMomentum.y, angularMomentum.z);
    if (!angularMomentumMagnitude || !radius) throw new Error('The selected synthetic target has an invalid state vector.');

    let modifiedVelocity;
    if (scenario === 'avoidance') {
      const maneuverKmS = 0.01;
      modifiedVelocity = {
        x: velocity.x + angularMomentum.x / angularMomentumMagnitude * maneuverKmS,
        y: velocity.y + angularMomentum.y / angularMomentumMagnitude * maneuverKmS,
        z: velocity.z + angularMomentum.z / angularMomentumMagnitude * maneuverKmS
      };
    } else {
      const perigeeRadius = EARTH_RADIUS_KM + 300;
      if (radius <= perigeeRadius) throw new Error('The disposal target is already below the selected 300 km perigee.');
      const semiMajorAxis = (radius + perigeeRadius) / 2;
      const apogeeSpeed = Math.sqrt(EARTH_MU_KM3_S2 * (2 / radius - 1 / semiMajorAxis));
      const angularMomentumUnit = {
        x: angularMomentum.x / angularMomentumMagnitude,
        y: angularMomentum.y / angularMomentumMagnitude,
        z: angularMomentum.z / angularMomentumMagnitude
      };
      const radialUnit = { x: position.x / radius, y: position.y / radius, z: position.z / radius };
      const alongTrack = {
        x: angularMomentumUnit.y * radialUnit.z - angularMomentumUnit.z * radialUnit.y,
        y: angularMomentumUnit.z * radialUnit.x - angularMomentumUnit.x * radialUnit.z,
        z: angularMomentumUnit.x * radialUnit.y - angularMomentumUnit.y * radialUnit.x
      };
      modifiedVelocity = {
        x: alongTrack.x * apogeeSpeed,
        y: alongTrack.y * apogeeSpeed,
        z: alongTrack.z * apogeeSpeed
      };
    }

    const modifiedElements = stateToElements({ position, velocity: modifiedVelocity });
    if (!isValidScenarioOrbit(modifiedElements)) throw new Error('The scenario maneuver produced an invalid bound orbit.');
    target.elements = modifiedElements;
    const deltaV = Math.hypot(
      modifiedVelocity.x - velocity.x,
      modifiedVelocity.y - velocity.y,
      modifiedVelocity.z - velocity.z
    );
    return {
      objects,
      description: scenario === 'avoidance'
        ? `Applied an unoptimized ${(deltaV * 1000).toFixed(1)} m/s cross-track impulse to ${target.id}; this does not guarantee reduced encounter risk.`
        : `Applied a ${(deltaV * 1000).toFixed(1)} m/s impulsive transfer to ${target.id}, setting a 300 km perigee; decay and re-entry are not modelled.`
    };
  }
  return { objects, description: 'No intervention; the same synthetic population is propagated in both cases.' };
}

function summarizeSustainabilityPopulation(objects) {
  const summary = { total: objects.length, meanAltitudeKm: 0, leo: 0, meo: 0, geo: 0 };
  objects.forEach((object) => {
    const altitudeKm = object.elements.a - EARTH_RADIUS_KM;
    summary.meanAltitudeKm += altitudeKm;
    if (altitudeKm < 2000) summary.leo += 1;
    else if (altitudeKm < 35786) summary.meo += 1;
    else summary.geo += 1;
  });
  if (summary.total) summary.meanAltitudeKm /= summary.total;
  return summary;
}

function screenSustainabilityPopulation(objects) {
  const divisions = 24;
  const stepSeconds = 300;
  const samples = objects.map((object) => Array.from({ length: divisions + 1 }, (_, index) => {
    const maneuverLeadSeconds = 30 * 60;
    const date = new Date(epoch.getTime() + (maneuverLeadSeconds + index * stepSeconds) * 1000);
    return propagateKepler(object.elements, date, epoch)?.position || null;
  }));
  let closePairs = 0;
  let minimumSeparationKm = Infinity;

  for (let left = 0; left < samples.length; left += 1) {
    for (let right = left + 1; right < samples.length; right += 1) {
      let pairMinimumKm = Infinity;
      for (let index = 0; index <= divisions; index += 1) {
        const a = samples[left][index];
        const b = samples[right][index];
        if (!a || !b) continue;
        const separationKm = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        pairMinimumKm = Math.min(pairMinimumKm, separationKm);
      }
      if (pairMinimumKm < 10) closePairs += 1;
      minimumSeparationKm = Math.min(minimumSeparationKm, pairMinimumKm);
    }
  }
  return { closePairs, minimumSeparationKm };
}

function renderSustainabilityComparison(baselineObjects, scenarioObjects) {
  const baselinePopulation = summarizeSustainabilityPopulation(baselineObjects);
  const scenarioPopulation = summarizeSustainabilityPopulation(scenarioObjects);
  const baselineScreen = screenSustainabilityPopulation(baselineObjects);
  const scenarioScreen = screenSustainabilityPopulation(scenarioObjects);
  const rows = [
    ['Synthetic object count', baselinePopulation.total, scenarioPopulation.total],
    ['LEO · a − R < 2,000 km', baselinePopulation.leo, scenarioPopulation.leo],
    ['MEO · 2,000–35,786 km', baselinePopulation.meo, scenarioPopulation.meo],
    ['GEO+ · a − R ≥ 35,786 km', baselinePopulation.geo, scenarioPopulation.geo],
    ['Mean semi-major-axis altitude', `${baselinePopulation.meanAltitudeKm.toFixed(1)} km`, `${scenarioPopulation.meanAltitudeKm.toFixed(1)} km`],
    ['Sampled pair windows < 10 km', baselineScreen.closePairs, scenarioScreen.closePairs],
    [
      'Minimum sampled separation',
      Number.isFinite(baselineScreen.minimumSeparationKm) ? `${baselineScreen.minimumSeparationKm.toFixed(1)} km` : '—',
      Number.isFinite(scenarioScreen.minimumSeparationKm) ? `${scenarioScreen.minimumSeparationKm.toFixed(1)} km` : '—'
    ]
  ];
  const tableBody = $('sustainabilityRows');
  tableBody.replaceChildren();
  rows.forEach(([label, baseline, scenario]) => {
    const row = document.createElement('tr');
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = label;
    row.append(heading);
    [baseline, scenario].forEach((value) => {
      const cell = document.createElement('td');
      cell.textContent = String(value);
      row.append(cell);
    });
    tableBody.append(row);
  });
}

async function runSustainabilityComparison() {
  const button = $('compareSustainability');
  const status = $('sustainabilityStatus');
  button.disabled = true;
  status.classList.remove('analysis-message', 'error');
  status.textContent = 'Propagating the synthetic population across a two-hour window after the 30-minute maneuver lead…';
  await new Promise((resolve) => requestAnimationFrame(resolve));
  try {
    const scale = Number($('populationScale').value);
    const baseline = makeSustainabilityPopulation(scale);
    const scenario = applySustainabilityScenario(baseline, $('sustainabilityScenario').value);
    renderSustainabilityComparison(baseline, scenario.objects);
    $('sustainabilityAssumptions').textContent = scenario.description;
    status.textContent = `Compared ${baseline.length} deterministic synthetic objects at ${scale.toFixed(2)}× population scale; epoch ${epoch.toISOString()} UTC.`;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown scenario calculation error.';
    status.textContent = `Scenario comparison failed: ${message}`;
    status.classList.add('error');
    console.error('Sustainability scenario comparison failed:', error);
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
  $('fragmentStatus').textContent = 'No scenario running. Each particle uses an idealised velocity impulse followed by two-body propagation.';
  refreshModifiedOrbit();
}

function handleOrbitChange() {
  clearGroup(scenarioGroup);
  $('fragmentStatus').textContent = 'Orbit parameters changed; the previous fragmentation experiment was cleared.';
  refreshModifiedOrbit();
}

$('altitude').addEventListener('input', handleOrbitChange);
$('inclination').addEventListener('input', handleOrbitChange);
$('raan').addEventListener('input', handleOrbitChange);
$('meanAnomaly').addEventListener('input', handleOrbitChange);
$('eccentricity').addEventListener('input', handleOrbitChange);
$('fragmentCount').addEventListener('input', () => { $('fragmentCountValue').textContent = $('fragmentCount').value; });
$('fragmentImpulse').addEventListener('input', () => { $('fragmentImpulseValue').textContent = `${Number($('fragmentImpulse').value).toFixed(2)} km/s`; });
$('runFragmentation').addEventListener('click', runFragmentation);
$('resetLab').addEventListener('click', resetLab);
$('populationScale').addEventListener('input', () => {
  const scale = Number($('populationScale').value);
  $('populationScaleValue').textContent = `${scale.toFixed(2)}× · ${Math.round(24 * scale)} objects`;
});
$('compareSustainability').addEventListener('click', runSustainabilityComparison);

makeReferenceOrbit();
refreshModifiedOrbit();
requestAnimationFrame(runSustainabilityComparison);
const animate = () => {
  scene?.render();
  animationHandle = requestAnimationFrame(animate);
};
if (scene) animate();
window.addEventListener('pagehide', () => {
  cancelAnimationFrame(animationHandle);
  scene?.dispose();
}, { once: true });
