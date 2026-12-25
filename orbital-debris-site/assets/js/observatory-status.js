// Pure status, denominator, and SOCRATES diagnostic helpers for the Data Observatory.
// Zero DOM or external dependencies so the exact same logic runs in browsers and Node tests.

const VALID_CATALOGUE_SOURCES = new Set(['keeptrack', 'celestrak-fallback']);
const HOUR_MS = 3600000;
const MAX_FUTURE_SKEW_MS = HOUR_MS;

export const FRESHNESS_THRESHOLDS = {
  liveMaxAgeHours: 6,
  recentMaxAgeHours: 24,
  retrievalRecentHours: 2,
  elementRecentMedianHours: 72,
  elementStaleDays: 14,
  elementStaleMedianHours: 14 * 24,
  elementStaleShareThreshold: 0.25
};

export const FRESHNESS_DEFINITIONS = {
  LIVE: 'Upstream sourceUpdatedAt is within 6 hours and orbital elements are not predominantly stale (median ≤ 72h, < 25% older than 14d).',
  RECENT: 'Upstream sourceUpdatedAt is 6–24 hours old, or median element age is 3–14 days, without exceeding stale thresholds.',
  STALE: 'Upstream sourceUpdatedAt is older than 24 hours, median element age exceeds 14 days, or ≥ 25% of usable elements are older than 14 days.',
  UNKNOWN: 'Upstream sourceUpdatedAt is unavailable or invalid and element ages do not establish staleness. Retrieval time is never substituted.'
};

export function parseValidIsoTimestamp(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  const text = String(value).trim();
  if (!text) return null;
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function formatUtcTimestamp(value) {
  const iso = parseValidIsoTimestamp(value);
  return iso ? `${iso.slice(0, 19).replace('T', ' ')}Z` : 'Unavailable';
}

export function classifyDataFreshness({
  fetchedAt = null,
  sourceUpdatedAt = null,
  cacheHit = false,
  medianTleAgeHours = null,
  staleTleCount = null,
  totalObjects = null,
  nowMs = Date.now()
} = {}) {
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const fetchedIso = parseValidIsoTimestamp(fetchedAt);
  const sourceIso = parseValidIsoTimestamp(sourceUpdatedAt);
  const fetchedAgeHours = fetchedIso ? (safeNowMs - Date.parse(fetchedIso)) / HOUR_MS : null;
  const sourceAgeHours = sourceIso ? (safeNowMs - Date.parse(sourceIso)) / HOUR_MS : null;
  const sourceFutureSkew = sourceIso ? (Date.parse(sourceIso) - safeNowMs) > MAX_FUTURE_SKEW_MS : false;

  const medianNum = (medianTleAgeHours === null || medianTleAgeHours === undefined || medianTleAgeHours === '')
    ? NaN
    : Number(medianTleAgeHours);
  const staleNum = (staleTleCount === null || staleTleCount === undefined || staleTleCount === '')
    ? NaN
    : Number(staleTleCount);
  const totalNum = (totalObjects === null || totalObjects === undefined || totalObjects === '')
    ? NaN
    : Number(totalObjects);
  const staleShare = (Number.isFinite(staleNum) && Number.isFinite(totalNum) && totalNum > 0)
    ? staleNum / totalNum
    : null;

  // 1. Retrieval freshness (when our server fetched/revalidated the snapshot — NOT upstream data age)
  let retrievalFreshness = 'UNKNOWN';
  if (fetchedAgeHours !== null && fetchedAgeHours >= -1) {
    const clampedAge = Math.max(0, fetchedAgeHours);
    if (clampedAge <= FRESHNESS_THRESHOLDS.retrievalRecentHours) retrievalFreshness = 'RECENT';
    else if (clampedAge <= FRESHNESS_THRESHOLDS.recentMaxAgeHours) retrievalFreshness = 'AGING';
    else retrievalFreshness = 'STALE';
  }

  // 2. Upstream source update freshness (strictly from sourceUpdatedAt — NEVER from fetchedAt)
  let sourceFreshness = 'UNKNOWN';
  const reasons = [];
  if (!sourceIso) {
    reasons.push('Upstream source update timestamp is unavailable; retrieval time is not substituted.');
  } else if (sourceFutureSkew) {
    reasons.push('Upstream source update timestamp is more than 1 hour in the future and treated as unknown.');
  } else {
    const ageH = Math.max(0, sourceAgeHours);
    if (ageH <= FRESHNESS_THRESHOLDS.liveMaxAgeHours) {
      sourceFreshness = 'LIVE';
    } else if (ageH <= FRESHNESS_THRESHOLDS.recentMaxAgeHours) {
      sourceFreshness = 'RECENT';
      reasons.push(`Upstream source data was updated ${ageH.toFixed(1)}h ago.`);
    } else {
      sourceFreshness = 'STALE';
      reasons.push(`Upstream source data is stale (updated ${(ageH / 24).toFixed(1)}d / ${ageH.toFixed(1)}h ago).`);
    }
  }

  // 3. Orbital element epoch freshness (median age and >14d stale share)
  let elementFreshness = 'UNKNOWN';
  const hasMedian = Number.isFinite(medianNum) && medianNum >= 0;
  const hasStaleShare = staleShare !== null;
  if (hasMedian || hasStaleShare) {
    if (
      (hasMedian && medianNum > FRESHNESS_THRESHOLDS.elementStaleMedianHours) ||
      (hasStaleShare && staleShare >= FRESHNESS_THRESHOLDS.elementStaleShareThreshold)
    ) {
      elementFreshness = 'STALE';
      if (hasMedian && medianNum > FRESHNESS_THRESHOLDS.elementStaleMedianHours) {
        reasons.push(`Median orbital element age is ${(medianNum / 24).toFixed(1)}d (exceeds 14d threshold).`);
      }
      if (hasStaleShare && staleShare >= FRESHNESS_THRESHOLDS.elementStaleShareThreshold) {
        reasons.push(`${(staleShare * 100).toFixed(1)}% of usable elements are older than 14 days.`);
      }
    } else if (hasMedian && medianNum > FRESHNESS_THRESHOLDS.elementRecentMedianHours) {
      elementFreshness = 'RECENT';
      reasons.push(`Median orbital element age is ${(medianNum / 24).toFixed(1)}d.`);
    } else {
      elementFreshness = 'LIVE';
    }
  }

  // 4. Overall conservative freshness state: recent retrieval never hides stale or unknown upstream data.
  let state;
  if (sourceFreshness === 'STALE' || elementFreshness === 'STALE') {
    state = 'STALE';
  } else if (sourceFreshness === 'UNKNOWN') {
    state = 'UNKNOWN';
  } else if (sourceFreshness === 'RECENT' || elementFreshness === 'RECENT') {
    state = 'RECENT';
  } else {
    state = 'LIVE';
  }

  if (state === 'STALE' && retrievalFreshness === 'RECENT' && fetchedIso) {
    reasons.push('Snapshot was retrieved recently, but underlying upstream/element data is stale.');
  }

  return {
    state,
    definition: FRESHNESS_DEFINITIONS[state],
    sourceFreshness,
    retrievalFreshness,
    elementFreshness,
    cacheHit: Boolean(cacheHit),
    fetchedAt: fetchedIso,
    fetchedAgeHours: fetchedAgeHours !== null ? Number(Math.max(0, fetchedAgeHours).toFixed(2)) : null,
    sourceUpdatedAt: sourceIso && !sourceFutureSkew ? sourceIso : null,
    sourceAgeHours: (sourceAgeHours !== null && !sourceFutureSkew) ? Number(Math.max(0, sourceAgeHours).toFixed(2)) : null,
    medianTleAgeHours: hasMedian ? medianNum : null,
    staleTleCount: Number.isFinite(staleNum) ? staleNum : null,
    staleShare: hasStaleShare ? Number(staleShare.toFixed(4)) : null,
    reasons
  };
}

export function fmtPctOf(part, total, denominatorLabel) {
  const p = Number(part);
  const t = Number(total);
  if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) return 'Unavailable';
  const pct = ((p / t) * 100).toFixed(1);
  return denominatorLabel ? `${pct}% of ${denominatorLabel}` : `${pct}%`;
}

