import { mountAiAnalyst } from './ai-analyst.js';
import { initOrbitalTransitions } from './orbital-transitions.js';
import { openReportPreview } from './report-export.js';
import { classifyDataFreshness } from './observatory-status.js';
import { initExploreAndUnderstand, reportLearnInteraction, refreshLearnContext } from './learn-ui.js';

initOrbitalTransitions({ page: 'sustainability' });

const el = (id) => document.getElementById(id);

const menuBtn = el('menuBtn');
const nav = el('crNav');
menuBtn?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menuBtn.setAttribute('aria-expanded', String(open));
});

let summaryData = null;
let statusData = null;
let lastAiAnalysis = null;

// Deterministic illustrative weighting assumptions (dimensionless index, NOT debris counts)
// No empirical calibration or scientific validation is claimed.
const INDEX_MIN = 8;
const INDEX_MAX = 98;

const PMD_MODIFIERS = {
  low: { label: 'Low Compliance', congestion: 16, legacy: 18, frag: 12, coord: 10 },
  '25yr': { label: '25-Year Legacy Guideline', congestion: 0, legacy: 0, frag: 0, coord: 0 },
  '5yr': { label: '5-Year Disposal Policy Scenario', congestion: -14, legacy: -18, frag: -8, coord: -6 },
  '1yr': { label: 'Rapid De-orbit / Active EOL', congestion: -22, legacy: -28, frag: -14, coord: -10 }
};

const INPUT_WEIGHTS = {
  congestion: { cad: 9, frag: 4, adr: -3 },
  legacy: { cad: 3, frag: 6, adr: -7 },
  frag: { cad: 4, frag: 12, adr: -6 },
  coord: { cad: 10, frag: 5, adr: -2 }
};

const CADENCE_LABELS = ['Contracting', 'Low', 'Moderate', 'Elevated', 'Very High'];
const FRAG_LABELS = ['Low', 'Guarded', 'Baseline', 'Heightened', 'Severe'];
const ADR_LABELS = ['None', 'Pilot', 'Targeted', 'Sustained', 'Scaled'];

const BASELINE_PROFILE = {
  pmdRule: '25yr',
  cadence: 3,
  frag: 3,
  adr: 0,
  scores: {
    congestion: 58,
    legacy: 64,
    frag: 56,
    coord: 54
  }
};

function clampIndex(v) {
  return Math.max(INDEX_MIN, Math.min(INDEX_MAX, Math.round(v)));
}

function computeQualitativeScenario() {
  const pmdKey = PMD_MODIFIERS[el('susPmdRule')?.value] ? el('susPmdRule').value : '5yr';
  const pmd = PMD_MODIFIERS[pmdKey];
  const cadence = Number(el('susCadence')?.value ?? 3);
  const frag = Number(el('susFrag')?.value ?? 3);
  const adr = Number(el('susAdr')?.value ?? 2);

  const cadDelta = cadence - 3; // -2 .. +2
  const fragDelta = frag - 3;   // -2 .. +2

  const scenarioScores = {
    congestion: clampIndex(
      BASELINE_PROFILE.scores.congestion + pmd.congestion + cadDelta * INPUT_WEIGHTS.congestion.cad + fragDelta * INPUT_WEIGHTS.congestion.frag + adr * INPUT_WEIGHTS.congestion.adr
    ),
    legacy: clampIndex(
      BASELINE_PROFILE.scores.legacy + pmd.legacy + cadDelta * INPUT_WEIGHTS.legacy.cad + fragDelta * INPUT_WEIGHTS.legacy.frag + adr * INPUT_WEIGHTS.legacy.adr
    ),
    frag: clampIndex(
      BASELINE_PROFILE.scores.frag + pmd.frag + cadDelta * INPUT_WEIGHTS.frag.cad + fragDelta * INPUT_WEIGHTS.frag.frag + adr * INPUT_WEIGHTS.frag.adr
    ),
    coord: clampIndex(
      BASELINE_PROFILE.scores.coord + pmd.coord + cadDelta * INPUT_WEIGHTS.coord.cad + fragDelta * INPUT_WEIGHTS.coord.frag + adr * INPUT_WEIGHTS.coord.adr
    )
  };

  return {
    modelType: 'illustrative-qualitative-index',
    isForecast: false,
    empiricallyCalibrated: false,
    scaleBounds: { min: INDEX_MIN, max: INDEX_MAX },
    baseline: {
      label: 'Scenario A — Legacy Baseline (25yr PMD, Moderate Cadence, Baseline Frag., No ADR)',
      scores: { ...BASELINE_PROFILE.scores }
    },
    selected: {
      label: 'Scenario B — Selected Policy',
      pmdRule: pmd.label,
      pmdKey,
      cadenceLevel: CADENCE_LABELS[cadence - 1] || 'Moderate',
      cadenceStep: cadence,
      fragSensitivity: FRAG_LABELS[frag - 1] || 'Baseline',
      fragStep: frag,
      adrEffort: ADR_LABELS[adr] || 'None',
      adrStep: adr,
      scores: scenarioScores
    }
  };
}

