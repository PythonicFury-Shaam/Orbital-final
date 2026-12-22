const zlib = require('node:zlib');
const {
  parseTleEpochIso,
  parseTleMeanElements,
  normalizeCountry,
  classifyObjectType,
  classifyStatus,
  classifyConstellation,
  classifyCategory,
  classifyRegime,
  computeSummary
} = require('./classify.js');

const KEEPTRACK_BASE = 'https://api.keeptrack.space';
const CELESTRAK_STATIONS_TLE_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour (matches KeepTrack API TTL)
const FALLBACK_TTL_MS = 15 * 60 * 1000;
const SOCRATES_TTL_MS = 60 * 60 * 1000;

const cache = {
  cataloguePayload: null,
  catalogueGzip: null,
  summary: null,
  etag: null,
  fetchedAt: null,
  sourceUpdatedAt: null,
  source: null, // 'keeptrack' | 'celestrak-fallback'
  warning: null,
  lastError: null,
  rateLimit: { remaining: null, dailyRemaining: null, reset: null },
  inFlight: null,
  socrates: null,
  socratesFetchedAt: null,
  socratesInFlight: null,
  debrisCount: null,
  accounting: null,
  lastCacheHit: false
};

function captureRateLimit(headers) {
  const remaining = headers.get('x-ratelimit-remaining');
  const dailyRemaining = headers.get('x-ratelimit-daily-remaining');
  const reset = headers.get('x-ratelimit-reset');
  if (remaining !== null) cache.rateLimit.remaining = Number(remaining);
  if (dailyRemaining !== null) cache.rateLimit.dailyRemaining = Number(dailyRemaining);
  if (reset !== null) cache.rateLimit.reset = reset;
}

function getKeepTrackKey() {
  const key = process.env.KEEPTRACK_API_KEY;
  return typeof key === 'string' && key.trim() ? key.trim() : '';
}

function makeAuthHeaders(extra = {}) {
  const key = getKeepTrackKey();
  return key ? { 'X-API-Key': key, ...extra } : { ...extra };
}

function extractNoradId(raw) {
  if (typeof raw === 'string') {
    if (raw.length < 7) return '';
    return raw.slice(2, 7).trim();
  }
  if (!raw || typeof raw !== 'object') return '';
  // Prefer explicit extended catalogue IDs (handles >99,999 IDs that overflow classic 5-char TLE fields)
  const explicit = raw.noradCatId ?? raw.NORAD_CAT_ID ?? raw.sccNum ?? raw.satId ?? raw.id;
  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== '') {
    return String(explicit).trim();
  }
  if (typeof raw.tle1 === 'string' && raw.tle1.length >= 7) {
    return raw.tle1.slice(2, 7).trim();
  }
  return '';
}

async function fetchWithRetry(url, options = {}, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, options);
      if (res.status >= 500 && res.status < 600 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastErr;
}

