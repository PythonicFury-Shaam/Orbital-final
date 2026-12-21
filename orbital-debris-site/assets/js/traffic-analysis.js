import * as THREE from 'three';
import {
  EARTH_RADIUS_KM,
  closestApproach,
  formatCatalogTimestamp,
  formatEci,
  formatKm,
  formatKmS,
  loadFullCatalogue,
  loadSocrates,
  propagateObject,
  stateDistanceKm,
  stateToElements
} from './orbital-core.js';
import { createOrbitalScene } from './orbital-scene.js';
import { mountAiAnalyst } from './ai-analyst.js';

const $ = (id) => document.getElementById(id);
let scene = null;
const trajectoryGroup = new THREE.Group();
const fragmentGroup = new THREE.Group();
try {
  scene = createOrbitalScene($('analysisCanvas'));
  scene.root.add(trajectoryGroup, fragmentGroup);
} catch (error) {
  console.error('Unable to initialise Traffic Analysis WebGL scene:', error);
  $('analysisMessage').textContent = '3D view unavailable — WebGL could not be initialised.';
  $('analysisMessage').classList.add('error');
}

const chartCanvas = $('separationChart');
const chartContext = chartCanvas.getContext('2d');
let objects = [];
let objectById = new Map();
let summaryData = null;
let socratesData = null;
let analysis = null;
let analysisDurationSeconds = 0;
let chartObserver;
let animationHandle = 0;
let lastPairObjects = [null, null];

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

function drawBarChart(canvasId, items, { labelKey = 'label', color = '#61d5e8', horizontal = false } = {}) {
  const canvas = $(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(bounds.width * dpr);
  canvas.height = Math.round(bounds.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, bounds.width, bounds.height);

  if (!Array.isArray(items) || !items.length) {
    ctx.fillStyle = '#73889c';
    ctx.font = '10px "DM Mono", monospace';
    ctx.fillText('No catalogue data available', 16, bounds.height / 2);
    return;
  }

  const maxVal = Math.max(...items.map((it) => it.count || 0), 1);
  ctx.font = '8px "DM Mono", monospace';

  if (horizontal) {
    const pad = { left: 96, right: 48, top: 8, bottom: 8 };
    const w = Math.max(bounds.width - pad.left - pad.right, 20);
    const rowH = (bounds.height - pad.top - pad.bottom) / items.length;
    items.forEach((it, idx) => {
      const y = pad.top + idx * rowH;
      const barH = Math.max(rowH * 0.56, 4);
      const barW = (it.count / maxVal) * w;
      ctx.fillStyle = '#9bb0c2';
      ctx.textAlign = 'right';
      const label = String(it[labelKey] || it.name || '').slice(0, 14);
      ctx.fillText(label, pad.left - 8, y + barH * 0.78 + 2);
      ctx.fillStyle = 'rgba(130,160,185,0.1)';
      ctx.fillRect(pad.left, y + 2, w, barH);
      ctx.fillStyle = color;
      ctx.fillRect(pad.left, y + 2, barW, barH);
      ctx.fillStyle = '#d7e4ee';
      ctx.textAlign = 'left';
      ctx.fillText(it.count.toLocaleString(), pad.left + barW + 6, y + barH * 0.78 + 2);
    });
  } else {
    const pad = { left: 42, right: 12, top: 14, bottom: 34 };
    const w = Math.max(bounds.width - pad.left - pad.right, 20);
    const h = Math.max(bounds.height - pad.top - pad.bottom, 20);

    ctx.strokeStyle = 'rgba(170,195,216,0.12)';
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#758b9e';
    for (let t = 0; t <= 3; t += 1) {
      const y = pad.top + (h * t) / 3;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(bounds.width - pad.right, y);
      ctx.stroke();
      ctx.fillText(Math.round(maxVal * (1 - t / 3)).toLocaleString(), pad.left - 6, y + 3);
    }

    const slotW = w / items.length;
    const barW = Math.max(slotW * 0.62, 6);
    ctx.textAlign = 'center';
    items.forEach((it, idx) => {
      const x = pad.left + idx * slotW + (slotW - barW) / 2;
      const barH = (it.count / maxVal) * h;
      const y = pad.top + h - barH;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, barW, barH);
      ctx.fillStyle = '#92a8bc';
      const label = String(it[labelKey] || it.name || '').replace(' km', '');
      ctx.fillText(label.length > 9 ? label.slice(0, 8) : label, x + barW / 2, bounds.height - 14);
    });
  }
}

