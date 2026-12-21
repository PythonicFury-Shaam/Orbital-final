import {
  DEG,
  EARTH_RADIUS_KM,
  computePopulationStats,
  eciToGeodetic,
  formatCatalogTimestamp,
  formatKm,
  loadFullCatalogue,
  orbitalPeriodSeconds,
  propagateObject,
  stateToElements,
  vectorMagnitude
} from './orbital-core.js';
import { createOrbitalScene } from './orbital-scene.js';
import { mountAiAnalyst } from './ai-analyst.js';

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

let allObjects = [];
let filteredObjects = [];
let selectedObject = null;
let lastSelectedState = null;
let catalogMeta = null;
let baseTime = new Date();
let timeOffsetMinutes = 0;
let playing = true;
const MAX_LIST_ITEMS = 120;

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

function currentSimDate() {
  return new Date(baseTime.getTime() + timeOffsetMinutes * 60000);
}

function populateSelectWithCounts(select, countsObj, labelAll = 'All') {
  const current = select.value || 'ALL';
  select.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = 'ALL';
  const total = Object.values(countsObj).reduce((acc, v) => acc + v, 0);
  allOpt.textContent = `${labelAll} (${total.toLocaleString()})`;
  select.append(allOpt);

  Object.entries(countsObj)
    .sort((a, b) => b[1] - a[1])
    .forEach(([name, count]) => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = `${name} (${count.toLocaleString()})`;
      select.append(opt);
    });

  if (current !== 'ALL' && Object.prototype.hasOwnProperty.call(countsObj, current)) {
    select.value = current;
  } else {
    select.value = 'ALL';
  }
}

function updateSummaryStats(stats) {
  $('statTotal').textContent = stats.total.toLocaleString();
  $('statPayloads').textContent = (stats.byType.PAYLOAD || 0).toLocaleString();
  $('statStarlink').textContent = (stats.byConstellation.Starlink || 0).toLocaleString();
  $('statRockets').textContent = (stats.byType['ROCKET BODY'] || 0).toLocaleString();
  $('statDebris').textContent = (stats.byType.DEBRIS || 0).toLocaleString();
  $('statUpdated').textContent = catalogMeta?.sourceUpdatedAt
    ? catalogMeta.sourceUpdatedAt.toISOString().slice(5, 16).replace('T', ' ') + 'Z'
    : '—';
}

function renderFilterChips() {
  const container = $('activeFilterSummary');
  container.replaceChildren();
  const addChip = (label, value) => {
    const span = document.createElement('span');
    span.className = 'count-chip';
    span.append(document.createTextNode(`${label}: `));
    const strong = document.createElement('strong');
    strong.textContent = value;
    span.append(strong);
    container.append(span);
  };
  const cStats = computePopulationStats(filteredObjects);
  addChip('MATCH', filteredObjects.length.toLocaleString());
  if (cStats.byType.PAYLOAD) addChip('PAY', cStats.byType.PAYLOAD.toLocaleString());
  if (cStats.byType['ROCKET BODY']) addChip('R/B', cStats.byType['ROCKET BODY'].toLocaleString());
  if (cStats.byType.DEBRIS) addChip('DEB', cStats.byType.DEBRIS.toLocaleString());
}

function renderObjectList() {
  const list = $('objectList');
  list.replaceChildren();
  const slice = filteredObjects.slice(0, MAX_LIST_ITEMS);
  slice.forEach((object) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'object-option';
    button.dataset.objectId = object.id;
    button.dataset.type = object.objectType;
    button.dataset.constellation = object.constellation;
    button.setAttribute('aria-pressed', String(selectedObject?.id === object.id));

    const row = document.createElement('span');
    row.className = 'object-option-row';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = object.name;
    const metaSpan = document.createElement('span');
    metaSpan.className = 'object-option-meta';
    metaSpan.textContent = `${object.id} · ${object.regime}`;
    row.append(nameSpan, metaSpan);
    button.append(row);

    button.addEventListener('click', () => selectObject(object, true));
    list.append(button);
  });

  $('objectCount').textContent = filteredObjects.length > MAX_LIST_ITEMS
    ? `${MAX_LIST_ITEMS} OF ${filteredObjects.length.toLocaleString()}`
    : `${filteredObjects.length.toLocaleString()} OBJECTS`;
}

