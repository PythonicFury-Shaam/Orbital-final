const zlib = require('node:zlib');
const crypto = require('node:crypto');
const {
  parseStrictNumber,
  validateOrbitalElements,
  parseTleEpochIso,
  parseTleMeanElementsDetailed,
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
  previewPayload: null,
  previewGzip: null,
  previewCount: 0,
  summary: null,
  snapshotId: null,
  etag: null,
  fetchedAt: null,
  retrievedAt: null,
  revalidatedAt: null,
  lastCheckedAt: null,
  sourceUpdatedAt: null,
  sourceUpdatedAtSource: 'unavailable',
  source: null, // 'keeptrack' | 'celestrak-fallback'
  warning: null,
  lastError: null,
  lastFetchDurationMs: null,
  rateLimit: { remaining: null, dailyRemaining: null, reset: null },
  inFlight: null,
  socrates: null,
  socratesFetchedAt: null,
  socratesInFlight: null,
  debrisCount: null,
  accounting: null,
  lastCacheHit: false,
  objectIndex: new Map()
};

const PREVIEW_MAX_OBJECTS = 3000;

function parseValidIsoTimestamp(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function createSnapshotId(source = 'catalogue') {
  const prefix = source === 'keeptrack' ? 'kt' : 'fb';
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function applyRevalidationToCache(targetCache, revalidatedIso = new Date().toISOString()) {
  targetCache.revalidatedAt = revalidatedIso;
  targetCache.lastCheckedAt = revalidatedIso;
  if (targetCache.summary) {
    targetCache.summary.revalidatedAt = revalidatedIso;
  }
  return targetCache;
}

function resolveCatalogueState(targetCache) {
  if (targetCache.inFlight) return 'loading';
  if (targetCache.cataloguePayload && targetCache.summary) {
    const total = Number(targetCache.summary.totalObjects);
    if (Number.isFinite(total) && total > 0) return 'ready';
    if (Number.isFinite(total) && total === 0) return 'empty';
  }
  if (targetCache.lastError) return 'failed';
  return 'pending';
}

function resolveSourceUpdatedAt({ remoteUpdatedAt = null, lastModifiedHeader = null } = {}) {
  const fromMeta = parseValidIsoTimestamp(remoteUpdatedAt);
  if (fromMeta) return { sourceUpdatedAt: fromMeta, sourceUpdatedAtSource: 'api-metadata' };
  const fromHeader = parseValidIsoTimestamp(lastModifiedHeader);
  if (fromHeader) return { sourceUpdatedAt: fromHeader, sourceUpdatedAtSource: 'http-last-modified' };
  return { sourceUpdatedAt: null, sourceUpdatedAtSource: 'unavailable' };
}

function compactPurpose(rawPurpose) {
  if (!rawPurpose) return '';
  const str = String(rawPurpose).trim();
  if (!str) return '';
  const firstLine = str.split(/\r?\n/)[0].trim();
  return firstLine.length > 140 ? `${firstLine.slice(0, 137)}…` : firstLine;
}

function buildPreviewTuples(tuples, maxCount = PREVIEW_MAX_OBJECTS) {
  if (!Array.isArray(tuples) || tuples.length <= maxCount) return tuples ? tuples.slice() : [];
  const chosen = [];
  const seenIds = new Set();
  // Always include Space Stations first so flagship objects are visible immediately
  for (let i = 0; i < tuples.length && chosen.length < maxCount; i += 1) {
    if (tuples[i][6] === 'Space Stations') {
      chosen.push(tuples[i]);
      seenIds.add(tuples[i][0]);
    }
  }
  const remaining = maxCount - chosen.length;
  const stride = Math.max(1, tuples.length / Math.max(remaining, 1));
  for (let k = 0; chosen.length < maxCount; k += 1) {
    const idx = Math.min(tuples.length - 1, Math.floor(k * stride));
    const item = tuples[idx];
    if (!item || seenIds.has(item[0])) continue;
    seenIds.add(item[0]);
    chosen.push(item);
    if (idx === tuples.length - 1) break;
  }
  return chosen;
}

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
    invalidReasonCounts: {},
    usableElements: 0,
    tleRecords: 0,
    ommRecords: 0,
    excludedSamples: []
  };

  const recordInvalid = (reasonCode, id, name, reason) => {
    accounting.missingOrInvalidElements += 1;
    accounting.invalidElementsCount += 1;
    const code = reasonCode || 'invalid-elements';
    accounting.invalidReasonCounts[code] = (accounting.invalidReasonCounts[code] || 0) + 1;
    if (accounting.excludedSamples.length < 25) {
      accounting.excludedSamples.push({ id: id || 'UNKNOWN', name: name || 'Unnamed', reason });
    }
  };

  const recordExclusion = (id, name, reason) => {
    if (accounting.excludedSamples.length < 25) {
      accounting.excludedSamples.push({ id: id || 'UNKNOWN', name: name || 'Unnamed', reason });
    }
  };

  for (const raw of briefRecords) {
    if (!raw || typeof raw !== 'object') {
      recordInvalid('malformed-record', '', '', 'Malformed null/non-object record');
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

    const extra = debrisMetaMap?.get(id);
    const name = String(raw.name || extra?.name || raw.OBJECT_NAME || `OBJECT ${id}`).trim();
    const altName = raw.altName || extra?.altName || '';
    const source = String(raw.source || extra?.source || 'spacetrack').toLowerCase();
    const objectType = classifyObjectType(raw.type ?? extra?.type ?? raw.OBJECT_TYPE, name, source);
    const status = classifyStatus(raw.status ?? extra?.status, objectType);
    const constellation = classifyConstellation(name, altName);
    const purpose = compactPurpose(raw.purpose || extra?.purpose || '');
    const category = classifyCategory(objectType, status, constellation, purpose, name);

    let elements = null;
    let epoch = null;
    let tle1 = '';
    let tle2 = '';
    if (hasTle) {
      tle1 = raw.tle1;
      tle2 = raw.tle2;
      const tleCheck = parseTleMeanElementsDetailed(tle2);
      if (!tleCheck.valid) {
        recordInvalid(tleCheck.reasonCode, id, name, `TLE rejected: ${tleCheck.reason}`);
        continue;
      }
      elements = tleCheck.elements;
      epoch = parseTleEpochIso(tle1);
      accounting.tleRecords += 1;
    } else if (hasOmm) {
      const ommCheck = validateOrbitalElements({
        incDeg: raw.INCLINATION,
        raanDeg: raw.RA_OF_ASC_NODE,
        ecc: raw.ECCENTRICITY,
        argpDeg: raw.ARG_OF_PERICENTER,
        meanAnomalyDeg: raw.MEAN_ANOMALY,
        meanMotionRevDay: raw.MEAN_MOTION
      });
      if (!ommCheck.valid) {
        recordInvalid(ommCheck.reasonCode, id, name, `OMM rejected: ${ommCheck.reason}`);
        continue;
      }
      elements = ommCheck.elements;
      const parsedEpoch = new Date(raw.EPOCH);
      if (!Number.isFinite(parsedEpoch.getTime())) {
        recordInvalid('invalid-epoch', id, name, `OMM rejected: invalid epoch (${raw.EPOCH})`);
        continue;
      }
      epoch = parsedEpoch;
      const bstarVal = parseStrictNumber(raw.BSTAR);
      tle1 = 'OMM';
      tle2 = JSON.stringify({
        OBJECT_NAME: name,
        NORAD_CAT_ID: id,
        EPOCH: raw.EPOCH,
        MEAN_MOTION: elements.meanMotionRevDay,
        ECCENTRICITY: elements.ecc,
        INCLINATION: elements.incDeg,
        RA_OF_ASC_NODE: elements.raanDeg,
        ARG_OF_PERICENTER: elements.argpDeg,
        MEAN_ANOMALY: elements.meanAnomalyDeg,
        BSTAR: Number.isFinite(bstarVal) ? bstarVal : null,
        TIME_SYSTEM: raw.TIME_SYSTEM || 'UTC'
      });
      accounting.ommRecords += 1;
    }

    seen.add(id);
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
    invalidReasonCounts: {},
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
      if (accounting.excludedSamples.length < 25) {
        accounting.excludedSamples.push({ id: 'UNKNOWN', name: name || 'Unnamed', reason: 'Missing catalogue identifier' });
      }
      i += 3;
      continue;
    }
    if (seen.has(id)) {
      accounting.duplicatesRemoved += 1;
      i += 3;
      continue;
    }
    const tleCheck = parseTleMeanElementsDetailed(tle2);
    if (!tleCheck.valid) {
      accounting.missingOrInvalidElements += 1;
      accounting.invalidElementsCount += 1;
      const code = tleCheck.reasonCode || 'invalid-elements';
      accounting.invalidReasonCounts[code] = (accounting.invalidReasonCounts[code] || 0) + 1;
      if (accounting.excludedSamples.length < 25) {
        accounting.excludedSamples.push({ id, name: name || 'Unnamed', reason: `TLE rejected: ${tleCheck.reason}` });
      }
      i += 3;
      continue;
    }
    const elements = tleCheck.elements;
    seen.add(id);
    // Fallback TLE feeds do NOT include verified object type or operational status metadata.
    // Never assume every fallback TLE is an Operational PAYLOAD.
    const objectType = classifyObjectType(undefined, name, 'celestrak');
    const status = classifyStatus('', objectType);
    const constellation = classifyConstellation(name, '');
    const category = classifyCategory(objectType, status, constellation, '', name);
    const regime = classifyRegime(elements);
    const epoch = parseTleEpochIso(tle1);
    accounting.usableElements += 1;
    accounting.tleRecords += 1;
    classified.push({
      id, name, objectType, status, constellation, category, regime,
      objectTypeSource: objectType === 'UNKNOWN' ? 'unavailable' : 'inferred-from-name',
      statusSource: (objectType === 'DEBRIS' || objectType === 'ROCKET BODY') ? 'inferred-from-type' : 'unavailable',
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
  const tStart = Date.now();
  // 1) Lightweight freshness check before pulling bulk catalogue
  let remoteUpdatedAt = null;
  let remoteEtag = null;
  try {
    const metaRes = await fetchWithRetry(`${KEEPTRACK_BASE}/v4/sats/brief/last-update`, {
      headers: makeAuthHeaders(),
      signal: AbortSignal.timeout(5000)
    }, 1);
    captureRateLimit(metaRes.headers);
    if (metaRes.ok) {
      const meta = await metaRes.json();
      remoteUpdatedAt = parseValidIsoTimestamp(meta?.updatedAt);
      remoteEtag = meta.etag || null;
      if (cache.source === 'keeptrack' && cache.etag && remoteEtag &&
          remoteEtag.replace(/^W\//, '') === cache.etag.replace(/^W\//, '') &&
          cache.cataloguePayload) {
        // Content unchanged: record revalidation time without overwriting retrievedAt or sourceUpdatedAt.
        applyRevalidationToCache(cache, new Date().toISOString());
        cache.warning = null;
        cache.lastFetchDurationMs = Date.now() - tStart;
        return;
      }
    }
  } catch (error) {
    console.warn('KeepTrack last-update check failed, proceeding to bulk fetch:', error.message);
  }

  // 2) Fetch /v4/sats/brief IN PARALLEL with enrichment endpoints (eliminates serial waterfall delay)
  const briefHeaders = makeAuthHeaders();
  if (cache.source === 'keeptrack' && cache.etag) {
    briefHeaders['If-None-Match'] = cache.etag;
  }
  const debrisMetaMap = new Map();
  let debrisCount = null;

  const briefTask = fetchWithRetry(`${KEEPTRACK_BASE}/v4/sats/brief`, {
    headers: briefHeaders,
    signal: AbortSignal.timeout(45000)
  }, 2);

  const enrichmentTask = Promise.allSettled([
    (async () => {
      const r = await fetch(`${KEEPTRACK_BASE}/v4/sats/debris`, {
        headers: makeAuthHeaders(),
        signal: AbortSignal.timeout(18000)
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
        signal: AbortSignal.timeout(12000)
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
        signal: AbortSignal.timeout(6000)
      });
      captureRateLimit(r.headers);
      if (!r.ok) return;
      const json = await r.json();
      if (typeof json?.count === 'number') debrisCount = json.count;
    })()
  ]);

  const briefRes = await briefTask;
  captureRateLimit(briefRes.headers);

  if (briefRes.status === 304 && cache.cataloguePayload) {
    // HTTP 304 Not Modified: update revalidation timestamp only; preserve retrievedAt and sourceUpdatedAt.
    applyRevalidationToCache(cache, new Date().toISOString());
    cache.warning = null;
    cache.lastFetchDurationMs = Date.now() - tStart;
    return;
  }
  if (!briefRes.ok) {
    throw new Error(`KeepTrack /v4/sats/brief returned HTTP ${briefRes.status}`);
  }

  const [briefRecords] = await Promise.all([
    briefRes.json(),
    enrichmentTask
  ]);

  if (!Array.isArray(briefRecords) || briefRecords.length === 0) {
    throw new Error('KeepTrack /v4/sats/brief returned an empty dataset');
  }
  const newEtag = briefRes.headers.get('etag') || remoteEtag || null;

  const { classified, tuples, accounting } = normalizeKeepTrackRecords(briefRecords, debrisMetaMap);
  const nowIso = new Date().toISOString();
  const snapshotId = createSnapshotId('keeptrack');
  const { sourceUpdatedAt, sourceUpdatedAtSource } = resolveSourceUpdatedAt({
    remoteUpdatedAt,
    lastModifiedHeader: briefRes.headers.get('last-modified')
  });
  const summary = computeSummary(classified, {
    snapshotId,
    source: 'keeptrack',
    sourceLabel: 'KeepTrack API V4 (Space-Track / CelesTrak / Vimpel / SatNOGS)',
    attribution: 'Orbital data via KeepTrack API V4 (CC BY-NC 4.0 — non-commercial use).',
    fetchedAt: nowIso,
    retrievedAt: nowIso,
    revalidatedAt: null,
    sourceUpdatedAt,
    sourceUpdatedAtSource,
    etag: newEtag,
    reportedDebrisCount: debrisCount,
    accounting,
    warning: null
  });

  const fields = [
    'id', 'name', 'tle1', 'tle2', 'objectType', 'status', 'constellation',
    'category', 'regime', 'country', 'purpose', 'launchDate', 'rcs', 'source',
    'altName', 'rawCountry', 'dims'
  ];
  const payloadStr = JSON.stringify({
    version: 3,
    snapshotId,
    source: 'keeptrack',
    attribution: summary.attribution,
    fetchedAt: nowIso,
    retrievedAt: nowIso,
    revalidatedAt: null,
    sourceUpdatedAt: summary.sourceUpdatedAt,
    sourceUpdatedAtSource,
    etag: newEtag,
    accounting,
    fields,
    summary,
    objects: tuples
  });

  const previewTuples = buildPreviewTuples(tuples, PREVIEW_MAX_OBJECTS);
  const previewStr = JSON.stringify({
    version: 3,
    snapshotId,
    partial: previewTuples.length < tuples.length,
    totalObjects: tuples.length,
    previewCount: previewTuples.length,
    source: 'keeptrack',
    attribution: summary.attribution,
    fetchedAt: nowIso,
    retrievedAt: nowIso,
    revalidatedAt: null,
    sourceUpdatedAt: summary.sourceUpdatedAt,
    sourceUpdatedAtSource,
    etag: newEtag,
    accounting,
    fields,
    summary,
    objects: previewTuples
  });

  const nextIndex = new Map();
  for (const rec of classified) {
    const nRevDay = rec.elements?.meanMotionRevDay;
    const periodMin = Number.isFinite(nRevDay) && nRevDay > 0 ? Number((1440 / nRevDay).toFixed(2)) : null;
    nextIndex.set(String(rec.id), {
      id: rec.id,
      name: rec.name,
      objectType: rec.objectType,
      status: rec.status,
      constellation: rec.constellation,
      category: rec.category,
      regime: rec.regime,
      country: rec.country,
      source: rec.source,
      elementType: 'SGP4/SDP4 mean elements (not osculating)',
      referenceFrame: 'TEME / GMST / UTC',
      epochIso: rec.epochMs ? new Date(rec.epochMs).toISOString() : null,
      epochMs: rec.epochMs || null,
      semiMajorAxisKm: Number.isFinite(rec.elements?.semiMajorAxisKm) ? Number(rec.elements.semiMajorAxisKm.toFixed(1)) : null,
      meanAltKm: Number.isFinite(rec.elements?.meanAltKm) ? Math.round(rec.elements.meanAltKm) : null,
      perigeeAltKm: Number.isFinite(rec.elements?.perigeeAltKm) ? Math.round(rec.elements.perigeeAltKm) : null,
      apogeeAltKm: Number.isFinite(rec.elements?.apogeeAltKm) ? Math.round(rec.elements.apogeeAltKm) : null,
      inclinationDeg: Number.isFinite(rec.elements?.incDeg) ? Number(rec.elements.incDeg.toFixed(2)) : null,
      raanDeg: Number.isFinite(rec.elements?.raanDeg) ? Number(rec.elements.raanDeg.toFixed(2)) : null,
      argpDeg: Number.isFinite(rec.elements?.argpDeg) ? Number(rec.elements.argpDeg.toFixed(2)) : null,
      meanAnomalyDeg: Number.isFinite(rec.elements?.meanAnomalyDeg) ? Number(rec.elements.meanAnomalyDeg.toFixed(2)) : null,
      eccentricity: Number.isFinite(rec.elements?.ecc) ? Number(rec.elements.ecc.toFixed(5)) : null,
      meanMotionRevDay: Number.isFinite(nRevDay) ? Number(nRevDay.toFixed(4)) : null,
      periodMin
    });
  }

  cache.cataloguePayload = payloadStr;
  cache.catalogueGzip = zlib.gzipSync(Buffer.from(payloadStr, 'utf8'), { level: 6 });
  cache.previewPayload = previewStr;
  cache.previewGzip = zlib.gzipSync(Buffer.from(previewStr, 'utf8'), { level: 6 });
  cache.previewCount = previewTuples.length;
  cache.summary = summary;
  cache.snapshotId = snapshotId;
  cache.accounting = accounting;
  cache.objectIndex = nextIndex;
  cache.etag = newEtag;
  cache.fetchedAt = nowIso;
  cache.retrievedAt = nowIso;
  cache.revalidatedAt = null;
  cache.lastCheckedAt = nowIso;
  cache.sourceUpdatedAt = summary.sourceUpdatedAt;
  cache.sourceUpdatedAtSource = sourceUpdatedAtSource;
  cache.source = 'keeptrack';
  cache.debrisCount = debrisCount;
  cache.warning = null;
  cache.lastError = null;
  cache.lastFetchDurationMs = Date.now() - tStart;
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
  const snapshotId = createSnapshotId('celestrak-fallback');
  const { sourceUpdatedAt, sourceUpdatedAtSource } = resolveSourceUpdatedAt({
    lastModifiedHeader: res.headers?.get ? res.headers.get('last-modified') : null
  });
  const summary = computeSummary(classified, {
    snapshotId,
    source: 'celestrak-fallback',
    sourceLabel: 'CelesTrak GP Stations (Fallback)',
    attribution: 'CelesTrak public GP feed. Configure KEEPTRACK_API_KEY on the server for the full KeepTrack V4 orbital catalogue.',
    fetchedAt: nowIso,
    retrievedAt: nowIso,
    revalidatedAt: null,
    sourceUpdatedAt,
    sourceUpdatedAtSource,
    etag: null,
    reportedDebrisCount: null,
    accounting,
    warning: reason
  });

  const fallbackStr = JSON.stringify({
    version: 3,
    snapshotId,
    source: 'celestrak-fallback',
    attribution: summary.attribution,
    fetchedAt: nowIso,
    retrievedAt: nowIso,
    revalidatedAt: null,
    sourceUpdatedAt,
    sourceUpdatedAtSource,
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
  const nextIndex = new Map();
  for (const rec of classified) {
    const nRevDay = rec.elements?.meanMotionRevDay;
    const periodMin = Number.isFinite(nRevDay) && nRevDay > 0 ? Number((1440 / nRevDay).toFixed(2)) : null;
    nextIndex.set(String(rec.id), {
      id: rec.id,
      name: rec.name,
      objectType: rec.objectType,
      status: rec.status,
      constellation: rec.constellation,
      category: rec.category,
      regime: rec.regime,
      country: rec.country,
      source: rec.source,
      elementType: 'SGP4/SDP4 mean elements (not osculating)',
      referenceFrame: 'TEME / GMST / UTC',
      epochIso: rec.epochMs ? new Date(rec.epochMs).toISOString() : null,
      epochMs: rec.epochMs || null,
      semiMajorAxisKm: Number.isFinite(rec.elements?.semiMajorAxisKm) ? Number(rec.elements.semiMajorAxisKm.toFixed(1)) : null,
      meanAltKm: Number.isFinite(rec.elements?.meanAltKm) ? Math.round(rec.elements.meanAltKm) : null,
      perigeeAltKm: Number.isFinite(rec.elements?.perigeeAltKm) ? Math.round(rec.elements.perigeeAltKm) : null,
      apogeeAltKm: Number.isFinite(rec.elements?.apogeeAltKm) ? Math.round(rec.elements.apogeeAltKm) : null,
      inclinationDeg: Number.isFinite(rec.elements?.incDeg) ? Number(rec.elements.incDeg.toFixed(2)) : null,
      raanDeg: Number.isFinite(rec.elements?.raanDeg) ? Number(rec.elements.raanDeg.toFixed(2)) : null,
      argpDeg: Number.isFinite(rec.elements?.argpDeg) ? Number(rec.elements.argpDeg.toFixed(2)) : null,
      meanAnomalyDeg: Number.isFinite(rec.elements?.meanAnomalyDeg) ? Number(rec.elements.meanAnomalyDeg.toFixed(2)) : null,
      eccentricity: Number.isFinite(rec.elements?.ecc) ? Number(rec.elements.ecc.toFixed(5)) : null,
      meanMotionRevDay: Number.isFinite(nRevDay) ? Number(nRevDay.toFixed(4)) : null,
      periodMin
    });
  }
  cache.cataloguePayload = fallbackStr;
  cache.catalogueGzip = zlib.gzipSync(Buffer.from(fallbackStr, 'utf8'), { level: 6 });
  cache.previewPayload = fallbackStr;
  cache.previewGzip = cache.catalogueGzip;
  cache.previewCount = tuples.length;
  cache.summary = summary;
  cache.snapshotId = snapshotId;
  cache.accounting = accounting;
  cache.objectIndex = nextIndex;
  cache.etag = null;
  cache.fetchedAt = nowIso;
  cache.retrievedAt = nowIso;
  cache.revalidatedAt = null;
  cache.lastCheckedAt = nowIso;
  cache.sourceUpdatedAt = sourceUpdatedAt;
  cache.sourceUpdatedAtSource = sourceUpdatedAtSource;
  cache.source = 'celestrak-fallback';
  cache.warning = reason;
}

async function ensureCatalogue(forceRefresh = false) {
  const now = Date.now();
  const refTimestamp = cache.lastCheckedAt || cache.fetchedAt;
  const age = refTimestamp ? now - Date.parse(refTimestamp) : Infinity;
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

    await fetchFallbackCatalogue('KEEPTRACK_API_KEY is not configured on the server. Showing live CelesTrak GP stations fallback; add KEEPTRACK_API_KEY in server secrets for the full KeepTrack V4 orbital catalogue.');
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
  const refTs = cache.retrievedAt || cache.fetchedAt;
  const ageMs = refTs ? Math.max(0, Date.now() - Date.parse(refTs)) : null;
  const catalogueState = resolveCatalogueState(cache);
  const isReady = catalogueState === 'ready';
  const isPending = catalogueState === 'pending' || catalogueState === 'loading';
  return {
    keepTrackConfigured: Boolean(getKeepTrackKey()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    catalogueState,
    isReady,
    isPending,
    snapshotId: cache.snapshotId,
    source: cache.source || (getKeepTrackKey() ? 'pending-keeptrack' : 'pending-fallback'),
    cacheHit: cache.lastCacheHit,
    cacheAgeSeconds: ageMs !== null ? Math.round(ageMs / 1000) : null,
    fetchedAt: cache.retrievedAt || cache.fetchedAt,
    retrievedAt: cache.retrievedAt || cache.fetchedAt,
    revalidatedAt: cache.revalidatedAt,
    sourceUpdatedAt: cache.sourceUpdatedAt,
    sourceUpdatedAtSource: cache.sourceUpdatedAtSource,
    totalObjects: cache.summary?.totalObjects ?? null,
    meanTleAgeHours: cache.summary?.meanTleAgeHours ?? null,
    medianTleAgeHours: cache.summary?.medianTleAgeHours ?? null,
    staleTleCount: cache.summary?.staleTleCount ?? null,
    legacyTleCount: cache.summary?.legacyTleCount ?? null,
    payloadBytesRaw: cache.cataloguePayload ? Buffer.byteLength(cache.cataloguePayload, 'utf8') : null,
    payloadBytesGzip: cache.catalogueGzip ? cache.catalogueGzip.length : null,
    previewCount: cache.previewCount || null,
    previewBytesGzip: cache.previewGzip ? cache.previewGzip.length : null,
    lastFetchDurationMs: cache.lastFetchDurationMs,
    reportedDebrisCount: cache.debrisCount,
    accounting: cache.accounting,
    etag: cache.etag,
    warning: cache.warning,
    lastError: cache.lastError,
    pendingReason: isPending
      ? (catalogueState === 'loading' ? 'Catalogue initialization in progress.' : 'Catalogue has not yet been initialized on this server instance.')
      : (catalogueState === 'failed' ? (cache.lastError || 'Catalogue initialization failed.') : null),
    rateLimit: cache.rateLimit,
    attribution: 'KeepTrack API V4 (CC BY-NC 4.0 — non-commercial use) & CelesTrak'
  };
}

function getCachedSummary() {
  return cache.summary;
}

function getObjectById(id) {
  if (!id || !cache.objectIndex) return null;
  return cache.objectIndex.get(String(id).trim()) || null;
}

module.exports = {
  ensureCatalogue,
  ensureSocrates,
  getStatus,
  getCachedSummary,
  getObjectById,
  normalizeKeepTrackRecords,
  parseCelesTrakTleFallback,
  parseValidIsoTimestamp,
  resolveSourceUpdatedAt,
  applyRevalidationToCache,
  resolveCatalogueState,
  createSnapshotId
};
