import * as THREE from 'three';
import {
  DEG,
  EARTH_RADIUS_KM,
  formatKm,
  loadCatalog,
  makeDemoCatalog,
  orbitalPeriodSeconds,
  propagateObject,
  stateToElements,
  vectorMagnitude
} from './orbital-core.js';
import { createOrbitalScene } from './orbital-scene.js';

const $ = (id) => document.getElementById(id);
const canvas = $('visualiserCanvas');
let orbitalScene = null;
try {
  orbitalScene = createOrbitalScene(canvas);
  orbitalScene.addLayer('LEO', 2000, 0x54bfd7, false);
  orbitalScene.addLayer('MEO', 20200, 0x6a8cb3, false);
  orbitalScene.addLayer('GEO', 35786, 0xe7a35f, false);
} catch (error) {
  console.error('Unable to initialise Visualiser WebGL scene:', error);
  $('dataBadge').classList.add('demo');
  $('dataStatus').textContent = '3D VIEW UNAVAILABLE — WEBGL FAILED TO INITIALISE';
}

let objects = [];
let selectedObject = null;
let baseTime = new Date();
let timeOffsetMinutes = 0;
let playing = true;
const markers = new Map();
const orbitParents = new Map(['active', 'inactive', 'demonstration', 'debris'].map((category) => {
  const group = new THREE.Group();
  orbitalScene?.root.add(group);
  return [category, group];
}));
let catalogFetchedAt = null;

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

function makeDemonstrationObjects(demoObjects = makeDemoCatalog(baseTime).objects) {
  const generated = demoObjects.map((object, index) => ({ ...object, category: index < 2 ? 'inactive' : 'demonstration' }));
  const parent = generated[0];
  const parentState = parent ? propagateObject(parent, baseTime) : null;
  if (!parentState) return generated;
  const radius = vectorMagnitude(parentState.position);
  const radial = {
    x: parentState.position.x / radius,
    y: parentState.position.y / radius,
    z: parentState.position.z / radius
  };
  const angularMomentum = {
    x: parentState.position.y * parentState.velocity.z - parentState.position.z * parentState.velocity.y,
    y: parentState.position.z * parentState.velocity.x - parentState.position.x * parentState.velocity.z,
    z: parentState.position.x * parentState.velocity.y - parentState.position.y * parentState.velocity.x
  };
  const angularMomentumMagnitude = vectorMagnitude(angularMomentum);
  const normal = {
    x: angularMomentum.x / angularMomentumMagnitude,
    y: angularMomentum.y / angularMomentumMagnitude,
    z: angularMomentum.z / angularMomentumMagnitude
  };
  const alongTrack = {
    x: normal.y * radial.z - normal.z * radial.y,
    y: normal.z * radial.x - normal.x * radial.z,
    z: normal.x * radial.y - normal.y * radial.x
  };
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let index = 0; index < 18; index += 1) {
    const latitude = 1 - 2 * (index + 0.5) / 18;
    const angle = index * goldenAngle;
    const radialImpulse = Math.sqrt(1 - latitude * latitude) * Math.cos(angle);
    const alongImpulse = Math.sqrt(1 - latitude * latitude) * Math.sin(angle);
    const normalImpulse = latitude;
    const impulse = 0.012 + (index % 4) * 0.006;
    const elements = stateToElements({
      position: parentState.position,
      velocity: {
        x: parentState.velocity.x + impulse * (radial.x * radialImpulse + alongTrack.x * alongImpulse + normal.x * normalImpulse),
        y: parentState.velocity.y + impulse * (radial.y * radialImpulse + alongTrack.y * alongImpulse + normal.y * normalImpulse),
        z: parentState.velocity.z + impulse * (radial.z * radialImpulse + alongTrack.z * alongImpulse + normal.z * normalImpulse)
      }
    });
    if (!Number.isFinite(elements.a) || elements.e >= 1 ||
        elements.a * (1 - elements.e) <= EARTH_RADIUS_KM + 80) continue;
    generated.push({
      id: `DEMO-FRAG-${String(index + 1).padStart(3, '0')}`,
      name: `DEMO FRAGMENT ${String(index + 1).padStart(2, '0')}`,
      kind: 'kepler',
      category: 'debris',
      source: 'Synthetic fragment derived from the demonstration parent by an idealised Δv impulse; not a tracked object.',
      epoch: baseTime,
      elements
    });
  }
  return generated;
}

function categoryColor(category) {
  if (category === 'inactive') return 0xe9a45f;
  if (category === 'debris') return 0xb9c6d1;
  if (category === 'demonstration') return 0x8eabbd;
  return 0x69d7e8;
}

