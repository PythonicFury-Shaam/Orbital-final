import { mountAiAnalyst } from './ai-analyst.js';
import { initOrbitalTransitions } from './orbital-transitions.js';
import { openReportPreview } from './report-export.js';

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

// Deterministic qualitative reference profile (dimensionless 0–100 index, NOT debris counts)
const PMD_MODIFIERS = {
  low: { label: 'Low Compliance', congestion: 16, legacy: 18, frag: 12, coord: 10 },
  '25yr': { label: '25-Year Legacy Guideline', congestion: 0, legacy: 0, frag: 0, coord: 0 },
  '5yr': { label: '5-Year Disposal Rule', congestion: -14, legacy: -18, frag: -8, coord: -6 },
  '1yr': { label: 'Rapid De-orbit / Active EOL', congestion: -22, legacy: -28, frag: -14, coord: -10 }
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
  return Math.max(8, Math.min(98, Math.round(v)));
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
    congestion: clampIndex(BASELINE_PROFILE.scores.congestion + pmd.congestion + cadDelta * 9 + fragDelta * 4 - adr * 3),
    legacy: clampIndex(BASELINE_PROFILE.scores.legacy + pmd.legacy + cadDelta * 3 + fragDelta * 6 - adr * 7),
    frag: clampIndex(BASELINE_PROFILE.scores.frag + pmd.frag + cadDelta * 4 + fragDelta * 12 - adr * 6),
    coord: clampIndex(BASELINE_PROFILE.scores.coord + pmd.coord + cadDelta * 10 + fragDelta * 5 - adr * 2)
  };

  return {
    modelType: 'illustrative-qualitative-index',
    isForecast: false,
    baseline: {
      label: 'Scenario A — Legacy Baseline (25yr PMD, Moderate Cadence, No ADR)',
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
    el('statusText').textContent = `${status.cacheHit ? 'CACHED' : 'LIVE'} (${total.toLocaleString()})`;
  } else if (src === 'celestrak-fallback') {
    pill.classList.add('fallback');
    el('statusText').textContent = `FALLBACK (${fmtNum(total)})`;
  } else {
    pill.classList.add('warn');
    el('statusText').textContent = 'UNAVAILABLE';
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

function renderCharts() {
  const sum = summaryData || {};
  const altItems = normalizeEntries(sum.altitudeDistribution);
  drawBarChart('susAltChart', 'susAltTooltip', altItems, '#38d9f5', 'Altitude distribution unavailable.');
  el('susAltNote').textContent = altItems.length
    ? `Snapshot across ${altItems.length} altitude bins (${fmtNum(sum.totalObjects)} usable mean-element records). Snapshot only — not a time-series.`
    : 'Altitude distribution unavailable in current snapshot.';

  const countryItems = normalizeEntries(sum.debrisCountries)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  drawBarChart('susCountryChart', 'susCountryTooltip', countryItems, '#f59e0b', 'Country attribution unavailable.');
}

function renderObserved() {
  const sum = summaryData || {};
  const st = statusData || {};
  const total = Number.isFinite(Number(sum.totalObjects)) ? Number(sum.totalObjects) : Number(st.totalObjects);
  const leo = Number(sum.regimes?.LEO);
  const inactive = Number(sum.statuses?.Inactive ?? 0);
  const defunct = Number(sum.statuses?.Defunct ?? 0);
  const rocketBodies = Number(sum.objectTypes?.['ROCKET BODY']);
  const debrisCount = Number(sum.objectTypes?.DEBRIS);
  const operational = Number(sum.statuses?.Operational);

  updateStatusBadge(st.source ? st : sum);

  el('susLeoShare').textContent = Number.isFinite(leo) && Number.isFinite(total) && total > 0
    ? `${fmtPct(leo, total)} (${leo.toLocaleString()})`
    : 'Unavailable';
  el('susInactiveDefunct').textContent = sum.statuses
    ? `${(inactive + defunct).toLocaleString()} (${fmtPct(inactive + defunct, total)})`
    : 'Unavailable';
  el('susRocketBodies').textContent = fmtNum(rocketBodies);
  el('susDebrisRatio').textContent = Number.isFinite(debrisCount) && Number.isFinite(operational) && operational > 0
    ? `${(debrisCount / operational).toFixed(2)} : 1`
    : 'Unavailable';

  renderStatusBars(sum.statuses, total);
  renderCharts();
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
  if (Math.abs(avgDelta) < 0.5) {
    el('susPressureSummary').textContent = 'Scenario B currently matches the qualitative Legacy Baseline (0 average relative pressure shift).';
  } else if (avgDelta < 0) {
    el('susPressureSummary').textContent = `Directional comparison: Scenario B shifts average qualitative pressure index by ${avgDelta.toFixed(1)} points lower than the Legacy Baseline. This is NOT a predicted reduction in physical debris count.`;
  } else {
    el('susPressureSummary').textContent = `Directional comparison: Scenario B shifts average qualitative pressure index by +${avgDelta.toFixed(1)} points higher than the Legacy Baseline. This is NOT a predicted increase in physical debris count.`;
  }

  // Assumptions audit table
  const tbody = el('susAssumptionsBody');
  tbody.replaceChildren();
  const rows = [
    ['Reference Baseline (Scenario A)', '25-year PMD guideline, moderate launch cadence, baseline fragmentation sensitivity, zero ADR.', 'Fixed Reference'],
    ['Scenario B Inputs', `${sc.selected.pmdRule} · Cadence: ${sc.selected.cadenceLevel} · Frag. sensitivity: ${sc.selected.fragSensitivity} · ADR: ${sc.selected.adrEffort}`, 'User Selected'],
    ['Output Unit', 'Dimensionless relative index (8–98 scale) — directional comparison only.', 'Illustrative Qualitative'],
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
    warnings.push('Catalogue summary endpoint unavailable.');
  }

  if (stRes.status === 'fulfilled' && stRes.value.ok) {
    statusData = await stRes.value.json();
  } else {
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
  el(id)?.addEventListener('input', renderScenario);
  el(id)?.addEventListener('change', renderScenario);
}

el('susResetScenarioBtn')?.addEventListener('click', () => {
  el('susPmdRule').value = '5yr';
  el('susCadence').value = '3';
  el('susFrag').value = '3';
  el('susAdr').value = '2';
  renderScenario();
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
      { label: 'Debris : Operational Ratio', value: (Number.isFinite(debris) && Number.isFinite(op) && op > 0) ? `${(debris / op).toFixed(2)} : 1` : 'Unavailable', tag: 'Locally Calculated' },
      { label: 'Rocket Bodies', value: fmtNum(sum.objectTypes?.['ROCKET BODY']), tag: 'Provider-Reported' },
      { label: 'Scenario B Policy', value: `${sc.selected.pmdRule}, Cadence ${sc.selected.cadenceLevel}, ADR ${sc.selected.adrEffort}`, tag: 'Synthetic Model' },
      { label: 'Relative Pressure (B vs A)', value: `Cong. ${sc.selected.scores.congestion}/${sc.baseline.scores.congestion} · Legacy ${sc.selected.scores.legacy}/${sc.baseline.scores.legacy} · Frag. ${sc.selected.scores.frag}/${sc.baseline.scores.frag} · Coord. ${sc.selected.scores.coord}/${sc.baseline.scores.coord}`, tag: 'Synthetic Model' }
    ],
    assumptions: [
      'Observed burden metrics describe only the current tracked snapshot; untracked sub-catalogue debris is excluded.',
      'Qualitative scenario indices illustrate directional policy trade-offs relative to a fixed 25-year PMD reference.',
      'No future object counts, orbital decay lifetimes, or operational Pc values are calculated.'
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
        'Compare Scenario B against the Legacy Baseline across all four pressure dimensions.',
        'Why do rocket bodies and defunct payloads dominate long-term fragmentation risk?'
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
    dataState: statusData?.cacheHit ? 'cached' : (summaryData ? 'live' : 'unavailable'),
    referenceFrame: 'TEME / GMST / UTC (observed) · Dimensionless index (scenario)',
    fetchedAt: summaryData?.fetchedAt || statusData?.fetchedAt || null,
    totalObjects: summaryData?.totalObjects ?? null,
    sustainabilityComparison: computeQualitativeScenario(),
    unknownGaps: [
      'Multi-year historical debris growth time series',
      'Untracked sub-catalogue debris population',
      'Future launch manifests and operational Pc'
    ]
  }),
  onAnalysisComplete: (analysis) => { lastAiAnalysis = analysis; }
});

renderScenario();
loadAll();