function fmtNum(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n.toLocaleString() : 'Unavailable';
}

function fmtPct(part, total) {
  const p = Number(part);
  const t = Number(total);
  if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) return '—';
  return `${((p / t) * 100).toFixed(1)}%`;
}

function fmtSourceName(src) {
  if (src === 'keeptrack') return 'KeepTrack API V4';
  if (src === 'celestrak-fallback') return 'CelesTrak GP Fallback';
  return src || 'Unavailable';
}

function updateStatusBadge(status) {
  const pill = el('statusPill');
  pill.classList.remove('loading', 'warn', 'fallback', 'demo');
  const src = status?.source;
  const total = Number(status?.totalObjects);
  if (src === 'keeptrack' && Number.isFinite(total)) {
    const freshness = classifyDataFreshness({
      fetchedAt: status.fetchedAt ?? status.retrievedAt ?? null,
      sourceUpdatedAt: status.sourceUpdatedAt ?? status.summary?.sourceUpdatedAt ?? null,
      cacheHit: Boolean(status.cacheHit),
      medianTleAgeHours: status.medianTleAgeHours ?? status.summary?.medianTleAgeHours ?? null,
      staleTleCount: status.staleTleCount ?? status.summary?.staleTleCount ?? null,
      totalObjects: total
    });
    const reasonNote = freshness.reasons?.length ? ` · ${freshness.reasons[0]}` : '';
    if (freshness.state === 'LIVE' && !status.cacheHit) {
      el('statusText').textContent = `LIVE (${total.toLocaleString()})`;
      pill.title = `Verified live KeepTrack catalogue snapshot`;
    } else if (freshness.state === 'STALE') {
      pill.classList.add('warn');
      el('statusText').textContent = `STALE (${total.toLocaleString()})`;
      pill.title = `KeepTrack catalogue snapshot is stale${reasonNote}`;
    } else if (freshness.state === 'UNKNOWN') {
      pill.classList.add('warn');
      el('statusText').textContent = `${status.cacheHit ? 'CACHED' : 'UNVERIFIED'} (${total.toLocaleString()})`;
      pill.title = `Freshness could not be confirmed as LIVE${reasonNote}`;
    } else if (freshness.state === 'RECENT') {
      if (!status.cacheHit) pill.classList.add('loading');
      el('statusText').textContent = `${status.cacheHit ? 'CACHED' : 'RECENT'} (${total.toLocaleString()})`;
      pill.title = `Recent KeepTrack catalogue snapshot${reasonNote}`;
    } else {
      el('statusText').textContent = `CACHED (${total.toLocaleString()})`;
      pill.title = `Cached KeepTrack catalogue snapshot`;
    }
  } else if (src === 'celestrak-fallback') {
    pill.classList.add('fallback');
    el('statusText').textContent = `FALLBACK (${fmtNum(total)})`;
    pill.title = 'Limited CelesTrak GP stations subset — NOT the complete tracked catalogue';
  } else {
    pill.classList.add('warn');
    el('statusText').textContent = 'UNAVAILABLE';
    pill.title = 'Catalogue snapshot unavailable';
  }
}

function normalizeEntries(input) {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input
      .map((item) => ({
        label: String(item.label ?? item.bin ?? item.name ?? item.code ?? ''),
        count: Number(item.count ?? item.value ?? 0)
      }))
      .filter((d) => d.label && Number.isFinite(d.count));
  }
  if (typeof input === 'object') {
    return Object.entries(input)
      .map(([label, count]) => ({ label, count: Number(count) }))
      .filter((d) => Number.isFinite(d.count));
  }
  return [];
}