function applyFilters() {
  const query = $('searchInput').value.trim().toUpperCase();
  const constellation = $('filterConstellation').value;
  const objectType = $('filterType').value;
  const regime = $('filterRegime').value;
  const status = $('filterStatus').value;
  const country = $('filterCountry').value;

  filteredObjects = allObjects.filter((obj) => {
    if (constellation !== 'ALL' && obj.constellation !== constellation) return false;
    if (objectType !== 'ALL' && obj.objectType !== objectType) return false;
    if (regime !== 'ALL' && obj.regime !== regime) return false;
    if (status !== 'ALL' && obj.status !== status) return false;
    if (country !== 'ALL' && obj.country !== country) return false;
    if (query) {
      const hay = `${obj.id} ${obj.name} ${obj.altName || ''} ${obj.constellation}`.toUpperCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  $('statFiltered').textContent = filteredObjects.length.toLocaleString();
  renderFilterChips();
  renderObjectList();

  const date = currentSimDate();
  if (orbitalScene) {
    orbitalScene.setPopulation(filteredObjects, date);
  }

  if (selectedObject && !filteredObjects.some((o) => o.id === selectedObject.id)) {
    const next = filteredObjects[0] || null;
    if (next) selectObject(next, false);
  } else if (!selectedObject && filteredObjects.length) {
    const iss = filteredObjects.find((o) => o.id === '25544' || /^ISS\b/i.test(o.name));
    selectObject(iss || filteredObjects[0], false);
  }
}

function selectObject(object, focusCamera = false) {
  if (!object) return;
  selectedObject = object;
  $('focusSelected').disabled = false;
  $('selectedName').textContent = object.name;
  $('selectedId').textContent = object.id;
  $('selectedClass').textContent = `${object.objectType} · ${object.status}`;
  $('selectedConstellation').textContent = object.constellation;
  $('selectedCategory').textContent = object.category;
  $('selectedCountry').textContent = `${object.country}${object.rcs ? ` · RCS ${object.rcs}` : ''}`;
  $('selectedLaunch').textContent = object.launchDate || '—';

  if (object.dims && (object.dims.l || object.dims.d || object.dims.s || object.dims.mass)) {
    const parts = [];
    if (object.dims.l) parts.push(`L ${object.dims.l}m`);
    if (object.dims.d) parts.push(`D ${object.dims.d}m`);
    if (object.dims.s) parts.push(`Span ${object.dims.s}m`);
    if (object.dims.mass) parts.push(`${object.dims.mass}kg`);
    $('selectedDims').textContent = parts.join(' · ');
  } else {
    $('selectedDims').textContent = 'Representative model (no catalogue dims)';
  }

  const epochEl = $('selectedEpoch');
  if (object.epoch) {
    const ageHours = (Date.now() - object.epoch.getTime()) / 3600000;
    const isStale = ageHours > 14 * 24;
    epochEl.textContent = `${formatCatalogTimestamp(object.epoch)}${ageHours >= 0 ? ` (${(ageHours / 24).toFixed(1)}d old)` : ''}`;
    epochEl.classList.toggle('stale-warn', isStale);
  } else {
    epochEl.textContent = '—';
    epochEl.classList.remove('stale-warn');
  }

  const mean = object.meanElements;
  $('selectedMeanMotion').textContent = mean && Number.isFinite(mean.meanMotionRevPerDay)
    ? `${mean.meanMotionRevPerDay.toFixed(5)} rev/day`
    : '—';
  $('selectedMeanElements').textContent = mean
    ? `e ${mean.eccentricity.toFixed(5)} · i ${mean.inclinationDeg.toFixed(2)}° · Ω ${mean.raanDeg.toFixed(1)}° · ω ${mean.argPericenterDeg.toFixed(1)}°`
    : '—';

  $('selectedSource').textContent = `Source: ${object.source || 'catalogue'} · ${object.kind === 'sgp4' ? 'SGP4/TEME' : 'Synthetic two-body'}${catalogMeta?.fetchedAt ? ` · Retrieved ${formatCatalogTimestamp(catalogMeta.fetchedAt)}` : ''}`;

  document.querySelectorAll('.object-option').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.objectId === object.id));
  });

  const date = currentSimDate();
  if (orbitalScene) {
    lastSelectedState = orbitalScene.setFocusedObject(object, date, {
      showPlane: $('showPlane').checked
    });
    if (focusCamera) orbitalScene.focusCameraOnObject(object, date);
  }
  updateClock(date, lastSelectedState);
}