function renderIntelligenceCharts() {
  if (!summaryData) return;
  $('kpiTotal').textContent = (summaryData.totalObjects ?? 0).toLocaleString();
  $('kpiSource').textContent = summaryData.source === 'keeptrack' ? 'KeepTrack API V4' : (summaryData.sourceLabel || 'Fallback');
  $('kpiPayloads').textContent = (summaryData.objectTypes?.PAYLOAD || 0).toLocaleString();
  const starlink = summaryData.constellations?.find((c) => c.name === 'Starlink')?.count ?? 0;
  $('kpiStarlink').textContent = `Starlink: ${starlink.toLocaleString()}`;
  $('kpiRockets').textContent = (summaryData.objectTypes?.['ROCKET BODY'] || 0).toLocaleString();
  $('kpiDebris').textContent = (summaryData.objectTypes?.DEBRIS || 0).toLocaleString();
  $('kpiReportedDebris').textContent = summaryData.reportedDebrisCount
    ? `KeepTrack metric: ${summaryData.reportedDebrisCount.toLocaleString()}`
    : 'Tracked debris entries';
  $('kpiStale').textContent = (summaryData.staleTleCount ?? 0).toLocaleString();
  $('kpiMeanAge').textContent = summaryData.meanTleAgeHours !== null && summaryData.meanTleAgeHours !== undefined
    ? `Mean age: ${(summaryData.meanTleAgeHours / 24).toFixed(1)} days`
    : 'Mean age: —';

  drawBarChart('chartLeoShells', summaryData.leoShellDistribution || [], { labelKey: 'label', color: '#58cfe2' });
  drawBarChart('chartInclination', summaryData.inclinationDistribution || [], { labelKey: 'label', color: '#7ea8e8' });
  drawBarChart('chartConstellations', (summaryData.constellations || []).slice(0, 8), { labelKey: 'name', color: '#7fe3a8', horizontal: true });
  drawBarChart('chartDebrisCountries', (summaryData.debrisCountries || []).slice(0, 8), { labelKey: 'name', color: '#f29f58', horizontal: true });
}