function drawBarChart(canvasId, tooltipId, items, barColor, emptyText) {
  const canvas = el(canvasId);
  const tooltip = el(tooltipId);
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(240, Math.floor(rect.width || canvas.parentElement?.clientWidth || 500));
  const cssH = 220;
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  canvas.width = cssW * dpr;
  canvas.height = cssH * dpr;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  if (!items.length) {
    ctx.fillStyle = '#8aa4bc';
    ctx.font = '12px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(emptyText, cssW / 2, cssH / 2);
    return;
  }

  const pad = { top: 18, right: 12, bottom: 44, left: 48 };
  const plotW = cssW - pad.left - pad.right;
  const plotH = cssH - pad.top - pad.bottom;
  const maxVal = Math.max(1, ...items.map((d) => d.count));

  // Gridlines
  ctx.strokeStyle = 'rgba(116, 192, 226, 0.14)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#7e98b0';
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  const ticks = 4;
  for (let i = 0; i <= ticks; i += 1) {
    const val = (maxVal / ticks) * i;
    const y = pad.top + plotH - (val / maxVal) * plotH;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(cssW - pad.right, y);
    ctx.stroke();
    ctx.fillText(val >= 1000 ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k` : String(Math.round(val)), pad.left - 7, y + 3);
  }

  const step = plotW / items.length;
  const barW = Math.max(8, Math.min(38, step * 0.68));
  const hitBoxes = [];

  ctx.textAlign = 'center';
  items.forEach((item, idx) => {
    const x = pad.left + idx * step + (step - barW) / 2;
    const h = Math.max(2, (item.count / maxVal) * plotH);
    const y = pad.top + plotH - h;

    ctx.fillStyle = barColor;
    ctx.fillRect(x, y, barW, h);

    ctx.fillStyle = '#a6c0d6';
    ctx.font = '9.5px "JetBrains Mono", monospace';
    const shortLbl = item.label.length > 8 ? item.label.slice(0, 8) : item.label;
    ctx.fillText(shortLbl, x + barW / 2, pad.top + plotH + 16);

    hitBoxes.push({ x, y: pad.top, w: barW, h: plotH, item });
  });

  const totalCount = items.reduce((acc, d) => acc + d.count, 0);
  canvas.onmousemove = (ev) => {
    const b = canvas.getBoundingClientRect();
    const mx = ev.clientX - b.left;
    const my = ev.clientY - b.top;
    const hit = hitBoxes.find((hb) => mx >= hb.x - 3 && mx <= hb.x + hb.w + 3 && my >= hb.y && my <= hb.y + hb.h);
    if (!hit) {
      tooltip.hidden = true;
      return;
    }
    const title = document.createElement('strong');
    title.textContent = hit.item.label;
    const v1 = document.createElement('span');
    v1.textContent = `Count: ${hit.item.count.toLocaleString()}`;
    const v2 = document.createElement('span');
    v2.textContent = `Share of plotted: ${fmtPct(hit.item.count, totalCount)}`;
    tooltip.replaceChildren(title, v1, v2);
    tooltip.hidden = false;
    const left = Math.min(cssW - 165, Math.max(6, mx + 12));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${Math.max(8, my - 24)}px`;
  };
  canvas.onmouseleave = () => {
    tooltip.hidden = true;
  };
}

function renderStatusBars(statuses, total) {
  const container = el('susStatusBars');
  container.replaceChildren();
  const list = Object.entries(statuses || {}).sort((a, b) => Number(b[1]) - Number(a[1]));
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'field-note';
    p.textContent = 'Status breakdown unavailable in current snapshot.';
    container.append(p);
    return;
  }
  const colorMap = {
    Operational: '#34d399',
    Inactive: '#f59e0b',
    Defunct: '#fb7185',
    Unknown: '#94a3b8'
  };
  for (const [label, count] of list) {
    const row = document.createElement('div');
    row.className = 'obs-funnel-row';
    const meta = document.createElement('div');
    meta.className = 'obs-funnel-meta';
    const lbl = document.createElement('span');
    lbl.textContent = label;
    const val = document.createElement('strong');
    val.textContent = `${fmtNum(count)} (${fmtPct(count, total)})`;
    meta.append(lbl, val);

    const track = document.createElement('div');
    track.className = 'obs-bar-track';
    const fill = document.createElement('i');
    fill.style.background = colorMap[label] || '#38d9f5';
    fill.style.width = `${Math.max(1, Math.min(100, (Number(count) / Math.max(1, total)) * 100)).toFixed(1)}%`;
    track.append(fill);

    row.append(meta, track);
    container.append(row);
  }
}

function renderCharts(validationNote = '') {
  const sum = summaryData || {};
  const altItems = normalizeEntries(sum.altitudeDistribution);
  drawBarChart('susAltChart', 'susAltTooltip', altItems, '#38d9f5', 'Altitude distribution unavailable.');
  el('susAltNote').textContent = altItems.length
    ? `Snapshot across ${altItems.length} altitude bins (${fmtNum(sum.totalObjects)} usable mean-element records). Snapshot only — not a time-series.${validationNote ? ` ${validationNote}` : ''}`
    : 'Altitude distribution unavailable in current snapshot.';

  const countryItems = normalizeEntries(sum.debrisCountries)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  drawBarChart('susCountryChart', 'susCountryTooltip', countryItems, '#f59e0b', 'Country attribution unavailable.');
}

