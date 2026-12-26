// Pure data-integrity helpers for Traffic Analysis (Active Payload counts and Conjunction Screening provenance).
// Zero DOM or external dependencies so the exact same logic runs in browsers and Node tests.

export const CONJUNCTION_COMPARISON_NOTE =
  'Differences between provider-reported SOCRATES results and locally calculated SGP4/SDP4 results may reflect different orbital element epochs, upstream catalogue inputs, propagation implementations, or screening time intervals. Neither metric provides a covariance-backed operational collision probability (Pc).';

const KNOWN_PAYLOAD_STATUS_KEYS = new Map([
  ['Operational', 'operational'],
  ['Partially Operational', 'partiallyOperational'],
  ['Backup / Standby', 'backupStandby'],
  ['Spare', 'spare'],
  ['Extended Mission', 'extendedMission'],
  ['Defunct', 'defunct'],
  ['Inactive', 'inactive'],
  ['Unknown', 'unknown']
]);

/**
 * Classifies PAYLOAD records explicitly across every canonical status produced by server/classify.js
 * without silently treating Unknown, missing, reserve, partial, or unrecognized statuses as Operational.
 */
export function computePayloadStatusBreakdown(objects) {
  const list = Array.isArray(objects) ? objects : [];
  const counts = {
    totalObjects: list.length,
    totalPayloads: 0,
    nonPayloadCount: 0,
    operational: 0,
    partiallyOperational: 0,
    backupStandby: 0,
    spare: 0,
    extendedMission: 0,
    defunct: 0,
    inactive: 0,
    unknown: 0,
    missing: 0,
    other: 0,
    otherStatuses: {}
  };

  for (const obj of list) {
    if (!obj || obj.objectType !== 'PAYLOAD') {
      counts.nonPayloadCount += 1;
      continue;
    }
    counts.totalPayloads += 1;

    const raw = typeof obj.status === 'string' ? obj.status.trim() : '';
    if (!raw) {
      counts.missing += 1;
      continue;
    }

    const mappedKey = KNOWN_PAYLOAD_STATUS_KEYS.get(raw);
    if (mappedKey) {
      counts[mappedKey] += 1;
      continue;
    }

    counts.other += 1;
    counts.otherStatuses[raw] = (counts.otherStatuses[raw] || 0) + 1;
  }

  const confirmedOperational = counts.operational;
  const limitedOrReserve = counts.partiallyOperational + counts.backupStandby + counts.spare + counts.extendedMission;
  const confirmedNonOperational = counts.defunct + counts.inactive;
  const uncertainStatus = counts.unknown + counts.missing + counts.other;

  return {
    ...counts,
    confirmedOperational,
    limitedOrReserve,
    confirmedNonOperational,
    uncertainStatus,
    reconciles: (confirmedOperational + limitedOrReserve + confirmedNonOperational + uncertainStatus) === counts.totalPayloads
  };
}

export function formatPayloadBreakdownSummary(breakdown) {
  if (!breakdown || !Number.isFinite(breakdown.totalPayloads)) return '';
  if (breakdown.totalPayloads === 0) return '0 payloads in snapshot';
  const parts = [
    `${breakdown.confirmedOperational.toLocaleString()} confirmed operational`
  ];
  if (breakdown.limitedOrReserve > 0) {
    parts.push(`${breakdown.limitedOrReserve.toLocaleString()} partial/reserve/extended`);
  }
  if (breakdown.confirmedNonOperational > 0) {
    parts.push(`${breakdown.confirmedNonOperational.toLocaleString()} defunct/inactive`);
  }
  if (breakdown.uncertainStatus > 0) {
    parts.push(`${breakdown.uncertainStatus.toLocaleString()} unknown/missing`);
  }
  return parts.join(' · ');
}

function toFiniteNumber(val) {
  if (val === null || val === undefined) return NaN;
  if (typeof val === 'string' && val.trim() === '') return NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function toValidDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isFinite(d.getTime()) ? d : null;
}

function formatUtcIso(value) {
  const d = toValidDate(value);
  return d ? d.toISOString() : null;
}

export function isUncalibratedSocratesProb(ev) {
  if (!ev) return false;
  const maxProb = toFiniteNumber(ev.MAX_PROB ?? ev.maxProb);
  const dil = toFiniteNumber(ev.DILUTION_THRESHOLD ?? ev.dilutionThreshold);
  return (Number.isFinite(maxProb) && maxProb >= 1) || dil === 0;
}