function renderSocratesTable(data) {
  socratesData = data;
  const tbody = $('socratesRows');
  tbody.replaceChildren();
  const events = Array.isArray(data?.events) ? data.events : [];
  if (!events.length) {
    $('socratesStatus').textContent = 'UNAVAILABLE';
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 8;
    td.style.color = '#d9a473';
    td.textContent = data?.warning || 'No SOCRATES conjunction records returned.';
    tr.append(td);
    tbody.append(tr);
    return;
  }

  $('socratesStatus').textContent = `${events.length} EVENTS · ${formatCatalogTimestamp(data.fetchedAt)}`;
  events.forEach((ev) => {
    const tr = document.createElement('tr');
    const id1 = String(ev.SAT1 ?? '').trim();
    const id2 = String(ev.SAT2 ?? '').trim();
    const canLoad = objectById.has(id1) && objectById.has(id2);
    const maxProb = Number(ev.MAX_PROB);
    const probText = Number.isFinite(maxProb) ? maxProb.toExponential(2) : '—';
    const cells = [
      `${ev.SAT1_NAME || 'UNKNOWN'} (${id1})`,
      `${ev.SAT2_NAME || 'UNKNOWN'} (${id2})`,
      ev.TOCA ? String(ev.TOCA).slice(0, 19).replace('T', ' ') : '—',
      Number.isFinite(Number(ev.MIN_RNG)) ? `${Number(ev.MIN_RNG).toFixed(2)} km` : '—',
      Number.isFinite(Number(ev.REL_SPEED)) ? `${Number(ev.REL_SPEED).toFixed(2)} km/s` : '—',
      probText,
      `${ev.SAT1_AGE_OF_TLE ?? '—'}d / ${ev.SAT2_AGE_OF_TLE ?? '—'}d`
    ];
    cells.forEach((text) => {
      const td = document.createElement('td');
      td.textContent = text;
      tr.append(td);
    });
    const actionTd = document.createElement('td');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'socrates-load-btn';
    btn.textContent = canLoad ? 'LOAD IN 3D' : 'NOT IN FEED';
    btn.disabled = !canLoad;
    btn.addEventListener('click', () => {
      if (!canLoad) return;
      $('searchA').value = id1;
      $('searchB').value = id2;
      fillObjectSelect($('objectA'), id1, id1);
      fillObjectSelect($('objectB'), id2, id2);
      if (ev.TOCA) {
        const tca = new Date(ev.TOCA);
        if (Number.isFinite(tca.getTime())) {
          const start = new Date(tca.getTime() - 2 * 3600 * 1000);
          $('analysisStart').value = start.toISOString().slice(0, 16);
          $('analysisHours').value = '6';
        }
      }
      calculate();
      $('analysisMessage').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    actionTd.append(btn);
    tr.append(actionTd);
    tbody.append(tr);
  });
}

function fillObjectSelect(select, selectedId, query = '') {
  const q = String(query || '').trim().toUpperCase();
  const matches = [];
  if (selectedId && objectById.has(selectedId)) {
    matches.push(objectById.get(selectedId));
  }
  for (let i = 0; i < objects.length && matches.length < 80; i += 1) {
    const obj = objects[i];
    if (selectedId && obj.id === selectedId) continue;
    if (q) {
      const hay = `${obj.id} ${obj.name} ${obj.constellation}`.toUpperCase();
      if (!hay.includes(q)) continue;
    }
    matches.push(obj);
  }
  select.replaceChildren();
  matches.forEach((object) => {
    const option = document.createElement('option');
    option.value = object.id;
    option.textContent = `${object.name} (${object.id})`;
    select.append(option);
  });
  if (selectedId && matches.some((o) => o.id === selectedId)) select.value = selectedId;
  select.disabled = matches.length < 1;
}

function selectedObjects() {
  return [
    objectById.get($('objectA').value),
    objectById.get($('objectB').value)
  ];
}

function tracksAreIndistinguishable(objectA, objectB, start) {
  if (objectA.kind !== 'sgp4' || objectB.kind !== 'sgp4') return false;
  return [start, new Date(start.getTime() + 3600 * 1000)].every((date) => {
    const stateA = propagateObject(objectA, date);
    const stateB = propagateObject(objectB, date);
    if (!stateA || !stateB) return false;
    const relativeSpeed = Math.hypot(
      stateA.velocity.x - stateB.velocity.x,
      stateA.velocity.y - stateB.velocity.y,
      stateA.velocity.z - stateB.velocity.z
    );
    return stateDistanceKm(stateA.position, stateB.position) < 1e-6 && relativeSpeed < 1e-9;
  });
}

function clearSceneGroup(group = trajectoryGroup) {
  for (const child of [...group.children]) {
    group.remove(child);
    child.geometry?.dispose();
    child.material?.dispose();
  }
}

function clearAnalysisReadouts() {
  analysis = null;
  clearSceneGroup();
  clearSceneGroup(fragmentGroup);
  $('hypotheticalCollision').disabled = true;
  $('clearCollision').disabled = true;
  $('collisionStatus').textContent = 'Calculate closest approach for a selected pair to enable this hypothetical scenario.';
  chartContext.clearRect(0, 0, chartCanvas.width, chartCanvas.height);
  $('minimumSeparation').textContent = '—';
  $('closestTime').textContent = 'No valid result for this pair';
  $('relativeSpeed').textContent = '—';
  $('propagationModel').textContent = '—';
  $('sampleSummary').textContent = 'No samples';
  $('sampleIndex').disabled = true;
  $('sampleSeparation').textContent = '—';
  $('positionA').textContent = '—';
  $('positionB').textContent = '—';
  $('sampleRelativeSpeed').textContent = '—';
}

function renderTrajectory() {
  if (!analysis || !scene) return;
  clearSceneGroup();
  const positionsA = analysis.series.map((sample) => sample.stateA.position);
  const positionsB = analysis.series.map((sample) => sample.stateB.position);
  scene.addOrbitLine(positionsA, 0x65d6e8, 0.9, trajectoryGroup);
  scene.addOrbitLine(positionsB, 0xe7a15f, 0.9, trajectoryGroup);
  scene.addOrbitalPlane(positionsA.slice(0, Math.min(positionsA.length, 90)), 0x65d6e8, 0.065, trajectoryGroup);
  scene.addOrbitalPlane(positionsB.slice(0, Math.min(positionsB.length, 90)), 0xe7a15f, 0.065, trajectoryGroup);

  const closestA = scene.toSceneVector(analysis.closest.stateA.position);
  const closestB = scene.toSceneVector(analysis.closest.stateB.position);
  const markerA = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 14, 12),
    new THREE.MeshBasicMaterial({ color: 0x69d8e9 })
  );
  const markerB = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 14, 12),
    new THREE.MeshBasicMaterial({ color: 0xe9a15d })
  );
  markerA.position.copy(closestA);
  markerB.position.copy(closestB);
  trajectoryGroup.add(markerA, markerB);
  const connector = new THREE.BufferGeometry().setFromPoints([closestA, closestB]);
  const line = new THREE.Line(connector, new THREE.LineDashedMaterial({
    color: 0xf2eee1,
    dashSize: 0.07,
    gapSize: 0.05,
    transparent: true,
    opacity: 0.85
  }));
  line.computeLineDistances();
  trajectoryGroup.add(line);
}