function validateSnapshot(sum, st) {
  const summaryTotal = Number(sum?.totalObjects);
  const statusTotal = Number(st?.totalObjects);
  const hasSummaryTotal = Number.isFinite(summaryTotal) && summaryTotal > 0;
  const hasStatusTotal = Number.isFinite(statusTotal) && statusTotal > 0;

  let statusSum = null;
  let statusMatchesTotal = null;
  if (sum?.statuses && typeof sum.statuses === 'object') {
    const vals = Object.values(sum.statuses).map(Number);
    if (vals.length > 0 && vals.every((v) => Number.isFinite(v) && v >= 0)) {
      statusSum = vals.reduce((a, b) => a + b, 0);
      statusMatchesTotal = hasSummaryTotal ? statusSum === summaryTotal : null;
    }
  }

  const totalMatchesStatusEndpoint = (hasSummaryTotal && hasStatusTotal) ? summaryTotal === statusTotal : null;
  const warnings = [];
  if (totalMatchesStatusEndpoint === false) {
    warnings.push(`Note: summary (${summaryTotal.toLocaleString()}) and status (${statusTotal.toLocaleString()}) counts differed.`);
  }
  if (statusMatchesTotal === false) {
    warnings.push(`Note: status sum (${statusSum.toLocaleString()}) does not match total (${summaryTotal.toLocaleString()}).`);
  }

  return {
    totalConsistent: totalMatchesStatusEndpoint,
    statusSum,
    statusMatchesTotal,
    note: warnings.length ? warnings.join(' ') : (statusMatchesTotal === true ? 'Status categories sum to usable total.' : '')
  };
}

export function aggregateInactiveDefunct(statuses) {
  if (!statuses || typeof statuses !== 'object') return { count: null, breakdown: [] };
  const parts = [];
  let sum = 0;
  let foundAny = false;
  for (const key of ['Inactive', 'Defunct']) {
    if (!Object.prototype.hasOwnProperty.call(statuses, key)) continue;
    const n = Number(statuses[key]);
    if (Number.isFinite(n) && n >= 0) {
      sum += n;
      foundAny = true;
      parts.push(key);
    }
  }
  return foundAny ? { count: sum, breakdown: parts } : { count: null, breakdown: [] };
}

function renderObserved() {
  const sum = summaryData || {};
  const st = statusData || {};
  const validSummary = (sum.source === 'keeptrack' || sum.source === 'celestrak-fallback') && Number.isFinite(Number(sum.totalObjects)) && Number(sum.totalObjects) > 0;
  const validStatus = (st.source === 'keeptrack' || st.source === 'celestrak-fallback') && Number.isFinite(Number(st.totalObjects)) && Number(st.totalObjects) > 0;
  const badgeSource = validSummary ? sum : (validStatus ? st : st);
  updateStatusBadge(badgeSource);

  const total = Number.isFinite(Number(sum.totalObjects)) ? Number(sum.totalObjects) : Number(st.totalObjects);
  const leo = Number(sum.regimes?.LEO);
  const inactiveDefunct = aggregateInactiveDefunct(sum.statuses);
  const rocketBodies = Number(sum.objectTypes?.['ROCKET BODY']);
  const debrisCount = Number(sum.objectTypes?.DEBRIS);
  const operational = Number(sum.statuses?.Operational);
  const validation = validateSnapshot(sum, st);

  el('susLeoShare').textContent = Number.isFinite(leo) && Number.isFinite(total) && total > 0
    ? `${fmtPct(leo, total)} (${leo.toLocaleString()})`
    : 'Unavailable';
  el('susInactiveDefunct').textContent = (inactiveDefunct.count !== null && Number.isFinite(total) && total > 0)
    ? `${inactiveDefunct.count.toLocaleString()} (${fmtPct(inactiveDefunct.count, total)})`
    : 'Unavailable';
  el('susRocketBodies').textContent = Number.isFinite(rocketBodies) && rocketBodies >= 0 ? rocketBodies.toLocaleString() : 'Unavailable';
  el('susDebrisRatio').textContent = (Number.isFinite(debrisCount) && debrisCount >= 0 && Number.isFinite(operational) && operational > 0)
    ? `${(debrisCount / operational).toFixed(2)} : 1`
    : 'Unavailable';

  renderStatusBars(sum.statuses, total);
  renderCharts(validation.note);
}