export function formatSocratesProbability(ev, { compact = false } = {}) {
  const maxProb = toFiniteNumber(ev?.MAX_PROB ?? ev?.maxProb);
  const dil = toFiniteNumber(ev?.DILUTION_THRESHOLD ?? ev?.dilutionThreshold);
  const uncalibrated = (Number.isFinite(maxProb) && maxProb >= 1) || dil === 0;

  if (!Number.isFinite(maxProb)) {
    return uncalibrated
      ? (compact ? 'Uncal. screening' : 'Unavailable (uncalibrated dilution flag; not CDM Pc)')
      : (compact ? 'Unavailable' : 'Unavailable (no MAX_PROB reported)');
  }

  const formattedNum = maxProb >= 0.01 ? maxProb.toFixed(compact ? 2 : 3) : maxProb.toExponential(compact ? 1 : 2);
  if (uncalibrated) {
    return compact
      ? `${formattedNum} [uncal.]`
      : `${formattedNum} (unitless MAX_PROB; uncalibrated — not operational Pc)`;
  }
  return compact
    ? `${formattedNum} (unitless)`
    : `${formattedNum} (unitless screening metric — not operational CDM Pc)`;
}

/**
 * Extracts explicit provider-reported provenance for a SOCRATES event without inventing absent metadata.
 */
export function buildSocratesProvenance(ev, { socratesMeta = null, formatDateTime = null } = {}) {
  if (!ev) return null;
  const fmtDt = (val) => {
    const d = toValidDate(val);
    if (!d) return 'Unavailable';
    return typeof formatDateTime === 'function' ? formatDateTime(d) : d.toISOString();
  };

  const tcaRaw = ev.TOCA ?? ev.TCA ?? ev.tca ?? null;
  const tcaDate = toValidDate(tcaRaw);
  const minRangeKm = toFiniteNumber(ev.MIN_RNG ?? ev.minRange);
  const relSpeedKmS = toFiniteNumber(ev.REL_SPEED ?? ev.relSpeed);
  const maxProb = toFiniteNumber(ev.MAX_PROB ?? ev.maxProb);
  const dilRaw = ev.DILUTION_THRESHOLD ?? ev.dilutionThreshold;
  const dilVal = toFiniteNumber(dilRaw);
  const age1 = toFiniteNumber(ev.SAT1_AGE_OF_TLE ?? ev.sat1AgeDays);
  const age2 = toFiniteNumber(ev.SAT2_AGE_OF_TLE ?? ev.sat2AgeDays);

  const epoch1Iso = formatUtcIso(ev.SAT1_EPOCH ?? ev.sat1Epoch);
  const epoch2Iso = formatUtcIso(ev.SAT2_EPOCH ?? ev.sat2Epoch);
  const screeningWindow = typeof ev.SCREENING_WINDOW === 'string' && ev.SCREENING_WINDOW.trim()
    ? ev.SCREENING_WINDOW.trim()
    : null;
  const sourceLabel = socratesMeta?.source === 'keeptrack-socrates'
    ? 'KeepTrack V4 SOCRATES (/v4/socrates/latest)'
    : (typeof socratesMeta?.source === 'string' && socratesMeta.source.trim()
      ? socratesMeta.source.trim()
      : 'Unavailable');
  const retrievedIso = formatUtcIso(socratesMeta?.fetchedAt);

  let epochSummary;
  if (epoch1Iso || epoch2Iso) {
    epochSummary = `1: ${epoch1Iso ? fmtDt(epoch1Iso) : 'Unavailable'} · 2: ${epoch2Iso ? fmtDt(epoch2Iso) : 'Unavailable'}`;
  } else if (Number.isFinite(age1) || Number.isFinite(age2)) {
    const a1 = Number.isFinite(age1) ? `${age1.toFixed(1)}d` : 'Unavailable';
    const a2 = Number.isFinite(age2) ? `${age2.toFixed(1)}d` : 'Unavailable';
    epochSummary = `Epoch timestamps unavailable (reported TLE age: ${a1} / ${a2})`;
  } else {
    epochSummary = 'Unavailable';
  }

  return {
    origin: 'provider-reported',
    source: sourceLabel,
    retrievedAt: retrievedIso,
    retrievedLabel: retrievedIso ? fmtDt(retrievedIso) : 'Unavailable',
    tocaIso: tcaDate ? tcaDate.toISOString() : null,
    tocaLabel: tcaDate ? fmtDt(tcaDate) : 'Unavailable',
    minRangeKm: Number.isFinite(minRangeKm) && minRangeKm >= 0 ? minRangeKm : null,
    minRangeLabel: Number.isFinite(minRangeKm) && minRangeKm >= 0 ? `${minRangeKm.toFixed(3)} km` : 'Unavailable',
    relSpeedKmS: Number.isFinite(relSpeedKmS) && relSpeedKmS >= 0 ? relSpeedKmS : null,
    relSpeedLabel: Number.isFinite(relSpeedKmS) && relSpeedKmS >= 0 ? `${relSpeedKmS.toFixed(3)} km/s` : 'Unavailable',
    maxProb: Number.isFinite(maxProb) ? maxProb : null,
    dilutionThreshold: Number.isFinite(dilVal) ? dilVal : null,
    dilutionLabel: Number.isFinite(dilVal) ? String(dilVal) : 'Unavailable',
    uncalibrated: isUncalibratedSocratesProb(ev),
    probabilityLabel: formatSocratesProbability(ev, { compact: false }),
    tleAge1Days: Number.isFinite(age1) ? age1 : null,
    tleAge2Days: Number.isFinite(age2) ? age2 : null,
    epochSummary,
    screeningIntervalLabel: screeningWindow || 'Unavailable (not specified in provider feed)'
  };
}