function updateClock(date = currentSimDate(), stateOverride) {
  $('timeOffsetValue').textContent = `${timeOffsetMinutes > 0 ? '+' : ''}${timeOffsetMinutes.toFixed(0)} min`;
  $('timeReadout').textContent = date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  $('sceneClock').textContent = date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  if (!selectedObject) return;
  const state = stateOverride !== undefined ? stateOverride : propagateObject(selectedObject, date);
  lastSelectedState = state;
  if (state) {
    const alt = vectorMagnitude(state.position) - EARTH_RADIUS_KM;
    const speed = vectorMagnitude(state.velocity);
    const geo = eciToGeodetic(state.position, date);
    const osc = stateToElements(state);
    $('selectedAltitude').textContent = formatKm(alt);
    $('selectedSpeed').textContent = `${speed.toFixed(3)} km/s`;
    $('selectedPosition').textContent = `${state.position.x.toFixed(0)}, ${state.position.y.toFixed(0)}, ${state.position.z.toFixed(0)}`;
    $('selectedLatLon').textContent = geo
      ? `${geo.latitudeDeg.toFixed(2)}°, ${geo.longitudeDeg.toFixed(2)}°`
      : '—';
    if (Number.isFinite(osc.a) && osc.a > 0) {
      $('selectedOsculating').textContent = `a ${osc.a.toFixed(1)} km · e ${osc.e.toFixed(4)} · i ${(osc.i / DEG).toFixed(2)}°`;
      $('selectedPeriod').textContent = `${(orbitalPeriodSeconds(osc.a) / 60).toFixed(1)} min`;
    } else {
      $('selectedOsculating').textContent = '—';
      $('selectedPeriod').textContent = '—';
    }
  } else {
    $('selectedAltitude').textContent = 'Propagation unavailable';
    $('selectedSpeed').textContent = '—';
    $('selectedPosition').textContent = '—';
    $('selectedLatLon').textContent = '—';
    $('selectedOsculating').textContent = '—';
    $('selectedPeriod').textContent = '—';
  }
}

async function loadAndPopulate(forceRefresh = false) {
  $('dataStatus').textContent = forceRefresh ? 'REFRESHING CATALOGUE…' : 'LOADING ORBITAL CATALOGUE…';
  $('refreshCatalogue').disabled = true;

  const catalog = await loadFullCatalogue({ refresh: forceRefresh });
  catalogMeta = catalog;
  allObjects = catalog.objects || [];
  baseTime = catalog.fetchedAt || new Date();

  const badge = $('dataBadge');
  badge.classList.remove('demo', 'warn');
  if (catalog.source === 'keeptrack') {
    $('dataStatus').textContent = `KEEPTRACK V4 · ${allObjects.length.toLocaleString()} OBJECTS · ${formatCatalogTimestamp(catalog.sourceUpdatedAt)}`;
    if (catalog.warning) badge.classList.add('warn');
  } else if (catalog.source === 'celestrak-fallback' || catalog.source === 'live') {
    badge.classList.add('warn');
    $('dataStatus').textContent = `CELESTRAK FALLBACK · ${allObjects.length.toLocaleString()} OBJECTS · ${formatCatalogTimestamp(catalog.fetchedAt)}`;
  } else {
    badge.classList.add('demo');
    $('dataStatus').textContent = 'SYNTHETIC DEMO · LIVE FEED UNAVAILABLE';
  }
  if (catalog.warning) $('dataStatus').title = catalog.warning;

  if (catalog.attribution) {
    $('catalogueAttribution').textContent = catalog.attribution;
  }

  const stats = computePopulationStats(allObjects);
  updateSummaryStats(stats);
  populateSelectWithCounts($('filterConstellation'), stats.byConstellation, 'All');
  populateSelectWithCounts($('filterType'), stats.byType, 'All');
  populateSelectWithCounts($('filterRegime'), stats.byRegime, 'All');
  populateSelectWithCounts($('filterStatus'), stats.byStatus, 'All');
  populateSelectWithCounts($('filterCountry'), stats.byCountry, 'All');

  applyFilters();
  $('refreshCatalogue').disabled = false;
}

function getSelectedObjectAiContext() {
  if (!selectedObject) return { filteredCount: filteredObjects.length };
  const state = lastSelectedState;
  return {
    catalogueSource: catalogMeta?.source || 'unknown',
    sourceUpdatedAt: catalogMeta?.sourceUpdatedAt?.toISOString?.() || null,
    activeFilterMatches: filteredObjects.length,
    selectedObject: {
      id: selectedObject.id,
      name: selectedObject.name,
      objectType: selectedObject.objectType,
      status: selectedObject.status,
      constellation: selectedObject.constellation,
      category: selectedObject.category,
      regime: selectedObject.regime,
      country: selectedObject.country,
      launchDate: selectedObject.launchDate,
      rcs: selectedObject.rcs,
      source: selectedObject.source,
      dims: selectedObject.dims,
      epochUtc: selectedObject.epoch?.toISOString?.() || null,
      meanElements: selectedObject.meanElements,
      instantaneousState: state ? {
        altitudeKm: Number((vectorMagnitude(state.position) - EARTH_RADIUS_KM).toFixed(2)),
        speedKmS: Number(vectorMagnitude(state.velocity).toFixed(3)),
        positionTemeKm: [
          Number(state.position.x.toFixed(1)),
          Number(state.position.y.toFixed(1)),
          Number(state.position.z.toFixed(1))
        ]
      } : null
    }
  };
}