function renderScenario() {
  const cad = Number(el('susCadence').value);
  const frag = Number(el('susFrag').value);
  const adr = Number(el('susAdr').value);
  el('susCadenceVal').textContent = CADENCE_LABELS[cad - 1] || 'Moderate';
  el('susFragVal').textContent = FRAG_LABELS[frag - 1] || 'Baseline';
  el('susAdrVal').textContent = ADR_LABELS[adr] || 'None';

  const sc = computeQualitativeScenario();
  const dimensions = [
    { key: 'congestion', label: 'Shell Congestion Pressure', note: 'Relative crowding pressure in LEO shells' },
    { key: 'legacy', label: 'Legacy Mass Persistence', note: 'Relative persistence of derelict stages and defunct craft' },
    { key: 'frag', label: 'Secondary Fragmentation Sensitivity', note: 'Qualitative sensitivity to high-energy breakup events' },
    { key: 'coord', label: 'Conjunction Coordination Load', note: 'Relative operational screening & maneuver coordination burden' }
  ];

  const list = el('susPressureList');
  list.replaceChildren();
  let totalDelta = 0;

  for (const d of dimensions) {
    const baseVal = sc.baseline.scores[d.key];
    const selVal = sc.selected.scores[d.key];
    const diff = selVal - baseVal;
    totalDelta += diff;

    const item = document.createElement('div');
    item.className = 'sus-pressure-item';

    const head = document.createElement('div');
    head.className = 'sus-pressure-head';
    const title = document.createElement('span');
    title.textContent = d.label;
    const delta = document.createElement('strong');
    delta.textContent = diff === 0 ? `${selVal} (0 vs base)` : `${selVal} (${diff > 0 ? '+' : ''}${diff} vs base)`;
    delta.className = diff < 0 ? 'sus-good' : (diff > 0 ? 'obs-warn-text' : '');
    head.append(title, delta);

    const bars = document.createElement('div');
    bars.className = 'sus-dual-bar';

    const baseTrack = document.createElement('div');
    baseTrack.className = 'sus-mini-track';
    const baseFill = document.createElement('i');
    baseFill.className = 'baseline';
    baseFill.style.width = `${baseVal}%`;
    baseTrack.append(baseFill);

    const selTrack = document.createElement('div');
    selTrack.className = 'sus-mini-track';
    const selFill = document.createElement('i');
    selFill.className = 'active';
    selFill.style.width = `${selVal}%`;
    selTrack.append(selFill);

    bars.append(baseTrack, selTrack);

    const note = document.createElement('small');
    note.className = 'obs-q-note';
    note.textContent = d.note;

    item.append(head, bars, note);
    list.append(item);
  }

  const avgDelta = totalDelta / dimensions.length;
  if (avgDelta === 0) {
    el('susPressureSummary').textContent = 'Scenario B currently matches the qualitative Legacy Baseline (0 average relative pressure shift).';
  } else if (avgDelta < 0) {
    el('susPressureSummary').textContent = `Directional comparison: Scenario B's average qualitative pressure index is ${Math.abs(avgDelta).toFixed(1)} points lower than the Legacy Baseline. This is NOT a predicted reduction in physical debris count.`;
  } else {
    el('susPressureSummary').textContent = `Directional comparison: Scenario B's average qualitative pressure index is ${avgDelta.toFixed(1)} points higher than the Legacy Baseline. This is NOT a predicted increase in physical debris count.`;
  }

  // Assumptions audit table
  const tbody = el('susAssumptionsBody');
  tbody.replaceChildren();
  const rows = [
    ['Reference Baseline (Scenario A)', '25-year PMD guideline, moderate launch cadence (3/5), baseline fragmentation sensitivity (3/5), zero ADR (0/4).', 'Fixed Reference'],
    ['Scenario B Inputs', `${sc.selected.pmdRule} · Cadence: ${sc.selected.cadenceLevel} (${sc.selected.cadenceStep}/5) · Frag. sensitivity: ${sc.selected.fragSensitivity} (${sc.selected.fragStep}/5) · ADR: ${sc.selected.adrEffort} (${sc.selected.adrStep}/4)`, 'User Selected'],
    ['Output Unit & Bounds', `Dimensionless relative index (${INDEX_MIN}–${INDEX_MAX} clamped scale) — directional comparison only.`, 'Illustrative Assumption'],
    ['Calibration & Validation', 'No empirical calibration or scientific validation against historical debris evolution.', 'Unvalidated'],
    ['Physical Quantities Omitted', 'No absolute future debris count, launch manifest projection, breakup model, drag decay, or CDM collision probability (Pc).', 'Not Modelled']
  ];
  for (const [k, v, st] of rows) {
    const tr = document.createElement('tr');
    const c1 = document.createElement('td');
    c1.textContent = k;
    const c2 = document.createElement('td');
    c2.textContent = v;
    c2.style.whiteSpace = 'normal';
    const c3 = document.createElement('td');
    c3.textContent = st;
    tr.append(c1, c2, c3);
    tbody.append(tr);
  }

  // Transparent Methodology & Illustrative Weighting table (generated directly from constants)
  const mBody = el('susMethodologyBody');
  if (mBody) {
    mBody.replaceChildren();
    const pmd = PMD_MODIFIERS[sc.selected.pmdKey];
    const fmtSign = (n) => (n >= 0 ? `+${n}` : String(n));
    const methRows = [
      [
        'Shell Congestion Pressure',
        `clamp(${INDEX_MIN}–${INDEX_MAX}, ${BASELINE_PROFILE.scores.congestion} + PMD[${fmtSign(pmd.congestion)}] + (cad−3)×${INPUT_WEIGHTS.congestion.cad} + (frag−3)×${INPUT_WEIGHTS.congestion.frag} ${fmtSign(INPUT_WEIGHTS.congestion.adr)}×adr) — higher launch cadence and longer disposal raise crowding directionally.`,
        'Directional physics + illustrative weights'
      ],
      [
        'Legacy Mass Persistence',
        `clamp(${INDEX_MIN}–${INDEX_MAX}, ${BASELINE_PROFILE.scores.legacy} + PMD[${fmtSign(pmd.legacy)}] + (cad−3)×${INPUT_WEIGHTS.legacy.cad} + (frag−3)×${INPUT_WEIGHTS.legacy.frag} ${fmtSign(INPUT_WEIGHTS.legacy.adr)}×adr) — slower disposal leaves derelict mass longer; ADR targets large derelicts.`,
        'Directional physics + illustrative weights'
      ],
      [
        'Secondary Fragmentation Sensitivity',
        `clamp(${INDEX_MIN}–${INDEX_MAX}, ${BASELINE_PROFILE.scores.frag} + PMD[${fmtSign(pmd.frag)}] + (cad−3)×${INPUT_WEIGHTS.frag.cad} + (frag−3)×${INPUT_WEIGHTS.frag.frag} ${fmtSign(INPUT_WEIGHTS.frag.adr)}×adr) — sensitive to breakup conditions and derelict mass.`,
        'Illustrative educational assumption'
      ],
      [
        'Conjunction Coordination Load',
        `clamp(${INDEX_MIN}–${INDEX_MAX}, ${BASELINE_PROFILE.scores.coord} + PMD[${fmtSign(pmd.coord)}] + (cad−3)×${INPUT_WEIGHTS.coord.cad} + (frag−3)×${INPUT_WEIGHTS.coord.frag} ${fmtSign(INPUT_WEIGHTS.coord.adr)}×adr) — more active/derelict traffic increases screening workload.`,
        'Operational concept + illustrative weights'
      ]
    ];
    for (const [dim, formula, basis] of methRows) {
      const tr = document.createElement('tr');
      const td1 = document.createElement('td');
      td1.textContent = dim;
      const td2 = document.createElement('td');
      td2.textContent = formula;
      td2.style.whiteSpace = 'normal';
      const td3 = document.createElement('td');
      td3.textContent = basis;
      td3.style.whiteSpace = 'normal';
      tr.append(td1, td2, td3);
      mBody.append(tr);
    }
  }
  refreshLearnContext();
}