export function resolveObservatoryStatus({
  summary = null,
  status = null,
  socrates = null,
  summaryOk = false,
  statusOk = false,
  socratesOk = false,
  nowMs = Date.now()
} = {}) {
  const summaryTotal = Number(summary?.totalObjects);
  const statusTotal = Number(status?.totalObjects);
  const summaryHasSnapshot =
    summaryOk &&
    VALID_CATALOGUE_SOURCES.has(summary?.source) &&
    Number.isFinite(summaryTotal) &&
    summaryTotal > 0;
  const statusHasSnapshot =
    statusOk &&
    VALID_CATALOGUE_SOURCES.has(status?.source) &&
    Number.isFinite(statusTotal) &&
    statusTotal > 0;

  if (!summaryHasSnapshot && !statusHasSnapshot) {
    return {
      state: 'unavailable',
      label: 'DATA SOURCE UNAVAILABLE',
      pillClass: 'warn',
      source: null,
      cacheHit: false,
      totalObjects: null,
      fetchedAt: null,
      sourceUpdatedAt: null,
      freshness: classifyDataFreshness({ nowMs }),
      reasons: ['Core catalogue snapshot could not be retrieved from /api/catalogue/summary or /api/catalogue/status.']
    };
  }

  const primary = summaryHasSnapshot ? summary : status;
  const coreSource = primary.source;
  const totalObjects = summaryHasSnapshot ? summaryTotal : statusTotal;
  const effectiveCacheHit =
    typeof primary.cacheHit === 'boolean'
      ? primary.cacheHit
      : (typeof status?.cacheHit === 'boolean' ? status.cacheHit : false);
  const fetchedAt = parseValidIsoTimestamp(summary?.fetchedAt ?? status?.fetchedAt);
  const sourceUpdatedAt = parseValidIsoTimestamp(summary?.sourceUpdatedAt ?? status?.sourceUpdatedAt);
  const freshness = classifyDataFreshness({
    fetchedAt,
    sourceUpdatedAt,
    cacheHit: effectiveCacheHit,
    medianTleAgeHours: summary?.medianTleAgeHours ?? status?.medianTleAgeHours,
    staleTleCount: summary?.staleTleCount ?? status?.staleTleCount,
    totalObjects,
    nowMs
  });

  const reasons = [];
  if (coreSource === 'celestrak-fallback') {
    reasons.push('Serving CelesTrak GP fallback catalogue instead of primary KeepTrack API V4.');
  }
  if (summary?.warning) reasons.push(String(summary.warning));
  if (status?.warning && status.warning !== summary?.warning) reasons.push(String(status.warning));

  if (!summaryHasSnapshot || !summary?.objectTypes || !summary?.statuses || !summary?.sources) {
    reasons.push('Catalogue summary breakdowns are missing or incomplete.');
  }
  if (!socratesOk || !socrates || socrates.source === 'unavailable' || Boolean(socrates.warning)) {
    reasons.push('SOCRATES screening mirror is unavailable or returned a warning.');
  }

  if (reasons.length > 0) {
    return {
      state: 'partial',
      label: 'PARTIAL DATA',
      pillClass: 'fallback',
      source: coreSource,
      cacheHit: effectiveCacheHit,
      totalObjects,
      fetchedAt,
      sourceUpdatedAt,
      freshness,
      reasons
    };
  }

  if (freshness.state === 'STALE') {
    return {
      state: 'stale',
      label: 'STALE SNAPSHOT',
      pillClass: 'fallback',
      source: coreSource,
      cacheHit: effectiveCacheHit,
      totalObjects,
      fetchedAt,
      sourceUpdatedAt,
      freshness,
      reasons: freshness.reasons
    };
  }

  if (freshness.state === 'UNKNOWN') {
    return {
      state: 'unknown',
      label: effectiveCacheHit ? 'CACHED · UNKNOWN FRESHNESS' : 'FRESHNESS UNKNOWN',
      pillClass: 'fallback',
      source: coreSource,
      cacheHit: effectiveCacheHit,
      totalObjects,
      fetchedAt,
      sourceUpdatedAt,
      freshness,
      reasons: freshness.reasons
    };
  }

  if (freshness.state === 'RECENT') {
    return {
      state: effectiveCacheHit ? 'cached' : 'recent',
      label: effectiveCacheHit ? 'CACHED SNAPSHOT (RECENT)' : 'RECENT SNAPSHOT AVAILABLE',
      pillClass: '',
      source: coreSource,
      cacheHit: effectiveCacheHit,
      totalObjects,
      fetchedAt,
      sourceUpdatedAt,
      freshness,
      reasons: freshness.reasons
    };
  }

  if (effectiveCacheHit) {
    return {
      state: 'cached',
      label: 'CACHED SNAPSHOT AVAILABLE',
      pillClass: '',
      source: coreSource,
      cacheHit: true,
      totalObjects,
      fetchedAt,
      sourceUpdatedAt,
      freshness,
      reasons: []
    };
  }

  return {
    state: 'live',
    label: 'LIVE SNAPSHOT AVAILABLE',
    pillClass: '',
    source: coreSource,
    cacheHit: false,
    totalObjects,
    fetchedAt,
    sourceUpdatedAt,
    freshness,
    reasons: []
  };
}