function initialise() {
  let previousTick = performance.now();
  let lastUiUpdate = previousTick;
  let lastPopUpdate = previousTick;
  let animationHandle = 0;

  const animate = (now) => {
    const elapsedSeconds = Math.min((now - previousTick) / 1000, 0.25);
    previousTick = now;

    if (playing && allObjects.length) {
      timeOffsetMinutes += (Number($('timeRate').value) * elapsedSeconds) / 60;
      if (timeOffsetMinutes > 180) timeOffsetMinutes = 180;
    }

    const simDate = currentSimDate();
    let focusedState;
    if (orbitalScene && selectedObject) {
      focusedState = orbitalScene.updateFocusedObject(simDate);
    }

    // Time-slice instanced SGP4 propagation so even 51,000+ objects stay smooth
    if (orbitalScene && filteredObjects.length && now - lastPopUpdate >= 120) {
      orbitalScene.updatePopulation(simDate, filteredObjects.length > 10000 ? 4500 : filteredObjects.length);
      lastPopUpdate = now;
    }

    if (now - lastUiUpdate >= 250) {
      $('timeOffset').value = String(Math.round(timeOffsetMinutes));
      updateClock(simDate, focusedState);
      lastUiUpdate = now;
      if (timeOffsetMinutes >= 180 && playing) {
        playing = false;
        $('timePlay').textContent = '▶ RESUME';
      }
    }

    orbitalScene?.render(simDate);
    animationHandle = requestAnimationFrame(animate);
  };

  if (orbitalScene) animate(performance.now());
  window.addEventListener('pagehide', () => {
    cancelAnimationFrame(animationHandle);
    orbitalScene?.dispose();
  }, { once: true });

  if (orbitalScene) {
    orbitalScene.onSelect((obj) => selectObject(obj, true));
  }

  let searchDebounce = 0;
  $('searchInput').addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(applyFilters, 180);
  });
  ['filterConstellation', 'filterType', 'filterRegime', 'filterStatus', 'filterCountry'].forEach((id) => {
    $(id).addEventListener('change', applyFilters);
  });
  $('resetFilters').addEventListener('click', () => {
    $('searchInput').value = '';
    ['filterConstellation', 'filterType', 'filterRegime', 'filterStatus', 'filterCountry'].forEach((id) => {
      $(id).value = 'ALL';
    });
    applyFilters();
  });
  $('showPlane').addEventListener('change', () => {
    if (selectedObject && orbitalScene) {
      orbitalScene.setFocusedObject(selectedObject, currentSimDate(), { showPlane: $('showPlane').checked });
    }
  });
  $('showShells').addEventListener('change', (e) => {
    const visible = e.target.checked;
    ['LEO', 'MEO', 'GEO'].forEach((name) => {
      const layer = orbitalScene?.layers.get(name);
      if (layer) layer.visible = visible;
    });
  });
  $('resetCamera').addEventListener('click', () => orbitalScene?.resetCamera());
  $('focusSelected').addEventListener('click', () => {
    if (selectedObject && orbitalScene) orbitalScene.focusCameraOnObject(selectedObject, currentSimDate());
  });
  $('timeOffset').addEventListener('input', (e) => {
    timeOffsetMinutes = Number(e.target.value);
    const d = currentSimDate();
    if (orbitalScene && selectedObject) orbitalScene.updateFocusedObject(d);
    if (orbitalScene && filteredObjects.length) orbitalScene.updatePopulation(d, Math.min(filteredObjects.length, 6000));
    updateClock(d);
  });
  $('resetTime').addEventListener('click', () => {
    baseTime = new Date();
    timeOffsetMinutes = 0;
    $('timeOffset').value = '0';
    playing = true;
    $('timePlay').textContent = 'Ⅱ PAUSE';
    updateClock(currentSimDate());
  });
  $('timePlay').addEventListener('click', () => {
    playing = !playing;
    $('timePlay').textContent = playing ? 'Ⅱ PAUSE' : '▶ RESUME';
  });
  $('refreshCatalogue').addEventListener('click', () => loadAndPopulate(true));

  mountAiAnalyst($('visualiserAiPanel'), {
    title: 'AI Orbital Analyst',
    subtitle: 'GEMINI · OBJECT & CATALOGUE INTERPRETATION',
    mode: 'object',
    presets: [
      { label: 'Explain selected orbit', question: 'Explain the selected object’s orbital regime, inclination, and key physical characteristics based strictly on its telemetry.' },
      { label: 'Check data freshness', question: 'Assess the TLE epoch age and explain how stale elements affect SGP4 position uncertainty.' },
      { label: 'Constellation & debris context', question: 'Summarize what the active filter count tells us about this population segment in the current catalogue.' }
    ],
    getContext: getSelectedObjectAiContext
  });

  loadAndPopulate(false);
}

initialise();