async function loadAll() {
  const banner = el('susAlertBanner');
  banner.hidden = true;
  const warnings = [];

  const [sumRes, stRes] = await Promise.allSettled([
    fetch('/api/catalogue/summary', { signal: AbortSignal.timeout(12000) }),
    fetch('/api/catalogue/status', { signal: AbortSignal.timeout(10000) })
  ]);

  if (sumRes.status === 'fulfilled' && sumRes.value.ok) {
    summaryData = await sumRes.value.json();
  } else {
    summaryData = null;
    warnings.push('Catalogue summary endpoint unavailable.');
  }

  if (stRes.status === 'fulfilled' && stRes.value.ok) {
    statusData = await stRes.value.json();
  } else {
    statusData = null;
    warnings.push('Catalogue status endpoint unavailable.');
  }

  if (warnings.length) {
    banner.hidden = false;
    el('susAlertText').textContent = warnings.join(' ');
  }

  renderObserved();
}

el('susRefreshBtn')?.addEventListener('click', loadAll);
el('susRetryBtn')?.addEventListener('click', loadAll);

for (const id of ['susPmdRule', 'susCadence', 'susFrag', 'susAdr']) {
  const evtName = id === 'susPmdRule'
    ? 'pmd-changed'
    : (id === 'susCadence' ? 'cadence-changed' : (id === 'susFrag' ? 'frag-sensitivity-changed' : 'adr-changed'));
  const notify = () => {
    renderScenario();
    const sc = computeQualitativeScenario();
    const keys = ['congestion', 'legacy', 'frag', 'coord'];
    const avgDelta = keys.reduce((acc, k) => acc + (sc.selected.scores[k] - sc.baseline.scores[k]), 0) / keys.length;
    const valueLabel = id === 'susCadence'
      ? sc.selected.cadenceLevel
      : (id === 'susFrag' ? sc.selected.fragSensitivity : (id === 'susAdr' ? sc.selected.adrEffort : sc.selected.pmdRule));
    reportLearnInteraction(evtName, { pmdLabel: sc.selected.pmdRule, valueLabel, avgDelta });
  };
  el(id)?.addEventListener('input', notify);
  el(id)?.addEventListener('change', notify);
}

