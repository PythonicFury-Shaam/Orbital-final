import { mountAiAnalyst } from './ai-analyst.js';
import { initOrbitalTransitions } from './orbital-transitions.js';
import { openReportPreview } from './report-export.js';
import {
  resolveObservatoryStatus,
  computeSocratesQuality,
  fmtPctOf,
  formatUtcTimestamp,
  FRESHNESS_DEFINITIONS
} from './observatory-status.js';
import { initExploreAndUnderstand, reportLearnInteraction, refreshLearnContext } from './learn-ui.js';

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
let summaryOk = false;
let statusOk = false;
let socratesOk = false;
let lastAiAnalysis = null;

function parseStrictFinite(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return NaN;
  if (typeof val === 'string' && val.trim() === '') return NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function fmtNum(val) {
  const n = parseStrictFinite(val);
  return Number.isFinite(n) ? n.toLocaleString() : 'Unavailable';
}

function fmtAge(hours) {
  const n = parseStrictFinite(hours);
  if (!Number.isFinite(n)) return 'Unavailable';
  return n < 48 ? `${n.toFixed(1)} h` : `${(n / 24).toFixed(1)} d (${n.toFixed(0)} h)`;
}

function fmtPct(part, total) {
  const p = parseStrictFinite(part);
  const t = parseStrictFinite(total);
  if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) return 'Unavailable';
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

function updateStatusBadge(resolved) {
  const pill = el('statusPill');
  pill.classList.remove('loading', 'warn', 'fallback', 'demo');
  if (resolved.pillClass) pill.classList.add(resolved.pillClass);
  el('statusText').textContent = resolved.label;
  if (resolved.reasons.length > 0) {
    pill.title = resolved.reasons.join(' ');
  } else {
    pill.title = `${fmtSourceName(resolved.source)} · ${fmtNum(resolved.totalObjects)} usable records`;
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
  const resolvedStatus = resolveObservatoryStatus({
    summary: summaryData,
    status: statusData,
    socrates: socratesData,
    summaryOk,
    statusOk,
    socratesOk
  });
  updateStatusBadge(resolvedStatus);

  // Use snapshot-aligned primary source only (never mix fields across unmatched snapshotIds)
  const useSummaryPrimary = resolvedStatus.provenanceSource !== 'status';
  const sum = summaryData || {};
  const st = statusData || {};
  const alignedSecondary = resolvedStatus.snapshotsMatched
    ? (useSummaryPrimary ? st : sum)
    : {};
  const activePayload = useSummaryPrimary ? sum : st;
  const acc = activePayload.accounting || alignedSecondary.accounting || {};
  const totalUsable = Number.isFinite(Number(resolvedStatus.totalObjects)) ? Number(resolvedStatus.totalObjects) : NaN;
  const rawReturned = Number(acc.rawReturned);
  const missingIdCount = Number(acc.missingIdCount);
  const missingOrInvalid = Number(acc.missingOrInvalidElements);
  const staleCount = Number(activePayload.staleTleCount ?? alignedSecondary.staleTleCount);
  const legacyCount = Number(activePayload.legacyTleCount ?? alignedSecondary.legacyTleCount);
  const reportedDebris = Number(activePayload.reportedDebrisCount ?? alignedSecondary.reportedDebrisCount);
  const classifiedDebris = Number(sum.objectTypes?.DEBRIS);
  const medianAge = Number(activePayload.medianTleAgeHours ?? alignedSecondary.medianTleAgeHours);
  const meanAge = Number(activePayload.meanTleAgeHours ?? alignedSecondary.meanTleAgeHours);
  const unknownStatusCount = Number(sum.statuses?.Unknown);
  const unknownTypeCount = Number(sum.objectTypes?.UNKNOWN);
  const fetchedAt = resolvedStatus.retrievedAt || resolvedStatus.fetchedAt || null;
  const revalidatedAt = resolvedStatus.revalidatedAt || null;

  // Live provenance strip
  const activeSource = resolvedStatus.source || (summaryData?.source !== 'pending-keeptrack' ? summaryData?.source : null) || null;
  const sourceUpdatedAt = resolvedStatus.sourceUpdatedAt || null;
  const sourceUpdatedSource = resolvedStatus.sourceUpdatedAtSource || null;
  const sourceUpdatedLabel = sourceUpdatedAt
    ? `${formatUtcTimestamp(sourceUpdatedAt)}${sourceUpdatedSource === 'http-last-modified' ? ' (HTTP Last-Modified)' : sourceUpdatedSource === 'api-metadata' ? ' (API metadata)' : ''}`
    : 'Unavailable (not reported by upstream)';
  const snapshotLabel = resolvedStatus.snapshotId
    ? `${resolvedStatus.snapshotId}${summaryOk && statusOk && !resolvedStatus.snapshotsMatched ? ' (endpoints not matched — using single source)' : ''}`
    : (summaryOk && statusOk ? 'Unavailable (endpoints not merged)' : 'Unavailable');
  const freshness = resolvedStatus.freshness;

  el('doSource').textContent = fmtSourceName(activeSource);
  el('doRaw').textContent = fmtNum(rawReturned);
  el('doUsable').textContent = fmtNum(totalUsable);
  el('doFetched').textContent = formatUtcTimestamp(fetchedAt);
  if (el('doSourceUpdated')) el('doSourceUpdated').textContent = formatUtcTimestamp(sourceUpdatedAt);
  if (el('doFreshness')) {
    el('doFreshness').textContent = freshness.state;
    el('doFreshness').title = freshness.definition;
  }

  // KNOWN pillar
  appendDlRows(el('knownDl'), [
    { label: 'Provider source', value: fmtSourceName(activeSource) },
    { label: 'Snapshot ID', value: snapshotLabel, tone: (summaryOk && statusOk && !resolvedStatus.snapshotsMatched) ? 'obs-warn-text' : '' },
    { label: 'Raw upstream records', value: fmtNum(rawReturned) },
    { label: 'Usable mean-element sets', value: fmtNum(totalUsable) },
    { label: 'Excluded (missing ID)', value: fmtNum(missingIdCount), tone: missingIdCount > 0 ? 'obs-warn-text' : '' },
    { label: 'TLE / OMM format counts', value: `${fmtNum(acc.tleRecords)} TLE · ${fmtNum(acc.ommRecords)} OMM` },
    { label: 'Provider-reported debris (/metrics)', value: fmtNum(reportedDebris) },
    { label: 'SOCRATES records mirrored', value: socratesQuality ? `${fmtNum(socratesQuality.totalEvents)} (${socratesQuality.upcomingTocaCount} upcoming, ${socratesQuality.pastTocaCount} historical)` : 'Unavailable' },
    { label: 'Retrieved by server (UTC)', value: formatUtcTimestamp(fetchedAt) },
    { label: 'Last revalidated (UTC)', value: revalidatedAt ? formatUtcTimestamp(revalidatedAt) : 'Not yet revalidated' },
    { label: 'Upstream source updated (UTC)', value: sourceUpdatedLabel, tone: !sourceUpdatedAt ? 'obs-warn-text' : '' }
  ]);

  // ESTIMATED pillar
  appendDlRows(el('estimatedDl'), [
    { label: 'Data freshness state', value: `${freshness.state} (source: ${freshness.sourceFreshness}, elements: ${freshness.elementFreshness}, retrieval: ${freshness.retrievalFreshness})`, tone: (freshness.state === 'STALE' || freshness.state === 'UNKNOWN') ? 'obs-warn-text' : '' },
    { label: 'Median element age', value: fmtAge(medianAge) },
    { label: 'Mean element age', value: fmtAge(meanAge), tone: (Number.isFinite(meanAge) && Number.isFinite(medianAge) && meanAge > medianAge * 10) ? 'obs-warn-text' : '' },
    { label: 'Stale elements (>14d)', value: Number.isFinite(staleCount) ? `${staleCount.toLocaleString()} (${fmtPctOf(staleCount, totalUsable, 'usable')})` : 'Unavailable', tone: staleCount > 0 ? 'obs-warn-text' : '' },
    { label: 'Legacy elements flagged', value: fmtNum(legacyCount) },
    { label: 'Classified DEBRIS count', value: fmtNum(classifiedDebris) },
    { label: 'Propagation frame', value: 'TEME / GMST / UTC (SGP4/SDP4)' },
    { label: 'LEO / MEO / GEO / HEO', value: sum.regimes ? `${fmtNum(sum.regimes.LEO)} / ${fmtNum(sum.regimes.MEO)} / ${fmtNum(sum.regimes.GEO)} / ${fmtNum(sum.regimes.HEO)}` : 'Unavailable' }
  ]);
  if (el('freshnessLegend')) {
    el('freshnessLegend').textContent = `Freshness rules — LIVE: ${FRESHNESS_DEFINITIONS.LIVE} RECENT: ${FRESHNESS_DEFINITIONS.RECENT} STALE: ${FRESHNESS_DEFINITIONS.STALE} UNKNOWN: ${FRESHNESS_DEFINITIONS.UNKNOWN}`;
  }

  // UNKNOWN pillar — strictly honest, zero invented figures
  appendDlRows(el('unknownDl'), [
    { label: 'Untracked small debris', value: 'Unavailable (not in catalogue)' },
    { label: 'Covariance / CDM Pc', value: 'Unavailable' },
    { label: 'Real-time maneuver plans', value: 'Unavailable' },
    { label: 'Atmospheric density error', value: 'Not quantified' },
    { label: 'Objects w/ UNKNOWN type', value: Number.isFinite(unknownTypeCount) ? `${unknownTypeCount.toLocaleString()} (${fmtPctOf(unknownTypeCount, totalUsable, 'usable')})` : 'Unavailable', tone: 'obs-warn-text' },
    { label: 'Objects w/ Unknown status', value: Number.isFinite(unknownStatusCount) ? `${unknownStatusCount.toLocaleString()} (${fmtPctOf(unknownStatusCount, totalUsable, 'usable')})` : 'Unavailable', tone: 'obs-warn-text' },
    { label: 'Multi-year history series', value: 'Unavailable from active feed' }
  ]);

  // Ingestion Accounting Funnel — explicit denominator for each row (raw vs usable)
  const funnel = el('accountingFunnel');
  funnel.replaceChildren();
  const hasRaw = Number.isFinite(rawReturned) && rawReturned > 0;
  const hasUsable = Number.isFinite(totalUsable) && totalUsable > 0;
  const steps = [
    { label: 'Raw upstream returned', val: rawReturned, denom: rawReturned, denomLabel: 'raw', color: '#38d9f5', hasDenom: hasRaw },
    { label: 'Excluded (missing ID / invalid)', val: missingOrInvalid, denom: rawReturned, denomLabel: 'raw', color: '#f59e0b', hasDenom: hasRaw },
    { label: 'Usable mean elements', val: totalUsable, denom: rawReturned, denomLabel: 'raw', color: '#34d399', hasDenom: hasRaw },
    { label: 'Stale elements (>14 days old)', val: staleCount, denom: totalUsable, denomLabel: 'usable', color: '#fb7185', hasDenom: hasUsable }
  ];
  for (const s of steps) {
    const row = document.createElement('div');
    row.className = 'obs-funnel-row';
    const meta = document.createElement('div');
    meta.className = 'obs-funnel-meta';
    const lbl = document.createElement('span');
    lbl.textContent = s.label;
    const num = document.createElement('strong');
    num.textContent = Number.isFinite(s.val)
      ? `${s.val.toLocaleString()} (${s.hasDenom ? fmtPctOf(s.val, s.denom, s.denomLabel) : 'Unavailable'})`
      : 'Unavailable';
    meta.append(lbl, num);

    const track = document.createElement('div');
    track.className = 'obs-bar-track';
    const fill = document.createElement('i');
    fill.style.background = s.color;
    fill.style.width = Number.isFinite(s.val) && s.hasDenom
      ? `${Math.max(1, Math.min(100, (s.val / s.denom) * 100)).toFixed(1)}%`
      : '0%';
    track.append(fill);

    row.append(meta, track);
    funnel.append(row);
  }
  el('accountingNote').textContent = Number.isFinite(missingIdCount) && missingIdCount > 0
    ? `Ingestion shares use raw records (${fmtNum(rawReturned)}) as denominator; stale-element share uses usable records (${fmtNum(totalUsable)}). ${missingIdCount.toLocaleString()} upstream records had orbital elements present but lacked a catalogue identifier and were excluded from 3D propagation.`
    : `Ingestion shares use raw records (${fmtNum(rawReturned)}) as denominator; stale-element share uses usable records (${fmtNum(totalUsable)}).`;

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
      val.textContent = `${fmtNum(cnt)} (${fmtPctOf(cnt, totalUsable, 'usable')})`;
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

  // Discrepancy callout: strictly grounded in actual server endpoints and scopes
  const discBox = el('debrisDiscrepancyBox');
  if (Number.isFinite(reportedDebris) && Number.isFinite(classifiedDebris) && reportedDebris !== classifiedDebris) {
    discBox.hidden = false;
    const diff = Math.abs(reportedDebris - classifiedDebris);
    const unclassifiedTotal = (Number.isFinite(unknownTypeCount) ? unknownTypeCount : 0) + (Number.isFinite(Number(sum.objectTypes?.UNCLASSIFIED)) ? Number(sum.objectTypes.UNCLASSIFIED) : 0);
    discBox.textContent = `Count scope difference (${diff.toLocaleString()}): separate upstream endpoint /v4/metrics/debris/count reports ${reportedDebris.toLocaleString()} debris objects, whereas local type classification of the ${fmtNum(totalUsable)} usable /v4/sats/brief records yields ${classifiedDebris.toLocaleString()} DEBRIS entries. Because ${fmtNum(missingIdCount)} raw records were excluded for missing catalogue identifiers and ${unclassifiedTotal.toLocaleString()} usable records are typed UNKNOWN/UNCLASSIFIED, the exact cause of the ${diff.toLocaleString()} difference cannot be confirmed from this snapshot alone.`;
  } else {
    discBox.hidden = true;
  }

  // Skewness callout: mean vs median TLE age (preserved)
  const skewBox = el('skewnessBox');
  if (Number.isFinite(meanAge) && Number.isFinite(medianAge) && meanAge > medianAge * 10) {
    skewBox.hidden = false;
    skewBox.textContent = `Age skewness notice: median element age is ${fmtAge(medianAge)}, while the mean is ${fmtAge(meanAge)}. A tail of stale/legacy orbital sets heavily pulls the average upward — check individual object epochs before drawing conclusions.`;
  } else {
    skewBox.hidden = true;
  }

  // Classification tables with explicit denominator headers
  const usableLabel = Number.isFinite(totalUsable) ? `Share of Usable (${totalUsable.toLocaleString()})` : 'Share of Usable';
  const otTh = el('objectTypesShareTh');
  const stTh = el('statusesShareTh');
  if (otTh) otTh.textContent = usableLabel;
  if (stTh) stTh.textContent = usableLabel;
  renderDistributionTable(el('objectTypesBody'), sum.objectTypes, totalUsable, new Set(['UNKNOWN', 'UNCLASSIFIED']));
  renderDistributionTable(el('statusesBody'), sum.statuses, totalUsable, new Set(['UNKNOWN']));

  // SOCRATES Temporal & Data Quality panel (separates historical from upcoming events)
  const qGrid = el('socratesQualityGrid');
  qGrid.replaceChildren();
  const q = socratesQuality || { totalEvents: 0, pastTocaCount: 0, upcomingTocaCount: 0, missingTocaCount: 0, uncalibratedProbCount: 0, staleTleRefCount: 0 };
  const qCards = [
    { label: 'Upcoming (Forward-Looking)', value: fmtNum(q.upcomingTocaCount), note: 'TOCA ≥ current UTC · proximity alerts, not collisions' },
    { label: 'Historical (Past TOCA)', value: fmtNum(q.pastTocaCount), note: 'TOCA earlier than current UTC — not active alerts', warn: q.pastTocaCount > 0 },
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
  if (q.totalEvents > 0 && q.upcomingTocaCount === 0 && q.pastTocaCount > 0) {
    const range = q.earliestToca && q.latestToca ? ` (${q.earliestToca.slice(0, 16).replace('T', ' ')}Z – ${q.latestToca.slice(0, 16).replace('T', ' ')}Z)` : '';
    el('socratesQualityNote').textContent = `Historical snapshot only: all ${q.totalEvents} mirrored SOCRATES records have past TOCA timestamps${range} and zero upcoming forward-looking alerts are present. Retrieved ${q.fetchedAt || 'Unknown'}. Not operational CDMs; no covariance ellipsoids.`;
  } else if (q.totalEvents > 0) {
    el('socratesQualityNote').textContent = `Mirrored ${q.totalEvents} SOCRATES records (${q.upcomingTocaCount} upcoming, ${q.pastTocaCount} historical${q.missingTocaCount ? `, ${q.missingTocaCount} missing TOCA` : ''}). Retrieved ${q.fetchedAt || 'Unknown'}. Proximity screening reports are not operational CDMs and lack covariance ellipsoids.`;
  } else if (q.fetchedAt) {
    el('socratesQualityNote').textContent = `SOCRATES mirror retrieved ${q.fetchedAt} with 0 events. Not operational CDMs.`;
  } else {
    el('socratesQualityNote').textContent = 'SOCRATES feed unavailable.';
  }
}

async function loadAll() {
  const alertBanner = el('obsAlertBanner');
  alertBanner.hidden = true;
  const warnings = [];
  summaryOk = false;
  statusOk = false;
  socratesOk = false;

  const [sumRes, stRes, socRes] = await Promise.allSettled([
    fetch('/api/catalogue/summary', { signal: AbortSignal.timeout(12000) }),
    fetch('/api/catalogue/status', { signal: AbortSignal.timeout(10000) }),
    fetch('/api/socrates', { signal: AbortSignal.timeout(12000) })
  ]);

  if (sumRes.status === 'fulfilled' && sumRes.value.ok) {
    summaryData = await sumRes.value.json();
    summaryOk = true;
  } else {
    summaryData = null;
    warnings.push('Catalogue summary endpoint unavailable.');
  }

  if (stRes.status === 'fulfilled' && stRes.value.ok) {
    statusData = await stRes.value.json();
    statusOk = true;
  } else {
    statusData = null;
    warnings.push('Catalogue status endpoint unavailable.');
  }

  if (socRes.status === 'fulfilled' && socRes.value.ok) {
    socratesData = await socRes.value.json();
    socratesOk = socratesData?.source !== 'unavailable';
    socratesQuality = computeSocratesQuality(socratesData);
  } else {
    socratesData = null;
    socratesOk = false;
    warnings.push('SOCRATES screening mirror unavailable.');
    socratesQuality = computeSocratesQuality(null);
  }

  if (warnings.length) {
    alertBanner.hidden = false;
    el('obsAlertText').textContent = warnings.join(' ');
  }

  render();
  refreshLearnContext();
}

el('obsRefreshBtn')?.addEventListener('click', loadAll);
el('obsRetryBtn')?.addEventListener('click', loadAll);

el('obsExportBtn')?.addEventListener('click', () => {
  const resolved = resolveObservatoryStatus({
    summary: summaryData,
    status: statusData,
    socrates: socratesData,
    summaryOk,
    statusOk,
    socratesOk
  });
  const sum = summaryData || {};
  const alignedStatus = resolved.snapshotsMatched ? (statusData || {}) : {};
  const acc = (resolved.provenanceSource === 'status' ? (statusData?.accounting || {}) : (sum.accounting || alignedStatus.accounting || {}));
  const warnings = [];
  if (socratesQuality?.pastTocaCount > 0) warnings.push(`${socratesQuality.pastTocaCount} mirrored SOCRATES events have TOCA timestamps in the past.`);
  if (socratesQuality?.uncalibratedProbCount > 0) warnings.push(`${socratesQuality.uncalibratedProbCount} SOCRATES events show uncalibrated probability flags (MAX_PROB ≥ 1 or DILUTION_THRESHOLD = 0).`);
  if (Number(sum.staleTleCount) > 0) warnings.push(`${Number(sum.staleTleCount).toLocaleString()} usable records have element ages exceeding 14 days.`);
  if (Number(acc.missingIdCount) > 0) warnings.push(`${Number(acc.missingIdCount).toLocaleString()} upstream records were excluded for missing catalogue identifiers.`);
  if (summaryOk && statusOk && !resolved.snapshotsMatched) warnings.push('Summary and status responses could not be verified as the same snapshot ID; secondary endpoint fields were not merged.');

  openReportPreview({
    title: 'ORBITAL Data Quality & Uncertainty Report',
    analysisType: 'Data Observatory Audit',
    environment: 'observed',
    referenceFrame: 'TEME / GMST / UTC',
    provenance: [
      { label: 'Overall Snapshot Status', value: resolved.label },
      { label: 'Snapshot ID', value: resolved.snapshotId || 'Unavailable' },
      { label: 'Freshness Classification', value: `${resolved.freshness.state} (source: ${resolved.freshness.sourceFreshness}, elements: ${resolved.freshness.elementFreshness}, retrieval: ${resolved.freshness.retrievalFreshness})` },
      { label: 'Active Source', value: fmtSourceName(resolved.source) },
      { label: 'Retrieved At (UTC)', value: formatUtcTimestamp(resolved.retrievedAt || resolved.fetchedAt) },
      { label: 'Last Revalidated (UTC)', value: resolved.revalidatedAt ? formatUtcTimestamp(resolved.revalidatedAt) : 'Not yet revalidated' },
      { label: 'Upstream Source Updated At (UTC)', value: formatUtcTimestamp(resolved.sourceUpdatedAt) },
      { label: 'Median / Mean Element Age', value: `${fmtAge(sum.medianTleAgeHours)} / ${fmtAge(sum.meanTleAgeHours)}` }
    ],
    warnings,
    results: [
      { label: 'Raw Records Returned', value: fmtNum(acc.rawReturned), tag: 'Provider-Reported' },
      { label: 'Excluded (Missing ID / Invalid)', value: `${fmtNum(acc.missingOrInvalidElements)} (${fmtPctOf(acc.missingOrInvalidElements, acc.rawReturned, 'raw')})`, tag: 'Locally Calculated' },
      { label: 'Usable Mean-Element Sets', value: `${fmtNum(sum.totalObjects)} (${fmtPctOf(sum.totalObjects, acc.rawReturned, 'raw')})`, tag: 'Provider-Reported' },
      { label: 'Stale Elements (>14d)', value: `${fmtNum(sum.staleTleCount)} (${fmtPctOf(sum.staleTleCount, sum.totalObjects, 'usable')})`, tag: 'Locally Calculated' },
      { label: 'Reported (/metrics) vs Classified Debris', value: `${fmtNum(sum.reportedDebrisCount)} vs ${fmtNum(sum.objectTypes?.DEBRIS)}`, tag: 'Provider-Reported' },
      { label: 'SOCRATES Records (Upcoming / Historical)', value: socratesQuality ? `${socratesQuality.totalEvents} (${socratesQuality.upcomingTocaCount} upcoming, ${socratesQuality.pastTocaCount} historical)` : 'Unavailable', tag: 'Provider-Reported' },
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
  getContext: () => {
    const resolved = resolveObservatoryStatus({
      summary: summaryData,
      status: statusData,
      socrates: socratesData,
      summaryOk,
      statusOk,
      socratesOk
    });
    const alignedStatus = resolved.snapshotsMatched ? statusData : null;
    const acc = resolved.provenanceSource === 'status'
      ? (statusData?.accounting || null)
      : (summaryData?.accounting || alignedStatus?.accounting || null);
    return {
      source: resolved.source || 'unavailable',
      dataState: resolved.state,
      referenceFrame: 'TEME / GMST / UTC',
      snapshotId: resolved.snapshotId || null,
      snapshotsMatched: Boolean(resolved.snapshotsMatched),
      fetchedAt: resolved.retrievedAt || resolved.fetchedAt || null,
      revalidatedAt: resolved.revalidatedAt || null,
      sourceUpdatedAt: resolved.sourceUpdatedAt || null,
      totalObjects: resolved.totalObjects,
      dataObservatory: {
        rawReturned: acc?.rawReturned ?? null,
        missingIdCount: acc?.missingIdCount ?? null,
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
    };
  },
  onAnalysisComplete: (analysis) => { lastAiAnalysis = analysis; }
});

initExploreAndUnderstand({
  module: 'observatory',
  getLiveContext: () => {
    const resolved = resolveObservatoryStatus({
      summary: summaryData,
      status: statusData,
      socrates: socratesData,
      summaryOk,
      statusOk,
      socratesOk
    });
    return {
      source: fmtSourceName(resolved.source),
      freshnessState: resolved.freshness?.state || 'UNKNOWN',
      usable: Number.isFinite(Number(resolved.totalObjects)) ? Number(resolved.totalObjects) : null
    };
  }
});

// Interactive Learn inspection hooks for Data Observatory pillars, funnel & tables
[
  ['.pillar-known', 'known'],
  ['.pillar-estimated', 'estimated'],
  ['.pillar-unknown', 'unknown'],
  ['#accountingFunnel', 'funnel'],
  ['#sourceBars', 'sources'],
  ['#objectTypesBody', 'types'],
  ['#statusesBody', 'statuses'],
  ['#socratesQualityGrid', 'socrates']
].forEach(([sel, section]) => {
  const node = document.querySelector?.(sel);
  node?.addEventListener?.('click', () => {
    if (document.documentElement?.getAttribute?.('data-learn-mode') === 'learn') {
      reportLearnInteraction('card-inspected', { section });
    }
  });
});

loadAll();
