import { mountAiAnalyst } from './ai-analyst.js';
import { initOrbitalTransitions } from './orbital-transitions.js';
import { openReportPreview } from './report-export.js';

initOrbitalTransitions({ page: 'observatory' });

const el = (id) => document.getElementById(id);

const menuBtn = el('menuBtn');
const nav = el('crNav');
menuBtn?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menuBtn.setAttribute('aria-expanded', String(open));
});

let summaryData = null;
let statusData = null;
let socratesData = null;
let socratesQuality = null;
let lastAiAnalysis = null;

function fmtNum(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n.toLocaleString() : 'Unavailable';
}

function fmtAge(hours) {
  const n = Number(hours);
  if (!Number.isFinite(n)) return 'Unavailable';
  return n < 48 ? `${n.toFixed(1)} h` : `${(n / 24).toFixed(1)} d (${n.toFixed(0)} h)`;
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
  if (src === 'pending-keeptrack') return 'Pending';
  return src || 'Unavailable';
}

function appendDlRows(container, rows) {
  container.replaceChildren();
  for (const row of rows) {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = row.label;
    const dd = document.createElement('dd');
    dd.textContent = row.value;
    if (row.tone) dd.classList.add(row.tone);
    wrap.append(dt, dd);
    container.append(wrap);
  }
}