el('susResetScenarioBtn')?.addEventListener('click', () => {
  const pmdEl = el('susPmdRule');
  const cadEl = el('susCadence');
  const fragEl = el('susFrag');
  const adrEl = el('susAdr');
  if (!pmdEl || !cadEl || !fragEl || !adrEl) return;
  pmdEl.value = '5yr';
  cadEl.value = '3';
  fragEl.value = '3';
  adrEl.value = '2';
  renderScenario();
  const sc = computeQualitativeScenario();
  if (!sc?.selected?.scores || !sc?.baseline?.scores) return;
  const keys = ['congestion', 'legacy', 'frag', 'coord'];
  const avgDelta = keys.reduce((acc, k) => acc + (sc.selected.scores[k] - sc.baseline.scores[k]), 0) / keys.length;
  reportLearnInteraction('sustainability-scenario-reset', {
    pmdLabel: sc.selected.pmdRule,
    cadenceLevel: sc.selected.cadenceLevel,
    fragSensitivity: sc.selected.fragSensitivity,
    adrEffort: sc.selected.adrEffort,
    avgDelta
  });
});

document.querySelectorAll('[data-sus-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = btn.dataset.susPreset;
    if (preset === 'strict') {
      el('susPmdRule').value = '1yr';
      el('susCadence').value = '2';
      el('susFrag').value = '2';
      el('susAdr').value = '4';
    } else if (preset === 'high-launch') {
      el('susPmdRule').value = '25yr';
      el('susCadence').value = '5';
      el('susFrag').value = '4';
      el('susAdr').value = '0';
    } else {
      el('susPmdRule').value = '25yr';
      el('susCadence').value = '3';
      el('susFrag').value = '3';
      el('susAdr').value = '0';
    }
    renderScenario();
    const sc = computeQualitativeScenario();
    const keys = ['congestion', 'legacy', 'frag', 'coord'];
    const avgDelta = keys.reduce((acc, k) => acc + (sc.selected.scores[k] - sc.baseline.scores[k]), 0) / keys.length;
    reportLearnInteraction('preset-selected', { pmdLabel: sc.selected.pmdRule, valueLabel: btn.textContent?.trim() || preset, avgDelta });
  });
});

el('susAltChart')?.addEventListener('click', () => {
  reportLearnInteraction('chart-selected', {
    chartTitle: 'Altitude shell congestion snapshot',
    conceptId: 'orbital-congestion',
    explain: 'Shows where tracked objects currently reside across altitude bins. Lower shells naturally decay faster via atmospheric drag; higher shells persist for decades to centuries.'
  });
});
el('susCountryChart')?.addEventListener('click', () => {
  reportLearnInteraction('chart-selected', {
    chartTitle: 'Attributed debris by country code',
    conceptId: 'space-debris',
    explain: 'Catalogue attribution reflects historical launches and breakup events recorded in public feeds—not a live policy score or complete inventory of tiny untracked fragments.'
  });
});
el('susStatusBars')?.addEventListener('click', () => {
  reportLearnInteraction('chart-selected', {
    chartTitle: 'Operational status distribution',
    conceptId: 'artificial-satellite',
    explain: 'Compares confirmed Operational, Inactive, Defunct, and Unknown status records. Unknown values remain explicitly labelled rather than counted as active.'
  });
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderCharts, 140);
});