function normalizeKeepTrackRecords(briefRecords, debrisMetaMap) {
  const seen = new Set();
  const classified = [];
  const tuples = [];
  const accounting = {
    rawReturned: Array.isArray(briefRecords) ? briefRecords.length : 0,
    duplicatesRemoved: 0,
    missingOrInvalidElements: 0,
    missingIdCount: 0,
    missingElementsCount: 0,
    invalidElementsCount: 0,
    usableElements: 0,
    tleRecords: 0,
    ommRecords: 0,
    excludedSamples: []
  };

  const recordExclusion = (id, name, reason) => {
    if (accounting.excludedSamples.length < 25) {
      accounting.excludedSamples.push({ id: id || 'UNKNOWN', name: name || 'Unnamed', reason });
    }
  };

  for (const raw of briefRecords) {
    if (!raw || typeof raw !== 'object') {
      accounting.missingOrInvalidElements += 1;
      accounting.invalidElementsCount += 1;
      recordExclusion('', '', 'Malformed null/non-object record');
      continue;
    }
    const id = extractNoradId(raw);
    const hasTle = typeof raw.tle1 === 'string' && raw.tle1.startsWith('1 ') && typeof raw.tle2 === 'string' && raw.tle2.startsWith('2 ');
    const hasOmm = !hasTle && raw.MEAN_MOTION !== undefined && raw.INCLINATION !== undefined && raw.EPOCH;
    if (!id) {
      accounting.missingOrInvalidElements += 1;
      accounting.missingIdCount += 1;
      recordExclusion('', raw.name, hasTle || hasOmm ? 'Missing catalogue identifier (elements present)' : 'Missing catalogue identifier and orbital elements (likely unnumbered analyst/Vimpel entry)');
      continue;
    }
    if (seen.has(id)) {
      accounting.duplicatesRemoved += 1;
      continue;
    }
    if (!hasTle && !hasOmm) {
      accounting.missingOrInvalidElements += 1;
      accounting.missingElementsCount += 1;
      recordExclusion(id, raw.name, 'Missing usable TLE and OMM elements');
      continue;
    }
    seen.add(id);

    const extra = debrisMetaMap?.get(id);
    const name = String(raw.name || extra?.name || raw.OBJECT_NAME || `OBJECT ${id}`).trim();
    const altName = raw.altName || extra?.altName || '';
    const source = String(raw.source || extra?.source || 'spacetrack').toLowerCase();
    const objectType = classifyObjectType(raw.type ?? extra?.type ?? raw.OBJECT_TYPE, name, source);
    const status = classifyStatus(raw.status ?? extra?.status, objectType);
    const constellation = classifyConstellation(name, altName);
    const purpose = String(raw.purpose || extra?.purpose || '').trim();
    const category = classifyCategory(objectType, status, constellation, purpose, name);

    let elements = null;
    let epoch = null;
    let tle1 = '';
    let tle2 = '';
    if (hasTle) {
      tle1 = raw.tle1;
      tle2 = raw.tle2;
      elements = parseTleMeanElements(tle2);
      epoch = parseTleEpochIso(tle1);
      if (!elements) {
        accounting.missingOrInvalidElements += 1;
        accounting.invalidElementsCount += 1;
        recordExclusion(id, name, 'Invalid TLE mean elements');
        continue;
      }
      accounting.tleRecords += 1;
    } else if (hasOmm) {
      const nRevDay = Number(raw.MEAN_MOTION);
      const ecc = Number(raw.ECCENTRICITY ?? 0);
      const incDeg = Number(raw.INCLINATION);
      if (!Number.isFinite(nRevDay) || nRevDay <= 0 || !Number.isFinite(incDeg)) {
        accounting.missingOrInvalidElements += 1;
        accounting.invalidElementsCount += 1;
        recordExclusion(id, name, 'Invalid OMM mean elements');
        continue;
      }
      const nRadSec = (nRevDay * Math.PI * 2) / 86400;
      const semiMajorAxisKm = Math.cbrt(398600.4418 / (nRadSec * nRadSec));
      elements = {
        incDeg,
        raanDeg: Number(raw.RA_OF_ASC_NODE ?? 0),
        ecc,
        argpDeg: Number(raw.ARG_OF_PERICENTER ?? 0),
        meanAnomalyDeg: Number(raw.MEAN_ANOMALY ?? 0),
        meanMotionRevDay: nRevDay,
        semiMajorAxisKm,
        perigeeAltKm: semiMajorAxisKm * (1 - ecc) - 6378.137,
        apogeeAltKm: semiMajorAxisKm * (1 + ecc) - 6378.137,
        meanAltKm: semiMajorAxisKm - 6378.137
      };
      const parsedEpoch = new Date(raw.EPOCH);
      epoch = Number.isFinite(parsedEpoch.getTime()) ? parsedEpoch : null;
      tle1 = 'OMM';
      tle2 = JSON.stringify({
        OBJECT_NAME: name,
        NORAD_CAT_ID: id,
        EPOCH: raw.EPOCH,
        MEAN_MOTION: nRevDay,
        ECCENTRICITY: ecc,
        INCLINATION: incDeg,
        RA_OF_ASC_NODE: elements.raanDeg,
        ARG_OF_PERICENTER: elements.argpDeg,
        MEAN_ANOMALY: elements.meanAnomalyDeg,
        BSTAR: Number(raw.BSTAR ?? 0),
        TIME_SYSTEM: raw.TIME_SYSTEM || 'UTC'
      });
      accounting.ommRecords += 1;
    }

    accounting.usableElements += 1;
    const regime = classifyRegime(elements);
    const country = normalizeCountry(raw.country || extra?.country || raw.COUNTRY_CODE);
    const rawCountry = String(raw.country || extra?.country || '').trim();
    const launchDate = raw.launchDate || extra?.launchDate || null;
    const rcs = raw.rcs || extra?.rcs || null;
    const dims = extra && (extra.length || extra.diameter || extra.span || extra.Mass || extra.dryMass || extra.launchMass)
      ? {
          l: extra.length ? Number(extra.length) : null,
          d: extra.diameter ? Number(extra.diameter) : null,
          s: extra.span ? Number(extra.span) : null,
          shape: extra.shape || null,
          mass: extra.Mass || extra.dryMass || extra.launchMass || null
        }
      : null;

    classified.push({
      id,
      name,
      objectType,
      status,
      constellation,
      category,
      regime,
      country,
      source,
      elements,
      epochMs: epoch ? epoch.getTime() : null
    });

    // Compact tuple format:
    // [0:id, 1:name, 2:tle1 (or 'OMM'), 3:tle2 (or OMM JSON), 4:objectType, 5:status, 6:constellation, 7:category, 8:regime, 9:country, 10:purpose, 11:launchDate, 12:rcs, 13:source, 14:altName, 15:rawCountry, 16:dims]
    tuples.push([
      id, name, tle1, tle2, objectType, status, constellation, category, regime,
      country, purpose, launchDate, rcs, source, altName, rawCountry, dims
    ]);
  }

  return { classified, tuples, accounting };
}