function drawChart() {
  if (!analysis) return;
  const bounds = chartCanvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  chartCanvas.width = Math.round(bounds.width * pixelRatio);
  chartCanvas.height = Math.round(bounds.height * pixelRatio);
  chartContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  chartContext.clearRect(0, 0, bounds.width, bounds.height);

  const pad = { left: 49, right: 14, top: 16, bottom: 30 };
  const plotWidth = bounds.width - pad.left - pad.right;
  const plotHeight = bounds.height - pad.top - pad.bottom;
  const maxDistance = Math.max(...analysis.series.map((item) => item.separationKm), 1);
  const yMax = Math.ceil(maxDistance / 100) * 100 || 1;
  const pointX = (index) => pad.left + (index / Math.max(analysis.series.length - 1, 1)) * plotWidth;
  const pointY = (distance) => pad.top + (1 - distance / yMax) * plotHeight;

  chartContext.font = '8px "DM Mono", monospace';
  chartContext.fillStyle = '#8193a5';
  chartContext.strokeStyle = 'rgba(170,195,216,.15)';
  chartContext.lineWidth = 1;
  for (let tick = 0; tick <= 4; tick += 1) {
    const y = pad.top + (plotHeight * tick) / 4;
    chartContext.beginPath();
    chartContext.moveTo(pad.left, y);
    chartContext.lineTo(bounds.width - pad.right, y);
    chartContext.stroke();
    chartContext.fillText(`${Math.round(yMax * (1 - tick / 4)).toLocaleString()}`, 4, y + 3);
  }
  chartContext.fillText('0 h', pad.left, bounds.height - 8);
  chartContext.fillText(`${(analysisDurationSeconds / 3600).toFixed(0)} h`, bounds.width - 35, bounds.height - 8);

  chartContext.beginPath();
  analysis.series.forEach((sample, index) => {
    const x = pointX(index);
    const y = pointY(sample.separationKm);
    if (index === 0) chartContext.moveTo(x, y);
    else chartContext.lineTo(x, y);
  });
  chartContext.strokeStyle = '#71d5e5';
  chartContext.lineWidth = 2;
  chartContext.stroke();

  let minimumIndex = 0;
  analysis.series.forEach((sample, index) => {
    if (sample.separationKm < analysis.series[minimumIndex].separationKm) minimumIndex = index;
  });
  const sliderIndex = Math.max(0, Math.min(Number($('sampleIndex').value), analysis.series.length - 1));
  const selected = analysis.series[sliderIndex];
  chartContext.beginPath();
  chartContext.moveTo(pointX(sliderIndex), pad.top);
  chartContext.lineTo(pointX(sliderIndex), pad.top + plotHeight);
  chartContext.strokeStyle = 'rgba(239,169,100,.8)';
  chartContext.stroke();
  chartContext.beginPath();
  chartContext.arc(pointX(minimumIndex), pointY(analysis.series[minimumIndex].separationKm), 4, 0, Math.PI * 2);
  chartContext.fillStyle = '#f1a662';
  chartContext.fill();
  $('sampleSeparation').textContent = formatKm(selected.separationKm);
}

