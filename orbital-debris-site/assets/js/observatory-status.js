// Pure status, denominator, and SOCRATES diagnostic helpers for the Data Observatory.
// Zero DOM or external dependencies so the exact same logic runs in browsers and Node tests.

const VALID_CATALOGUE_SOURCES = new Set(['keeptrack', 'celestrak-fallback']);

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
  socratesOk = false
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
      reasons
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