function makeOrbitPoints(object, count = 88) {
  const periodSeconds = object.kind === 'sgp4'
    ? (Math.PI * 2) / (object.satrec.no / 60)
    : orbitalPeriodSeconds(object.elements.a);
  const epoch = object.epoch || baseTime;
  const points = [];
  for (let index = 0; index <= count; index += 1) {
    const date = new Date(epoch.getTime() + periodSeconds * (index / count) * 1000);
    const state = propagateObject(object, date);
    if (state) points.push(state.position);
  }
  return points;
}

function selectObject(object) {
  selectedObject = object;
  $('selectedName').textContent = object.name;
  $('selectedClass').textContent = object.category === 'active'
    ? object.objectType || 'Live catalog object'
    : object.category === 'inactive'
      ? 'Defunct · demonstration'
      : object.category === 'debris'
        ? 'Synthetic fragment'
        : 'Hypothetical · two-body';
  $('selectedId').textContent = object.id;
  $('selectedEpoch').textContent = object.epoch
    ? `${object.epoch.toISOString().replace('T', ' ').slice(0, 16)} UTC`
    : '—';
  const mean = object.meanElements;
  $('selectedMeanMotion').textContent = mean && Number.isFinite(mean.meanMotionRevPerDay)
    ? `${mean.meanMotionRevPerDay.toFixed(5)} rev/day`
    : '—';
  $('selectedMeanElements').textContent = mean
    ? `e ${mean.eccentricity.toFixed(6)} · i ${mean.inclinationDeg.toFixed(3)}° · Ω ${mean.raanDeg.toFixed(3)}° · ω ${mean.argPericenterDeg.toFixed(3)}° · M ${mean.meanAnomalyDeg.toFixed(3)}°`
    : '—';
  $('selectedSource').textContent = object.category === 'active'
    ? `${object.source} · SGP4 TEME propagation.`
    : object.source || 'Synthetic two-body propagation.';
  if (object.category === 'active' && catalogFetchedAt) {
    $('selectedSource').textContent += ` Retrieved ${catalogFetchedAt.toLocaleString()}.`;
  }
  document.querySelectorAll('.object-option').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.objectId === object.id));
  });
  updateClock();
}

function updateScenePositions(date) {
  let selectedState = null;
  objects.forEach((object) => {
    const state = propagateObject(object, date);
    const marker = markers.get(object.id);
    if (marker && state && orbitalScene) {
      marker.position.copy(orbitalScene.toSceneVector(state.position));
    }
    if (selectedObject?.id === object.id) selectedState = state;
  });
  return selectedState;
}

function updateClock(date = new Date(baseTime.getTime() + timeOffsetMinutes * 60000), selectedState) {
  $('timeOffsetValue').textContent = `${timeOffsetMinutes > 0 ? '+' : ''}${timeOffsetMinutes.toFixed(0)} min`;
  $('timeReadout').textContent = date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  $('sceneClock').textContent = date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  if (selectedObject) {
    const state = selectedState === undefined ? updateScenePositions(date) : selectedState;
    if (state) {
      const altitude = vectorMagnitude(state.position) - EARTH_RADIUS_KM;
      $('selectedAltitude').textContent = formatKm(altitude);
      $('selectedSpeed').textContent = `${vectorMagnitude(state.velocity).toFixed(2)} km/s`;
      $('selectedPosition').textContent = `${state.position.x.toFixed(0)}, ${state.position.y.toFixed(0)}, ${state.position.z.toFixed(0)} km`;
      const elements = stateToElements(state);
      if (Number.isFinite(elements.a) && elements.a > 0) {
        $('selectedSemiMajorAxis').textContent = `${elements.a.toFixed(1)} km`;
        $('selectedEccentricity').textContent = elements.e.toFixed(5);
        $('selectedInclination').textContent = `${(elements.i / DEG).toFixed(2)}°`;
        $('selectedPeriod').textContent = `${(orbitalPeriodSeconds(elements.a) / 3600).toFixed(2)} h`;
      } else {
        $('selectedSemiMajorAxis').textContent = '—';
        $('selectedEccentricity').textContent = '—';
        $('selectedInclination').textContent = '—';
        $('selectedPeriod').textContent = '—';
      }
    } else {
      $('selectedAltitude').textContent = 'Propagation unavailable';
      $('selectedSpeed').textContent = '—';
      $('selectedPosition').textContent = '—';
      $('selectedSemiMajorAxis').textContent = '—';
      $('selectedEccentricity').textContent = '—';
      $('selectedInclination').textContent = '—';
      $('selectedPeriod').textContent = '—';
    }
  }
}