function updateSample() {
  if (!analysis) return;
  const index = Math.max(0, Math.min(Number($('sampleIndex').value), analysis.series.length - 1));
  const sample = analysis.series[index];
  $('positionA').textContent = formatEci(sample.stateA.position);
  $('positionB').textContent = formatEci(sample.stateB.position);
  $('sampleRelativeSpeed').textContent = formatKmS(sample.relativeVelocityKmS);
  $('sampleSeparation').textContent = formatKm(sample.separationKm);
  drawChart();
}

function calculate() {
  const [objectA, objectB] = selectedObjects();
  if (!objectA || !objectB || objectA.id === objectB.id) {
    $('analysisMessage').textContent = 'Choose two different orbital objects to compare.';
    $('analysisMessage').classList.add('error');
    return;
  }
  const start = new Date(`${$('analysisStart').value}:00Z`);
  if (!Number.isFinite(start.getTime())) {
    $('analysisMessage').textContent = 'Enter a valid analysis start time in UTC.';
    $('analysisMessage').classList.add('error');
    return;
  }
  if (tracksAreIndistinguishable(objectA, objectB, start)) {
    clearAnalysisReadouts();
    $('analysisMessage').textContent = 'These SGP4 records produce indistinguishable propagated tracks. Choose two distinct objects.';
    $('analysisMessage').classList.add('error');
    return;
  }

  $('analyseButton').disabled = true;
  $('hypotheticalCollision').disabled = true;
  $('clearCollision').disabled = true;
  clearSceneGroup(fragmentGroup);
  $('analysisMessage').textContent = 'Propagating both objects across the selected interval…';
  $('analysisMessage').classList.remove('error', 'caution');

  requestAnimationFrame(() => {
    try {
      lastPairObjects = [objectA, objectB];
      analysisDurationSeconds = Number($('analysisHours').value) * 3600;
      analysis = closestApproach(objectA, objectB, start, analysisDurationSeconds, 240);
      const closest = analysis.closest;
      $('minimumSeparation').textContent = formatKm(closest.separationKm);
      $('closestTime').textContent = `${closest.date.toISOString().replace('T', ' ').slice(0, 19)} UTC · within selected window`;
      $('relativeSpeed').textContent = formatKmS(closest.relativeVelocityKmS);
      $('propagationModel').textContent = objectA.kind === 'sgp4' && objectB.kind === 'sgp4' ? 'SGP4 / GP ELEMENTS' : 'TWO-BODY DEMO';
      $('sampleSummary').textContent = `${analysis.series.length} propagated samples · refined local minimum`;
      $('sampleIndex').max = String(analysis.series.length - 1);
      $('sampleIndex').value = '0';
      $('sampleIndex').disabled = analysis.series.length < 2;
      const mayBeCoLocated = closest.separationKm < 1 && closest.relativeVelocityKmS < 0.01;
      $('analysisMessage').textContent = mayBeCoLocated
        ? 'Separation below 1 km with low relative speed; these records may represent co-orbital or docked components. Not a collision probability.'
        : `Analysis complete for ${objectA.name} and ${objectB.name}. Geometric separation only — no covariance or collision probability is computed locally.`;
      $('analysisMessage').classList.toggle('caution', mayBeCoLocated);
      $('hypotheticalCollision').disabled = false;
      $('collisionStatus').textContent = 'Optional: forces contact at Object A’s state at the calculated minimum with synthetic impulses.';
      renderTrajectory();
      updateSample();
    } catch (error) {
      $('analysisMessage').textContent = error instanceof Error ? error.message : 'The selected interval could not be propagated.';
      $('analysisMessage').classList.add('error');
    } finally {
      $('analyseButton').disabled = false;
    }
  });
}