el('susExportBtn')?.addEventListener('click', () => {
  const sum = summaryData || {};
  const sc = computeQualitativeScenario();
  const total = Number(sum.totalObjects);
  const debris = Number(sum.objectTypes?.DEBRIS);
  const op = Number(sum.statuses?.Operational);

  openReportPreview({
    title: 'ORBITAL Sustainability Snapshot & Qualitative Comparison',
    analysisType: 'Sustainability Observatory Report',
    environment: 'mixed',
    referenceFrame: 'TEME / GMST / UTC (observed snapshot) · Dimensionless Qualitative Model (scenario)',
    provenance: [
      { label: 'Active Observed Source', value: fmtSourceName(sum.source || statusData?.source) },
      { label: 'Retrieved At (UTC)', value: sum.fetchedAt || statusData?.fetchedAt || 'Unavailable' },
      { label: 'Historical Time-Series', value: 'Unavailable from active feed' },
      { label: 'Scenario Model Status', value: 'Illustrative Qualitative Model — NOT a forecast' }
    ],
    warnings: [
      'No multi-year historical trend data is supplied by the active snapshot.',
      'Scenario B relative pressure indices are dimensionless qualitative weights, not debris count projections or collision probabilities (Pc).'
    ],
    results: [
      { label: 'Usable Tracked Objects', value: fmtNum(total), tag: 'Provider-Reported' },
      { label: 'LEO Population Share', value: Number.isFinite(sum.regimes?.LEO) ? `${fmtPct(sum.regimes.LEO, total)} (${sum.regimes.LEO.toLocaleString()})` : 'Unavailable', tag: 'Locally Calculated' },
      { label: 'Classified Debris : Operational Records', value: (Number.isFinite(debris) && Number.isFinite(op) && op > 0) ? `${(debris / op).toFixed(2)} : 1 (classification ratio only)` : 'Unavailable', tag: 'Locally Calculated' },
      { label: 'Rocket Bodies', value: fmtNum(sum.objectTypes?.['ROCKET BODY']), tag: 'Provider-Reported' },
      { label: 'Scenario B Policy', value: `${sc.selected.pmdRule}, Cadence ${sc.selected.cadenceLevel}, ADR ${sc.selected.adrEffort}`, tag: 'Synthetic Model' },
      { label: 'Relative Pressure (B vs A)', value: `Cong. ${sc.selected.scores.congestion}/${sc.baseline.scores.congestion} · Legacy ${sc.selected.scores.legacy}/${sc.baseline.scores.legacy} · Frag. ${sc.selected.scores.frag}/${sc.baseline.scores.frag} · Coord. ${sc.selected.scores.coord}/${sc.baseline.scores.coord}`, tag: 'Synthetic Model' }
    ],
    assumptions: [
      'Observed burden metrics describe only the current tracked snapshot; untracked sub-catalogue debris is excluded.',
      'Catalogue status alone does not establish manoeuvring or collision-avoidance capability; country codes reflect attribution metadata only.',
      'Qualitative scenario indices are unvalidated illustrative educational weights (clamped 8–98), not empirical forecasts or debris count projections.',
      'The 5-year disposal option represents a policy scenario rather than a universal legal requirement.'
    ],
    aiAnalysis: lastAiAnalysis
  });
});

mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Orbital Analyst',
  subtitle: 'SUSTAINABILITY & MITIGATION',
  mode: 'sustainability',
  environment: 'mixed',
  modes: [
    {
      key: 'sustainability',
      label: 'Sustainability',
      env: 'mixed',
      presets: [
        'Explain the difference between this live burden snapshot and a debris forecast.',
        'Compare Scenario B against the Legacy Baseline across all four pressure dimensions (illustrative only).',
        'Explain why large rocket bodies and defunct spacecraft are distinguished from smaller debris in ADR.'
      ]
    },
    {
      key: 'observatory',
      label: 'Data Limits',
      env: 'observed',
      presets: [
        'What sustainability questions cannot be answered without historical time-series data?'
      ]
    },
    {
      key: 'general',
      label: 'Overview',
      env: 'observed',
      presets: [
        'Summarise how post-mission disposal and ADR complement conjunction coordination.'
      ]
    }
  ],
  getContext: () => ({
    source: summaryData?.source || statusData?.source || 'unavailable',
    dataState: (typeof summaryData?.cacheHit === 'boolean' ? summaryData.cacheHit : statusData?.cacheHit) ? 'cached' : (summaryData ? 'live' : 'unavailable'),
    referenceFrame: 'TEME / GMST / UTC (observed) · Dimensionless illustrative index (scenario)',
    fetchedAt: summaryData?.fetchedAt || statusData?.fetchedAt || null,
    totalObjects: summaryData?.totalObjects ?? null,
    sustainabilityComparison: computeQualitativeScenario(),
    unknownGaps: [
      'Multi-year historical debris growth time series',
      'Untracked sub-catalogue debris population',
      'Future launch manifests, empirical model calibration, and operational CDM Pc'
    ]
  }),
  onAnalysisComplete: (analysis) => { lastAiAnalysis = analysis; }
});

initExploreAndUnderstand({
  module: 'sustainability',
  getLiveContext: () => {
    const key = el('susPmdRule')?.value || '5yr';
    return {
      pmdLabel: PMD_MODIFIERS[key]?.label || '5-Year Disposal Policy Scenario'
    };
  }
});

renderScenario();
loadAll();