function updateVisibility() {
  const visibility = {
    active: $('showActive').checked,
    inactive: $('showInactive').checked,
    demonstration: $('showDemonstration').checked,
    debris: $('showDebris').checked
  };
  objects.forEach((object) => {
    const marker = markers.get(object.id);
    if (marker) marker.visible = Boolean(visibility[object.category]);
  });
  const showOrbits = $('showOrbits').checked;
  orbitParents.forEach((group, category) => {
    group.visible = showOrbits && Boolean(visibility[category]);
  });
}

function renderObjectList() {
  const list = $('objectList');
  list.replaceChildren();
  objects.forEach((object) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'object-option';
    button.dataset.objectId = object.id;
    button.dataset.kind = object.category;
    button.textContent = object.name;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => selectObject(object));
    list.append(button);
  });
  $('objectCount').textContent = `${objects.length} OBJECTS`;
  if (objects[0]) selectObject(objects[0]);
}

async function initialise() {
  let previousTick = performance.now();
  let lastUiUpdate = previousTick;
  let animationHandle = 0;
  const animate = (now) => {
    const elapsedSeconds = Math.min((now - previousTick) / 1000, 0.25);
    previousTick = now;
    if (playing && objects.length) {
      timeOffsetMinutes = Math.min(180, timeOffsetMinutes + Number($('timeRate').value) * elapsedSeconds / 60);
    }
    const simulationDate = new Date(baseTime.getTime() + timeOffsetMinutes * 60000);
    const selectedState = objects.length ? updateScenePositions(simulationDate) : null;
    if (objects.length && now - lastUiUpdate >= 250) {
      $('timeOffset').value = String(Math.round(timeOffsetMinutes));
      updateClock(simulationDate, selectedState);
      lastUiUpdate = now;
      if (timeOffsetMinutes >= 180 && playing) {
        playing = false;
        $('timePlay').textContent = '▶ RESUME';
      }
    }
    orbitalScene?.render(simulationDate);
    animationHandle = requestAnimationFrame(animate);
  };
  if (orbitalScene) animate(performance.now());
  window.addEventListener('pagehide', () => {
    cancelAnimationFrame(animationHandle);
    orbitalScene?.dispose();
  }, { once: true });

  const catalog = await loadCatalog();
  baseTime = catalog.fetchedAt || new Date();
  catalogFetchedAt = catalog.fetchedAt;
  if (catalog.source === 'live') {
    objects = catalog.objects.map((object) => ({ ...object, category: 'active' }));
    objects.push(...makeDemonstrationObjects());
    if (orbitalScene) {
      $('dataStatus').textContent = `LIVE CELESTRAK ${catalog.format} · ${catalog.objects.length} STATION OBJECTS · FETCHED ${catalog.fetchedAt.toISOString().slice(0, 16)}Z${catalog.warning ? ' · FEED WARNING' : ''}`;
    }
  } else {
    objects = makeDemonstrationObjects(catalog.objects);
    $('dataBadge').classList.add('demo');
    if (orbitalScene) {
      $('dataStatus').textContent = 'DEMONSTRATION DATA · LIVE FEED UNAVAILABLE';
    }
    $('selectedSource').textContent = catalog.warning;
  }

  if (orbitalScene) {
    for (const object of objects) {
      const marker = orbitalScene.addMarker(object, categoryColor(object.category), object.category === 'debris' ? 0.72 : 1);
      markers.set(object.id, marker);
      const orbitParent = orbitParents.get(object.category) || orbitParents.get('demonstration');
      orbitalScene.addOrbitLine(
        makeOrbitPoints(object),
        categoryColor(object.category),
        object.category === 'active' ? 0.36 : 0.24,
        orbitParent,
        true
      );
    }
    orbitalScene.onSelect((object) => selectObject(object));
  }

  if (catalog.warning) $('dataStatus').title = catalog.warning;
  renderObjectList();
  $('timeOffset').addEventListener('input', (event) => {
    timeOffsetMinutes = Number(event.target.value);
    updateClock();
  });
  $('resetTime').addEventListener('click', () => {
    timeOffsetMinutes = 0;
    $('timeOffset').value = '0';
    playing = true;
    $('timePlay').textContent = 'Ⅱ PAUSE';
    updateClock();
  });
  $('timePlay').addEventListener('click', () => {
    playing = !playing;
    $('timePlay').textContent = playing ? 'Ⅱ PAUSE' : '▶ RESUME';
  });
  ['showActive', 'showInactive', 'showDemonstration', 'showDebris', 'showOrbits']
    .forEach((id) => $(id).addEventListener('change', updateVisibility));
  $('resetCamera').addEventListener('click', () => orbitalScene?.resetCamera());
  document.querySelectorAll('[data-layer]').forEach((input) => {
    input.addEventListener('change', () => {
      const layer = orbitalScene?.layers.get(input.dataset.layer);
      if (layer) layer.visible = input.checked;
    });
  });
  updateVisibility();
}

initialise();