export function computeSocratesQuality(data, nowMs = Date.now()) {
  const events = Array.isArray(data?.events) ? data.events : [];
  if (!events.length) {
    return {
      totalEvents: 0,
      pastTocaCount: 0,
      upcomingTocaCount: 0,
      missingTocaCount: 0,
      uncalibratedProbCount: 0,
      staleTleRefCount: 0,
      earliestToca: null,
      latestToca: null,
      source: data?.source || 'unavailable',
      fetchedAt: data?.fetchedAt || null
    };
  }

  let pastTocaCount = 0;
  let upcomingTocaCount = 0;
  let missingTocaCount = 0;
  let uncalibratedProbCount = 0;
  let staleTleRefCount = 0;
  let minTocaMs = Infinity;
  let maxTocaMs = -Infinity;

  for (const ev of events) {
    const tocaMs = ev.TOCA ? Date.parse(String(ev.TOCA)) : NaN;
    if (!Number.isFinite(tocaMs)) {
      missingTocaCount += 1;
    } else {
      if (tocaMs < nowMs) pastTocaCount += 1;
      else upcomingTocaCount += 1;
      if (tocaMs < minTocaMs) minTocaMs = tocaMs;
      if (tocaMs > maxTocaMs) maxTocaMs = tocaMs;
    }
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
    upcomingTocaCount,
    missingTocaCount,
    uncalibratedProbCount,
    staleTleRefCount,
    earliestToca: Number.isFinite(minTocaMs) ? new Date(minTocaMs).toISOString() : null,
    latestToca: Number.isFinite(maxTocaMs) ? new Date(maxTocaMs).toISOString() : null,
    source: data?.source || 'unavailable',
    fetchedAt: data?.fetchedAt || null
  };
}