function runHypotheticalCollision() {
  if (!analysis || !scene) return;
  clearSceneGroup(fragmentGroup);
  const { date, stateA, separationKm } = analysis.closest;
  const contactPosition = stateA.position;
  const contactVelocity = stateA.velocity;
  if (Math.hypot(contactPosition.x, contactPosition.y, contactPosition.z) <= EARTH_RADIUS_KM + 80) {
    $('collisionStatus').textContent = 'Contact position is within 80 km of Earth’s reference surface; no fragment trajectories generated.';
    $('clearCollision').disabled = true;
    return;
  }

  const [objectA, objectB] = lastPairObjects;
  const seed = [...`${objectA?.id}:${objectB?.id}`].reduce((v, ch) => (v * 31 + ch.charCodeAt(0)) >>> 0, 90210);
  let randomState = seed;
  const random = () => {
    randomState = (1664525 * randomState + 1013904223) >>> 0;
    return randomState / 4294967296;
  };
  const fragmentCount = 18;
  const fragmentLifetimeSeconds = 20 * 60;
  let generated = 0;
  for (let index = 0; index < fragmentCount; index += 1) {
    const dir = { x: random() * 2 - 1, y: random() * 2 - 1, z: random() * 2 - 1 };
    const mag = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const impulse = 0.01 + random() * 0.07;
    const elements = stateToElements({
      position: contactPosition,
      velocity: {
        x: contactVelocity.x + (dir.x / mag) * impulse,
        y: contactVelocity.y + (dir.y / mag) * impulse,
        z: contactVelocity.z + (dir.z / mag) * impulse
      }
    });
    if (!Number.isFinite(elements.a) || elements.e >= 1 || elements.a * (1 - elements.e) <= EARTH_RADIUS_KM + 80) continue;

    const trail = Array.from({ length: 21 }, (_, sIdx) => {
      const sampleDate = new Date(date.getTime() + (fragmentLifetimeSeconds * sIdx) / 20 * 1000);
      return propagateObject({ kind: 'kepler', elements, epoch: date }, sampleDate)?.position;
    }).filter(Boolean);
    if (trail.length < 2) continue;
    const color = index % 4 === 0 ? 0xf0a15e : 0xb9c7d2;
    scene.addOrbitLine(trail, color, 0.34, fragmentGroup);
    const marker = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.018, 0),
      new THREE.MeshBasicMaterial({ color })
    );
    marker.position.copy(scene.toSceneVector(trail[trail.length - 1]));
    fragmentGroup.add(marker);
    generated += 1;
  }
  if (generated) $('clearCollision').disabled = false;
  $('collisionStatus').textContent = generated
    ? `Illustrative breakup only: displaced to Object A’s state at ${date.toISOString().replace('T', ' ').slice(0, 19)} UTC (${formatKm(separationKm)} calculated separation). ${generated} synthetic fragments propagated for 20 min with two-body mechanics.`
    : 'No bound above-surface fragment trajectories resulted.';
}