function parseCelesTrakTleFallback(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const classified = [];
  const tuples = [];
  const seen = new Set();
  const accounting = {
    rawReturned: 0,
    duplicatesRemoved: 0,
    missingOrInvalidElements: 0,
    missingIdCount: 0,
    missingElementsCount: 0,
    invalidElementsCount: 0,
    usableElements: 0,
    tleRecords: 0,
    ommRecords: 0,
    excludedSamples: []
  };

  for (let i = 0; i + 2 < lines.length;) {
    const name = lines[i];
    const tle1 = lines[i + 1];
    const tle2 = lines[i + 2];
    if (!tle1.startsWith('1 ') || !tle2.startsWith('2 ')) {
      i += 1;
      continue;
    }
    accounting.rawReturned += 1;
    const id = extractNoradId(tle1);
    if (!id) {
      accounting.missingOrInvalidElements += 1;
      accounting.missingIdCount += 1;
      i += 3;
      continue;
    }
    if (seen.has(id)) {
      accounting.duplicatesRemoved += 1;
      i += 3;
      continue;
    }
    const elements = parseTleMeanElements(tle2);
    if (!elements) {
      accounting.missingOrInvalidElements += 1;
      accounting.invalidElementsCount += 1;
      i += 3;
      continue;
    }
    seen.add(id);
    const objectType = classifyObjectType(1, name, 'celestrak');
    const status = 'Operational';
    const constellation = classifyConstellation(name, '');
    const category = classifyCategory(objectType, status, constellation, '', name);
    const regime = classifyRegime(elements);
    const epoch = parseTleEpochIso(tle1);
    accounting.usableElements += 1;
    accounting.tleRecords += 1;
    classified.push({
      id, name, objectType, status, constellation, category, regime,
      country: 'INTL', source: 'celestrak', elements, epochMs: epoch ? epoch.getTime() : null
    });
    tuples.push([
      id, name, tle1, tle2, objectType, status, constellation, category, regime,
      'INTL', '', null, null, 'celestrak', '', '', null
    ]);
    i += 3;
  }
  return { classified, tuples, accounting };
}