function computeSocratesQuality(data) {
  const events = Array.isArray(data?.events) ? data.events : [];
  if (!events.length) {
    return {
      totalEvents: 0,
      pastTocaCount: 0,
      uncalibratedProbCount: 0,
      staleTleRefCount: 0,
      source: data?.source || 'unavailable',
      fetchedAt: data?.fetchedAt || null
    };
  }
  const nowMs = Date.now();
  let pastTocaCount = 0;
  let uncalibratedProbCount = 0;
  let staleTleRefCount = 0;
  for (const ev of events) {
    const tocaMs = ev.TOCA ? Date.parse(String(ev.TOCA)) : NaN;
    if (Number.isFinite(tocaMs) && tocaMs < nowMs) pastTocaCount += 1;
    const maxProb = Number(ev.MAX_PROB);
    const dil = ev.DILUTION_THRESHOLD !== undefined && ev.DILUTION_THRESHOLD !== null ? Number(ev.DILUTION_THRESHOLD) : NaN;
    if ((Number.isFinite(maxProb) && maxProb >= 1) || dil === 0) uncalibratedProbCount += 1;
    const a1 = Number(ev.SAT1_AGE_OF_TLE);
    const a2 = Number(ev.SAT2_AGE_OF_TLE);
    if ((Number.isFinite(a1) && a1 > 14) || (Number.isFinite(a2) && a2 > 14)) staleTleRefCount += 1;
  }
  return {
    totalEvents: events.length,
    pastTocaCount,
    uncalibratedProbCount,
    staleTleRefCount,
    source: data?.source || 'unavailable',
    fetchedAt: data?.fetchedAt || null
  };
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

function renderDistributionTable(tbody, entries, total, highlightKeys = new Set()) {
  tbody.replaceChildren();
  const list = Object.entries(entries || {}).sort((a, b) => Number(b[1]) - Number(a[1]));
  if (!list.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3;
    td.textContent = 'Unavailable in current snapshot.';
    tr.append(td);
    tbody.append(tr);
    return;
  }
  for (const [label, count] of list) {
    const tr = document.createElement('tr');
    const tdLabel = document.createElement('td');
    tdLabel.textContent = label;
    if (highlightKeys.has(label.toUpperCase())) tdLabel.classList.add('obs-warn-text');
    const tdCount = document.createElement('td');
    tdCount.textContent = fmtNum(count);
    const tdShare = document.createElement('td');
    tdShare.textContent = fmtPct(count, total);
    tr.append(tdLabel, tdCount, tdShare);
    tbody.append(tr);
  }
}

function render() {
  const sum = summaryData || {};
  const st = statusData || {};
  const acc = sum.accounting || st.accounting || {};
  const totalUsable = Number.isFinite(Number(sum.totalObjects)) ? Number(sum.totalObjects) : Number(st.totalObjects);
  const rawReturned = Number(acc.rawReturned);
  const missingIdCount = Number(acc.missingIdCount);
  const missingOrInvalid = Number(acc.missingOrInvalidElements);
  const staleCount = Number(sum.staleTleCount ?? st.staleTleCount);
  const legacyCount = Number(sum.legacyTleCount ?? st.legacyTleCount);
  const reportedDebris = Number(sum.reportedDebrisCount ?? st.reportedDebrisCount);
  const classifiedDebris = Number(sum.objectTypes?.DEBRIS);
  const medianAge = Number(sum.medianTleAgeHours ?? st.medianTleAgeHours);
  const meanAge = Number(sum.meanTleAgeHours ?? st.meanTleAgeHours);
  const unknownStatusCount = Number(sum.statuses?.Unknown);
  const unknownTypeCount = Number(sum.objectTypes?.UNKNOWN);
  const fetchedAt = sum.fetchedAt || st.fetchedAt || null;

  updateStatusBadge(st.source ? st : sum);

  // Live provenance strip
  el('doSource').textContent = fmtSourceName(sum.source || st.source);
  el('doRaw').textContent = fmtNum(rawReturned);
  el('doUsable').textContent = fmtNum(totalUsable);
  el('doFetched').textContent = fetchedAt ? fetchedAt.replace('T', ' ').slice(0, 19) + 'Z' : 'Unavailable';

  // KNOWN pillar
  appendDlRows(el('knownDl'), [
    { label: 'Provider source', value: fmtSourceName(sum.source || st.source) },
    { label: 'Raw upstream records', value: fmtNum(rawReturned) },
    { label: 'Usable mean-element sets', value: fmtNum(totalUsable) },
    { label: 'Excluded (missing ID)', value: fmtNum(missingIdCount), tone: missingIdCount > 0 ? 'obs-warn-text' : '' },
    { label: 'TLE / OMM format counts', value: `${fmtNum(acc.tleRecords)} TLE · ${fmtNum(acc.ommRecords)} OMM` },
    { label: 'Provider-reported debris', value: fmtNum(reportedDebris) },
    { label: 'SOCRATES alerts mirrored', value: socratesQuality ? fmtNum(socratesQuality.totalEvents) : 'Unavailable' },
    { label: 'Source updated (UTC)', value: (sum.sourceUpdatedAt || st.sourceUpdatedAt || 'Unavailable').replace('T', ' ').slice(0, 19) }
  ]);

  // ESTIMATED pillar
  appendDlRows(el('estimatedDl'), [
    { label: 'Median element age', value: fmtAge(medianAge) },
    { label: 'Mean element age', value: fmtAge(meanAge), tone: (Number.isFinite(meanAge) && Number.isFinite(medianAge) && meanAge > medianAge * 10) ? 'obs-warn-text' : '' },
    { label: 'Stale elements (>14d)', value: Number.isFinite(staleCount) ? `${staleCount.toLocaleString()} (${fmtPct(staleCount, totalUsable)})` : 'Unavailable', tone: staleCount > 0 ? 'obs-warn-text' : '' },
    { label: 'Legacy elements flagged', value: fmtNum(legacyCount) },
    { label: 'Classified DEBRIS count', value: fmtNum(classifiedDebris) },
    { label: 'Propagation frame', value: 'TEME / GMST / UTC (SGP4/SDP4)' },
    { label: 'LEO / MEO / GEO / HEO', value: sum.regimes ? `${fmtNum(sum.regimes.LEO)} / ${fmtNum(sum.regimes.MEO)} / ${fmtNum(sum.regimes.GEO)} / ${fmtNum(sum.regimes.HEO)}` : 'Unavailable' }
  ]);

  // UNKNOWN pillar — strictly honest, zero invented figures
  appendDlRows(el('unknownDl'), [
    { label: 'Untracked small debris', value: 'Unavailable (not in catalogue)' },
    { label: 'Covariance / CDM Pc', value: 'Unavailable' },
    { label: 'Real-time maneuver plans', value: 'Unavailable' },
    { label: 'Atmospheric density error', value: 'Not quantified' },
    { label: 'Objects w/ UNKNOWN type', value: Number.isFinite(unknownTypeCount) ? `${unknownTypeCount.toLocaleString()} (${fmtPct(unknownTypeCount, totalUsable)})` : 'Unavailable', tone: 'obs-warn-text' },
    { label: 'Objects w/ Unknown status', value: Number.isFinite(unknownStatusCount) ? `${unknownStatusCount.toLocaleString()} (${fmtPct(unknownStatusCount, totalUsable)})` : 'Unavailable', tone: 'obs-warn-text' },
    { label: 'Multi-year history series', value: 'Unavailable from active feed' }
  ]);

  // Ingestion Accounting Funnel
  const funnel = el('accountingFunnel');
  funnel.replaceChildren();
  const baseMax = Math.max(1, Number.isFinite(rawReturned) ? rawReturned : (Number.isFinite(totalUsable) ? totalUsable : 1));
  const steps = [
    { label: 'Raw upstream returned', val: rawReturned, color: '#38d9f5' },
    { label: 'Excluded (missing ID / invalid)', val: missingOrInvalid, color: '#f59e0b' },
    { label: 'Usable mean elements', val: totalUsable, color: '#34d399' },
    { label: 'Stale elements (>14 days old)', val: staleCount, color: '#fb7185' }
  ];
  for (const s of steps) {
    const row = document.createElement('div');
    row.className = 'obs-funnel-row';
    const meta = document.createElement('div');
    meta.className = 'obs-funnel-meta';
    const lbl = document.createElement('span');
    lbl.textContent = s.label;
    const num = document.createElement('strong');
    num.textContent = Number.isFinite(s.val) ? `${s.val.toLocaleString()} (${fmtPct(s.val, baseMax)})` : 'Unavailable';
    meta.append(lbl, num);

    const track = document.createElement('div');
    track.className = 'obs-bar-track';
    const fill = document.createElement('i');
    fill.style.background = s.color;
    fill.style.width = Number.isFinite(s.val) ? `${Math.max(1, Math.min(100, (s.val / baseMax) * 100)).toFixed(1)}%` : '0%';
    track.append(fill);

    row.append(meta, track);
    funnel.append(row);
  }
  el('accountingNote').textContent = Number.isFinite(missingIdCount) && missingIdCount > 0
    ? `${missingIdCount.toLocaleString()} upstream records had orbital elements present but lacked a catalogue identifier and were excluded from 3D propagation.`
    : 'Counts match the latest server ingestion accounting payload.';

  // Excluded record samples
  const exBody = el('excludedSamplesBody');
  exBody.replaceChildren();
  const samples = Array.isArray(acc.excludedSamples) ? acc.excludedSamples.slice(0, 15) : [];
  if (!samples.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3;
    td.textContent = 'No excluded samples recorded in the active snapshot.';
    tr.append(td);
    exBody.append(tr);
  } else {
    for (const s of samples) {
      const tr = document.createElement('tr');
      const tdId = document.createElement('td');
      tdId.textContent = s.id || 'UNKNOWN';
      const tdName = document.createElement('td');
      tdName.textContent = s.name || '—';
      const tdReason = document.createElement('td');
      tdReason.textContent = s.reason || 'Excluded during ingestion';
      tr.append(tdId, tdName, tdReason);
      exBody.append(tr);
    }
  }

  // Upstream Source Composition bars
  const srcBars = el('sourceBars');
  srcBars.replaceChildren();
  const sourcesEntries = Object.entries(sum.sources || {}).sort((a, b) => Number(b[1]) - Number(a[1]));
  if (!sourcesEntries.length) {
    const p = document.createElement('p');
    p.className = 'field-note';
    p.textContent = 'Per-source breakdown unavailable in current snapshot.';
    srcBars.append(p);
  } else {
    for (const [name, cnt] of sourcesEntries) {
      const row = document.createElement('div');
      row.className = 'obs-funnel-row';
      const meta = document.createElement('div');
      meta.className = 'obs-funnel-meta';
      const lbl = document.createElement('span');
      lbl.textContent = name.toUpperCase();
      const val = document.createElement('strong');
      val.textContent = `${fmtNum(cnt)} (${fmtPct(cnt, totalUsable)})`;
      meta.append(lbl, val);

      const track = document.createElement('div');
      track.className = 'obs-bar-track';
      const fill = document.createElement('i');
      fill.style.background = '#38d9f5';
      fill.style.width = `${Math.max(1, Math.min(100, (Number(cnt) / Math.max(1, totalUsable)) * 100)).toFixed(1)}%`;
      track.append(fill);
      row.append(meta, track);
      srcBars.append(row);
    }
  }

  // Discrepancy callout: provider-reported vs classified debris
  const discBox = el('debrisDiscrepancyBox');
  if (Number.isFinite(reportedDebris) && Number.isFinite(classifiedDebris) && reportedDebris !== classifiedDebris) {
    discBox.hidden = false;
    discBox.textContent = `Classification difference: upstream metadata reports ${reportedDebris.toLocaleString()} debris objects, whereas local type classification identifies ${classifiedDebris.toLocaleString()} DEBRIS entries (${Math.abs(reportedDebris - classifiedDebris).toLocaleString()} difference across unclassified/legacy naming conventions).`;
  } else {
    discBox.hidden = true;
  }

  // Skewness callout: mean vs median TLE age
  const skewBox = el('skewnessBox');
  if (Number.isFinite(meanAge) && Number.isFinite(medianAge) && meanAge > medianAge * 10) {
    skewBox.hidden = false;
    skewBox.textContent = `Age skewness notice: median element age is ${fmtAge(medianAge)}, while the mean is ${fmtAge(meanAge)}. A tail of stale/legacy orbital sets heavily pulls the average upward — check individual object epochs before drawing conclusions.`;
  } else {
    skewBox.hidden = true;
  }

  // Classification tables
  renderDistributionTable(el('objectTypesBody'), sum.objectTypes, totalUsable, new Set(['UNKNOWN', 'UNCLASSIFIED']));
  renderDistributionTable(el('statusesBody'), sum.statuses, totalUsable, new Set(['UNKNOWN']));

  // SOCRATES Data Quality panel
  const qGrid = el('socratesQualityGrid');
  qGrid.replaceChildren();
  const q = socratesQuality || { totalEvents: 0, pastTocaCount: 0, uncalibratedProbCount: 0, staleTleRefCount: 0 };
  const qCards = [
    { label: 'Mirrored Screening Events', value: fmtNum(q.totalEvents), note: 'Proximity alerts — not confirmed collisions' },
    { label: 'Past TOCA Timestamps', value: fmtNum(q.pastTocaCount), note: 'Time of closest approach earlier than current UTC', warn: q.pastTocaCount > 0 },
    { label: 'Uncalibrated Prob. Flags', value: fmtNum(q.uncalibratedProbCount), note: 'MAX_PROB ≥ 1 or DILUTION_THRESHOLD = 0', warn: q.uncalibratedProbCount > 0 },
    { label: 'Events w/ Stale TLE (>14d)', value: fmtNum(q.staleTleRefCount), note: 'Either object element age exceeds 14 days', warn: q.staleTleRefCount > 0 }
  ];
  for (const c of qCards) {
    const cell = document.createElement('div');
    cell.className = 'obs-q-cell';
    const lbl = document.createElement('span');
    lbl.className = 'ov-snap-label';
    lbl.textContent = c.label;
    const val = document.createElement('strong');
    val.className = c.warn ? 'obs-q-val obs-warn-text' : 'obs-q-val';
    val.textContent = c.value;
    const note = document.createElement('small');
    note.className = 'obs-q-note';
    note.textContent = c.note;
    cell.append(lbl, val, note);
    qGrid.append(cell);
  }
  el('socratesQualityNote').textContent = q.fetchedAt
    ? `SOCRATES mirror retrieved ${q.fetchedAt}. Proximity screening reports are not operational conjunction data messages (CDMs) and lack covariance ellipsoids.`
    : 'SOCRATES feed status unavailable.';
}

async function loadAll() {
  const alertBanner = el('obsAlertBanner');
  alertBanner.hidden = true;
  const warnings = [];

  const [sumRes, stRes, socRes] = await Promise.allSettled([
    fetch('/api/catalogue/summary', { signal: AbortSignal.timeout(12000) }),
    fetch('/api/catalogue/status', { signal: AbortSignal.timeout(10000) }),
    fetch('/api/socrates', { signal: AbortSignal.timeout(12000) })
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

  if (socRes.status === 'fulfilled' && socRes.value.ok) {
    socratesData = await socRes.value.json();
    socratesQuality = computeSocratesQuality(socratesData);
  } else {
    warnings.push('SOCRATES screening mirror unavailable.');
    socratesQuality = computeSocratesQuality(null);
  }

  if (warnings.length) {
    alertBanner.hidden = false;
    el('obsAlertText').textContent = warnings.join(' ');
  }

  render();
}

el('obsRefreshBtn')?.addEventListener('click', loadAll);
el('obsRetryBtn')?.addEventListener('click', loadAll);

el('obsExportBtn')?.addEventListener('click', () => {
  const sum = summaryData || {};
  const acc = sum.accounting || statusData?.accounting || {};
  const warnings = [];
  if (socratesQuality?.pastTocaCount > 0) warnings.push(`${socratesQuality.pastTocaCount} mirrored SOCRATES events have TOCA timestamps in the past.`);
  if (socratesQuality?.uncalibratedProbCount > 0) warnings.push(`${socratesQuality.uncalibratedProbCount} SOCRATES events show uncalibrated probability flags (MAX_PROB ≥ 1 or DILUTION_THRESHOLD = 0).`);
  if (Number(sum.staleTleCount) > 0) warnings.push(`${Number(sum.staleTleCount).toLocaleString()} usable records have element ages exceeding 14 days.`);
  if (Number(acc.missingIdCount) > 0) warnings.push(`${Number(acc.missingIdCount).toLocaleString()} upstream records were excluded for missing catalogue identifiers.`);

  openReportPreview({
    title: 'ORBITAL Data Quality & Uncertainty Report',
    analysisType: 'Data Observatory Audit',
    environment: 'observed',
    referenceFrame: 'TEME / GMST / UTC',
    provenance: [
      { label: 'Active Source', value: fmtSourceName(sum.source || statusData?.source) },
      { label: 'Retrieved At (UTC)', value: sum.fetchedAt || statusData?.fetchedAt || 'Unavailable' },
      { label: 'Source Updated At (UTC)', value: sum.sourceUpdatedAt || statusData?.sourceUpdatedAt || 'Unavailable' },
      { label: 'Median / Mean Element Age', value: `${fmtAge(sum.medianTleAgeHours)} / ${fmtAge(sum.meanTleAgeHours)}` }
    ],
    warnings,
    results: [
      { label: 'Raw Records Returned', value: fmtNum(acc.rawReturned), tag: 'Provider-Reported' },
      { label: 'Excluded (Missing ID / Invalid)', value: fmtNum(acc.missingOrInvalidElements), tag: 'Locally Calculated' },
      { label: 'Usable Mean-Element Sets', value: fmtNum(sum.totalObjects), tag: 'Provider-Reported' },
      { label: 'Stale Elements (>14d)', value: fmtNum(sum.staleTleCount), tag: 'Locally Calculated' },
      { label: 'Reported vs Classified Debris', value: `${fmtNum(sum.reportedDebrisCount)} vs ${fmtNum(sum.objectTypes?.DEBRIS)}`, tag: 'Provider-Reported' },
      { label: 'SOCRATES Alerts (Past TOCA)', value: socratesQuality ? `${socratesQuality.totalEvents} (${socratesQuality.pastTocaCount} past)` : 'Unavailable', tag: 'Provider-Reported' },
      { label: 'Untracked Small Debris / Covariance Pc', value: 'Unavailable', tag: 'Neutral' }
    ],
    assumptions: [
      'Counts reflect the active public catalogue snapshot mirrored via KeepTrack API V4 or CelesTrak GP.',
      'Mean orbital elements omit covariance matrices and cannot establish operational collision probability (Pc).',
      'No estimates are fabricated for untracked debris or observational coverage percentages.'
    ],
    aiAnalysis: lastAiAnalysis
  });
});

mountAiAnalyst(el('aiAnalyst'), {
  title: 'AI Orbital Analyst',
  subtitle: 'DATA QUALITY & UNCERTAINTY',
  mode: 'observatory',
  environment: 'observed',
  modes: [
    {
      key: 'observatory',
      label: 'Data Observatory',
      env: 'observed',
      presets: [
        'Explain the difference between Known, Estimated, and Unknown in this snapshot.',
        'Why is mean element age so much higher than median element age?',
        'What do the excluded records and SOCRATES quality flags imply?'
      ]
    },
    {
      key: 'general',
      label: 'Overview',
      env: 'observed',
      presets: [
        'What cannot be concluded from mean-element catalogues alone?'
      ]
    }
  ],
  getContext: () => ({
    source: summaryData?.source || statusData?.source || 'unavailable',
    dataState: statusData?.cacheHit ? 'cached' : (summaryData ? 'live' : 'unavailable'),
    referenceFrame: 'TEME / GMST / UTC',
    fetchedAt: summaryData?.fetchedAt || statusData?.fetchedAt || null,
    totalObjects: summaryData?.totalObjects ?? null,
    dataObservatory: {
      rawReturned: summaryData?.accounting?.rawReturned ?? statusData?.accounting?.rawReturned ?? null,
      missingIdCount: summaryData?.accounting?.missingIdCount ?? statusData?.accounting?.missingIdCount ?? null,
      usableElements: summaryData?.totalObjects ?? null,
      medianTleAgeHours: summaryData?.medianTleAgeHours ?? null,
      meanTleAgeHours: summaryData?.meanTleAgeHours ?? null,
      staleTleCount: summaryData?.staleTleCount ?? null,
      reportedDebrisCount: summaryData?.reportedDebrisCount ?? null,
      classifiedDebrisCount: summaryData?.objectTypes?.DEBRIS ?? null
    },
    knownSummary: summaryData?.sources || null,
    unknownGaps: [
      'Untracked sub-catalogue debris count',
      'Covariance matrices and operational CDM collision probabilities',
      'Real-time maneuver plans',
      'Multi-year historical trend time series'
    ],
    socratesQuality
  }),
  onAnalysisComplete: (analysis) => { lastAiAnalysis = analysis; }
});

loadAll();