async function initialise() {
  const animate = () => {
    scene?.render();
    animationHandle = requestAnimationFrame(animate);
  };
  if (scene) animate();
  window.addEventListener('pagehide', () => {
    cancelAnimationFrame(animationHandle);
    chartObserver?.disconnect();
    scene?.dispose();
  }, { once: true });

  $('analysisStart').value = new Date().toISOString().slice(0, 16);

  mountAiAnalyst($('trafficAiPanel'), {
    title: 'AI Traffic & Conjunction Analyst',
    subtitle: 'GEMINI · GROUNDED IN CATALOGUE & SOCRATES',
    mode: 'traffic',
    presets: [
      { label: 'Interpret LEO congestion', question: 'Analyze the current LEO altitude shell and inclination distributions shown in the dashboard.', mode: 'traffic' },
      { label: 'Explain closest approach', question: 'Interpret the currently calculated pairwise closest-approach result and explain what it can and cannot tell us about collision risk.', mode: 'conjunction' },
      { label: 'Debris & constellation mix', question: 'Compare the debris, rocket body, and Starlink shares in the loaded catalogue and note any data gaps or stale TLE counts.', mode: 'traffic' }
    ],
    getContext: () => ({
      summary: summaryData ? {
        source: summaryData.source,
        totalObjects: summaryData.totalObjects,
        objectTypes: summaryData.objectTypes,
        leoShells: summaryData.leoShellDistribution,
        inclinations: summaryData.inclinationDistribution,
        topConstellations: summaryData.constellations?.slice(0, 8),
        debrisCountries: summaryData.debrisCountries?.slice(0, 8),
        staleTleCount: summaryData.staleTleCount
      } : null,
      socratesTopEvents: socratesData?.events?.slice(0, 5) || [],
      pairwiseAnalysis: analysis ? {
        objectA: { id: lastPairObjects[0]?.id, name: lastPairObjects[0]?.name, type: lastPairObjects[0]?.objectType },
        objectB: { id: lastPairObjects[1]?.id, name: lastPairObjects[1]?.name, type: lastPairObjects[1]?.objectType },
        windowHours: analysisDurationSeconds / 3600,
        closestUtc: analysis.closest.date.toISOString(),
        minSeparationKm: Number(analysis.closest.separationKm.toFixed(3)),
        relativeSpeedKmS: Number(analysis.closest.relativeVelocityKmS.toFixed(3))
      } : null
    })
  });

  const [catalog, socrates] = await Promise.all([
    loadFullCatalogue(),
    loadSocrates().catch((err) => ({ events: [], warning: err.message }))
  ]);

  objects = catalog.objects || [];
  objectById = new Map(objects.map((o) => [o.id, o]));
  summaryData = catalog.summary || null;

  const badge = $('dataBadge');
  badge.classList.remove('demo', 'warn');
  if (catalog.source === 'keeptrack') {
    $('dataStatus').textContent = `KEEPTRACK V4 · ${objects.length.toLocaleString()} OBJECTS · ${formatCatalogTimestamp(catalog.sourceUpdatedAt)}`;
  } else if (catalog.source === 'celestrak-fallback' || catalog.source === 'live') {
    badge.classList.add('warn');
    $('dataStatus').textContent = `CELESTRAK FALLBACK · ${objects.length.toLocaleString()} OBJECTS`;
  } else {
    badge.classList.add('demo');
    $('dataStatus').textContent = 'DEMO DATA · LIVE FEED UNAVAILABLE';
  }
  if (catalog.attribution) $('catalogueAttribution').textContent = catalog.attribution;

  renderIntelligenceCharts();
  renderSocratesTable(socrates);

  // Pick two distinct recognizable default objects (e.g., ISS and first distinct object)
  const defaultA = objectById.get('25544') || objects[0];
  const defaultB = objects.find((o) => o.id !== defaultA?.id && o.constellation !== defaultA?.constellation) || objects[1];
  fillObjectSelect($('objectA'), defaultA?.id);
  fillObjectSelect($('objectB'), defaultB?.id);
  $('analyseButton').disabled = objects.length < 2;

  let tA = 0;
  let tB = 0;
  $('searchA').addEventListener('input', () => {
    clearTimeout(tA);
    tA = setTimeout(() => fillObjectSelect($('objectA'), $('objectA').value, $('searchA').value), 160);
  });
  $('searchB').addEventListener('input', () => {
    clearTimeout(tB);
    tB = setTimeout(() => fillObjectSelect($('objectB'), $('objectB').value, $('searchB').value), 160);
  });

  ['objectA', 'objectB', 'analysisStart', 'analysisHours'].forEach((id) => {
    $(id).addEventListener('change', () => {
      clearAnalysisReadouts();
      $('analysisMessage').textContent = 'Inputs changed. Recalculate closest approach.';
    });
  });
  $('analyseButton').addEventListener('click', calculate);
  $('hypotheticalCollision').addEventListener('click', runHypotheticalCollision);
  $('clearCollision').addEventListener('click', () => {
    clearSceneGroup(fragmentGroup);
    $('clearCollision').disabled = true;
    $('collisionStatus').textContent = 'Hypothetical fragments cleared.';
  });
  $('sampleIndex').addEventListener('input', updateSample);

  chartObserver = new ResizeObserver(() => {
    drawChart();
    renderIntelligenceCharts();
  });
  chartObserver.observe(chartCanvas);
  chartObserver.observe($('chartLeoShells'));

  if (objects.length >= 2) calculate();
}

initialise();