/**
 * Extracts explicit provenance for a locally computed SGP4/SDP4 closest-approach result.
 */
export function buildLocalScreeningProvenance({
  objA = null,
  objB = null,
  caResult = null,
  windowStart = null,
  windowHours = null,
  referenceFrame = 'TEME / GMST / UTC',
  computedAt = null,
  catalogSource = null,
  formatDateTime = null
} = {}) {
  const fmtDt = (val) => {
    const d = toValidDate(val);
    if (!d) return 'Unavailable';
    return typeof formatDateTime === 'function' ? formatDateTime(d) : d.toISOString();
  };

  const epochA = formatUtcIso(objA?.epoch);
  const epochB = formatUtcIso(objB?.epoch);
  const startDate = toValidDate(windowStart);
  const hours = toFiniteNumber(windowHours);
  const endDate = startDate && Number.isFinite(hours) && hours > 0
    ? new Date(startDate.getTime() + hours * 3600000)
    : null;
  const meta = caResult?.searchMeta || null;
  const stepSec = toFiniteNumber(meta?.searchResolutionSeconds);
  const samples = toFiniteNumber(meta?.sampleCount);

  let screeningIntervalLabel = 'Unavailable';
  if (startDate && endDate) {
    const details = [`${hours}h`];
    if (Number.isFinite(stepSec) && stepSec > 0) details.push(`~${stepSec.toFixed(0)}s step`);
    if (Number.isFinite(samples) && samples > 0) details.push(`${samples} samples`);
    screeningIntervalLabel = `${fmtDt(startDate)} → ${fmtDt(endDate)} (${details.join(', ')})`;
  }

  const computedIso = formatUtcIso(computedAt);
  const closest = caResult?.closest || null;
  const sepKm = toFiniteNumber(closest?.separationKm);
  const relSpeed = toFiniteNumber(closest?.relativeVelocityKmS);
  const tcaDate = toValidDate(closest?.date);

  return {
    origin: 'locally-calculated',
    method: `Local SGP4/SDP4 geometric screening (${catalogSource || 'loaded catalogue'})`,
    referenceFrame: referenceFrame || 'Unavailable',
    computedAt: computedIso,
    computedLabel: computedIso ? fmtDt(computedIso) : 'Unavailable',
    epochA,
    epochB,
    epochSummary: `A: ${epochA ? fmtDt(epochA) : 'Unavailable'} · B: ${epochB ? fmtDt(epochB) : 'Unavailable'}`,
    screeningIntervalLabel,
    tcaIso: tcaDate ? tcaDate.toISOString() : null,
    tcaLabel: tcaDate ? fmtDt(tcaDate) : 'Unavailable',
    minDistanceKm: Number.isFinite(sepKm) ? sepKm : null,
    minDistanceLabel: Number.isFinite(sepKm) ? `${sepKm.toFixed(3)} km` : 'Unavailable',
    relSpeedKmS: Number.isFinite(relSpeed) ? relSpeed : null,
    relSpeedLabel: Number.isFinite(relSpeed) ? `${relSpeed.toFixed(3)} km/s` : 'Unavailable',
    probabilityLabel: 'Not computed (covariance unavailable — geometric screening only)'
  };
}