async function fetchKeepTrackCatalogue() {
  // 1) Lightweight freshness check before pulling the 15 MB brief payload
  let remoteUpdatedAt = null;
  let remoteEtag = null;
  try {
    const metaRes = await fetchWithRetry(`${KEEPTRACK_BASE}/v4/sats/brief/last-update`, {
      headers: makeAuthHeaders(),
      signal: AbortSignal.timeout(8000)
    }, 1);
    captureRateLimit(metaRes.headers);
    if (metaRes.ok) {
      const meta = await metaRes.json();
      remoteUpdatedAt = meta.updatedAt || null;
      remoteEtag = meta.etag || null;
      if (cache.source === 'keeptrack' && cache.etag && remoteEtag &&
          remoteEtag.replace(/^W\//, '') === cache.etag.replace(/^W\//, '') &&
          cache.cataloguePayload) {
        cache.fetchedAt = new Date().toISOString();
        return;
      }
    }
  } catch (error) {
    console.warn('KeepTrack last-update check failed, proceeding to bulk fetch:', error.message);
  }

  // 2) Conditional bulk fetch of /v4/sats/brief using ETag
  const briefHeaders = makeAuthHeaders();
  if (cache.source === 'keeptrack' && cache.etag) {
    briefHeaders['If-None-Match'] = cache.etag;
  }
  const briefRes = await fetchWithRetry(`${KEEPTRACK_BASE}/v4/sats/brief`, {
    headers: briefHeaders,
    signal: AbortSignal.timeout(45000)
  }, 2);
  captureRateLimit(briefRes.headers);

  if (briefRes.status === 304 && cache.cataloguePayload) {
    cache.fetchedAt = new Date().toISOString();
    cache.warning = null;
    return;
  }
  if (!briefRes.ok) {
    throw new Error(`KeepTrack /v4/sats/brief returned HTTP ${briefRes.status}`);
  }

  const briefRecords = await briefRes.json();
  if (!Array.isArray(briefRecords) || briefRecords.length === 0) {
    throw new Error('KeepTrack /v4/sats/brief returned an empty dataset');
  }
  const newEtag = briefRes.headers.get('etag') || remoteEtag || null;

  // 3) Opportunistically enrich debris/R/B dimensions from /v4/sats/debris & /v4/sats/geo
  const debrisMetaMap = new Map();
  let debrisCount = null;
  await Promise.allSettled([
    (async () => {
      const r = await fetch(`${KEEPTRACK_BASE}/v4/sats/debris`, {
        headers: makeAuthHeaders(),
        signal: AbortSignal.timeout(30000)
      });
      captureRateLimit(r.headers);
      if (!r.ok) return;
      const list = await r.json();
      if (Array.isArray(list)) {
        for (const item of list) {
          const id = extractNoradId(item);
          if (id) debrisMetaMap.set(id, item);
        }
      }
    })(),
    (async () => {
      const r = await fetch(`${KEEPTRACK_BASE}/v4/sats/geo`, {
        headers: makeAuthHeaders(),
        signal: AbortSignal.timeout(20000)
      });
      captureRateLimit(r.headers);
      if (!r.ok) return;
      const list = await r.json();
      if (Array.isArray(list)) {
        for (const item of list) {
          const id = extractNoradId(item);
          if (id && !debrisMetaMap.has(id)) debrisMetaMap.set(id, item);
        }
      }
    })(),
    (async () => {
      const r = await fetch(`${KEEPTRACK_BASE}/v4/metrics/debris/count`, {
        headers: makeAuthHeaders(),
        signal: AbortSignal.timeout(8000)
      });
      captureRateLimit(r.headers);
      if (!r.ok) return;
      const json = await r.json();
      if (typeof json?.count === 'number') debrisCount = json.count;
    })()
  ]);

  const { classified, tuples, accounting } = normalizeKeepTrackRecords(briefRecords, debrisMetaMap);
  const nowIso = new Date().toISOString();
  const summary = computeSummary(classified, {
    source: 'keeptrack',
    sourceLabel: 'KeepTrack API V4 (Space-Track / CelesTrak / Vimpel / SatNOGS)',
    attribution: 'Orbital data via KeepTrack API V4 (CC BY-NC 4.0 — non-commercial use).',
    fetchedAt: nowIso,
    sourceUpdatedAt: remoteUpdatedAt || briefRes.headers.get('last-modified') || nowIso,
    etag: newEtag,
    reportedDebrisCount: debrisCount,
    accounting,
    warning: null
  });

  const payloadStr = JSON.stringify({
    version: 3,
    source: 'keeptrack',
    attribution: summary.attribution,
    fetchedAt: nowIso,
    sourceUpdatedAt: summary.sourceUpdatedAt,
    etag: newEtag,
    accounting,
    fields: [
      'id', 'name', 'tle1', 'tle2', 'objectType', 'status', 'constellation',
      'category', 'regime', 'country', 'purpose', 'launchDate', 'rcs', 'source',
      'altName', 'rawCountry', 'dims'
    ],
    summary,
    objects: tuples
  });
  cache.cataloguePayload = payloadStr;
  cache.catalogueGzip = zlib.gzipSync(Buffer.from(payloadStr, 'utf8'), { level: 6 });
  cache.summary = summary;
  cache.accounting = accounting;
  cache.etag = newEtag;
  cache.fetchedAt = nowIso;
  cache.sourceUpdatedAt = summary.sourceUpdatedAt;
  cache.source = 'keeptrack';
  cache.debrisCount = debrisCount;
  cache.warning = null;
  cache.lastError = null;
}

async function fetchFallbackCatalogue(reason) {
  const res = await fetch(CELESTRAK_STATIONS_TLE_URL, {
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) throw new Error(`CelesTrak fallback returned HTTP ${res.status}`);
  const text = await res.text();
  const { classified, tuples, accounting } = parseCelesTrakTleFallback(text);
  if (!classified.length) throw new Error('CelesTrak fallback returned no valid TLE records');

  const nowIso = new Date().toISOString();
  const summary = computeSummary(classified, {
    source: 'celestrak-fallback',
    sourceLabel: 'CelesTrak GP Stations (Fallback)',
    attribution: 'CelesTrak public GP feed. Configure KEEPTRACK_API_KEY on the server for the full 51,000+ KeepTrack V4 catalogue.',
    fetchedAt: nowIso,
    sourceUpdatedAt: nowIso,
    etag: null,
    reportedDebrisCount: null,
    accounting,
    warning: reason
  });

  const fallbackStr = JSON.stringify({
    version: 3,
    source: 'celestrak-fallback',
    attribution: summary.attribution,
    fetchedAt: nowIso,
    sourceUpdatedAt: nowIso,
    etag: null,
    accounting,
    fields: [
      'id', 'name', 'tle1', 'tle2', 'objectType', 'status', 'constellation',
      'category', 'regime', 'country', 'purpose', 'launchDate', 'rcs', 'source',
      'altName', 'rawCountry', 'dims'
    ],
    summary,
    objects: tuples
  });
  cache.cataloguePayload = fallbackStr;
  cache.catalogueGzip = zlib.gzipSync(Buffer.from(fallbackStr, 'utf8'), { level: 6 });
  cache.summary = summary;
  cache.accounting = accounting;
  cache.etag = null;
  cache.fetchedAt = nowIso;
  cache.sourceUpdatedAt = nowIso;
  cache.source = 'celestrak-fallback';
  cache.warning = reason;
}

async function ensureCatalogue(forceRefresh = false) {
  const now = Date.now();
  const age = cache.fetchedAt ? now - Date.parse(cache.fetchedAt) : Infinity;
  const ttl = cache.source === 'keeptrack' ? CACHE_TTL_MS : FALLBACK_TTL_MS;

  if (!forceRefresh && cache.cataloguePayload && age < ttl) {
    cache.lastCacheHit = true;
    return cache;
  }

  if (cache.inFlight) {
    await cache.inFlight;
    cache.lastCacheHit = true;
    return cache;
  }

  cache.lastCacheHit = false;

  cache.inFlight = (async () => {
    const key = getKeepTrackKey();
    if (key) {
      try {
        await fetchKeepTrackCatalogue();
        return;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown KeepTrack error';
        cache.lastError = message;
        console.error('KeepTrack V4 refresh failed:', message);
        // Preserve last valid dataset if refresh fails
        if (cache.cataloguePayload && cache.source === 'keeptrack') {
          cache.warning = `Refresh failed (${message}); preserving last valid KeepTrack dataset from ${cache.fetchedAt}.`;
          if (cache.summary) cache.summary.warning = cache.warning;
          return;
        }
        await fetchFallbackCatalogue(`KeepTrack V4 unavailable (${message}). Showing live CelesTrak station fallback.`);
        return;
      }
    }

    await fetchFallbackCatalogue('KEEPTRACK_API_KEY is not configured on the server. Showing live CelesTrak GP stations fallback; add KEEPTRACK_API_KEY in server secrets for the full 51,000+ KeepTrack V4 catalogue.');
  })().finally(() => {
    cache.inFlight = null;
  });

  await cache.inFlight;
  return cache;
}

async function ensureSocrates() {
  const now = Date.now();
  const age = cache.socratesFetchedAt ? now - Date.parse(cache.socratesFetchedAt) : Infinity;
  if (cache.socrates && age < SOCRATES_TTL_MS) return cache.socrates;

  const key = getKeepTrackKey();
  if (!key) {
    return {
      source: 'unavailable',
      fetchedAt: null,
      warning: 'KEEPTRACK_API_KEY is not configured on the server; SOCRATES conjunction feed requires KeepTrack API V4.',
      events: []
    };
  }

  if (cache.socratesInFlight) return cache.socratesInFlight;

  cache.socratesInFlight = (async () => {
    try {
      const res = await fetch(`${KEEPTRACK_BASE}/v4/socrates/latest`, {
        headers: makeAuthHeaders(),
        signal: AbortSignal.timeout(12000)
      });
      captureRateLimit(res.headers);
      if (!res.ok) throw new Error(`KeepTrack /v4/socrates/latest returned HTTP ${res.status}`);
      const events = await res.json();
      const nowIso = new Date().toISOString();
      cache.socrates = {
        source: 'keeptrack-socrates',
        attribution: 'SOCRATES conjunction data mirrored by KeepTrack API V4 (CC BY-NC 4.0).',
        fetchedAt: nowIso,
        warning: null,
        events: Array.isArray(events) ? events : []
      };
      cache.socratesFetchedAt = nowIso;
      return cache.socrates;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown SOCRATES error';
      console.error('SOCRATES fetch failed:', message);
      if (cache.socrates) {
        return { ...cache.socrates, warning: `Refresh failed (${message}); showing last valid conjunction snapshot.` };
      }
      return { source: 'unavailable', fetchedAt: null, warning: message, events: [] };
    }
  })().finally(() => {
    cache.socratesInFlight = null;
  });

  return cache.socratesInFlight;
}

function getStatus() {
  const ageMs = cache.fetchedAt ? Math.max(0, Date.now() - Date.parse(cache.fetchedAt)) : null;
  return {
    keepTrackConfigured: Boolean(getKeepTrackKey()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    source: cache.source || (getKeepTrackKey() ? 'pending-keeptrack' : 'pending-fallback'),
    cacheHit: cache.lastCacheHit,
    cacheAgeSeconds: ageMs !== null ? Math.round(ageMs / 1000) : null,
    fetchedAt: cache.fetchedAt,
    sourceUpdatedAt: cache.sourceUpdatedAt,
    totalObjects: cache.summary?.totalObjects ?? null,
    meanTleAgeHours: cache.summary?.meanTleAgeHours ?? null,
    medianTleAgeHours: cache.summary?.medianTleAgeHours ?? null,
    staleTleCount: cache.summary?.staleTleCount ?? null,
    legacyTleCount: cache.summary?.legacyTleCount ?? null,
    payloadBytesRaw: cache.cataloguePayload ? Buffer.byteLength(cache.cataloguePayload, 'utf8') : null,
    payloadBytesGzip: cache.catalogueGzip ? cache.catalogueGzip.length : null,
    reportedDebrisCount: cache.debrisCount,
    accounting: cache.accounting,
    etag: cache.etag,
    warning: cache.warning,
    lastError: cache.lastError,
    rateLimit: cache.rateLimit,
    attribution: 'KeepTrack API V4 (CC BY-NC 4.0 — non-commercial use) & CelesTrak'
  };
}

function getCachedSummary() {
  return cache.summary;
}

module.exports = {
  ensureCatalogue,
  ensureSocrates,
  getStatus,
  getCachedSummary
};
