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
  debrisCount: null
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

function extractNoradId(tle1) {
  if (typeof tle1 !== 'string' || tle1.length < 7) return '';
  return tle1.slice(2, 7).trim();
}

function normalizeKeepTrackRecords(briefRecords, debrisMetaMap) {
  const seen = new Set();
  const classified = [];
  const tuples = [];

  for (const raw of briefRecords) {
    if (!raw || typeof raw.tle1 !== 'string' || typeof raw.tle2 !== 'string') continue;
    const id = extractNoradId(raw.tle1);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const extra = debrisMetaMap?.get(id);
    const name = String(raw.name || extra?.name || `OBJECT ${id}`).trim();
    const altName = raw.altName || extra?.altName || '';
    const source = String(raw.source || extra?.source || 'spacetrack').toLowerCase();
    const objectType = classifyObjectType(raw.type ?? extra?.type, name, source);
    const status = classifyStatus(raw.status ?? extra?.status, objectType);
    const constellation = classifyConstellation(name, altName);
    const purpose = String(raw.purpose || extra?.purpose || '').trim();
    const category = classifyCategory(objectType, status, constellation, purpose, name);
    const elements = parseTleMeanElements(raw.tle2);
    const regime = classifyRegime(elements);
    const country = normalizeCountry(raw.country || extra?.country);
    const rawCountry = String(raw.country || extra?.country || '').trim();
    const launchDate = raw.launchDate || extra?.launchDate || null;
    const rcs = raw.rcs || extra?.rcs || null;
    const epoch = parseTleEpochIso(raw.tle1);
    const dims = extra && (extra.length || extra.diameter || extra.span)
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

    // Compact tuple format for fast wire transfer across 51k+ objects:
    // [0:id, 1:name, 2:tle1, 3:tle2, 4:objectType, 5:status, 6:constellation, 7:category, 8:regime, 9:country, 10:purpose, 11:launchDate, 12:rcs, 13:source, 14:altName, 15:rawCountry, 16:dims]
    tuples.push([
      id,
      name,
      raw.tle1,
      raw.tle2,
      objectType,
      status,
      constellation,
      category,
      regime,
      country,
      purpose,
      launchDate,
      rcs,
      source,
      altName,
      rawCountry,
      dims
    ]);
  }

  return { classified, tuples };
}

function parseCelesTrakTleFallback(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const classified = [];
  const tuples = [];
  const seen = new Set();

  for (let i = 0; i + 2 < lines.length;) {
    const name = lines[i];
    const tle1 = lines[i + 1];
    const tle2 = lines[i + 2];
    if (!tle1.startsWith('1 ') || !tle2.startsWith('2 ')) {
      i += 1;
      continue;
    }
    const id = extractNoradId(tle1);
    if (id && !seen.has(id)) {
      seen.add(id);
      const objectType = classifyObjectType(1, name, 'celestrak');
      const status = 'Operational';
      const constellation = classifyConstellation(name, '');
      const category = classifyCategory(objectType, status, constellation, '', name);
      const elements = parseTleMeanElements(tle2);
      const regime = classifyRegime(elements);
      const epoch = parseTleEpochIso(tle1);
      classified.push({
        id,
        name,
        objectType,
        status,
        constellation,
        category,
        regime,
        country: 'INTL',
        source: 'celestrak',
        elements,
        epochMs: epoch ? epoch.getTime() : null
      });
      tuples.push([
        id, name, tle1, tle2, objectType, status, constellation, category, regime,
        'INTL', '', null, null, 'celestrak', '', '', null
      ]);
    }
    i += 3;
  }
  return { classified, tuples };
}

async function fetchKeepTrackCatalogue() {
  // 1) Lightweight freshness check before pulling the 15 MB brief payload
  let remoteUpdatedAt = null;
  let remoteEtag = null;
  try {
    const metaRes = await fetch(`${KEEPTRACK_BASE}/v4/sats/brief/last-update`, {
      headers: makeAuthHeaders(),
      signal: AbortSignal.timeout(8000)
    });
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
  const briefRes = await fetch(`${KEEPTRACK_BASE}/v4/sats/brief`, {
    headers: briefHeaders,
    signal: AbortSignal.timeout(45000)
  });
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
          const id = extractNoradId(item?.tle1);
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
          const id = extractNoradId(item?.tle1);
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

  const { classified, tuples } = normalizeKeepTrackRecords(briefRecords, debrisMetaMap);
  const nowIso = new Date().toISOString();
  const summary = computeSummary(classified, {
    source: 'keeptrack',
    sourceLabel: 'KeepTrack API V4 (Space-Track / CelesTrak / Vimpel / SatNOGS)',
    attribution: 'Orbital data via KeepTrack API V4 (CC BY-NC 4.0 — non-commercial use).',
    fetchedAt: nowIso,
    sourceUpdatedAt: remoteUpdatedAt || briefRes.headers.get('last-modified') || nowIso,
    etag: newEtag,
    reportedDebrisCount: debrisCount,
    warning: null
  });

  cache.cataloguePayload = JSON.stringify({
    version: 2,
    source: 'keeptrack',
    attribution: summary.attribution,
    fetchedAt: nowIso,
    sourceUpdatedAt: summary.sourceUpdatedAt,
    etag: newEtag,
    fields: [
      'id', 'name', 'tle1', 'tle2', 'objectType', 'status', 'constellation',
      'category', 'regime', 'country', 'purpose', 'launchDate', 'rcs', 'source',
      'altName', 'rawCountry', 'dims'
    ],
    summary,
    objects: tuples
  });
  cache.summary = summary;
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
  const { classified, tuples } = parseCelesTrakTleFallback(text);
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
    warning: reason
  });

  cache.cataloguePayload = JSON.stringify({
    version: 2,
    source: 'celestrak-fallback',
    attribution: summary.attribution,
    fetchedAt: nowIso,
    sourceUpdatedAt: nowIso,
    etag: null,
    fields: [
      'id', 'name', 'tle1', 'tle2', 'objectType', 'status', 'constellation',
      'category', 'regime', 'country', 'purpose', 'launchDate', 'rcs', 'source',
      'altName', 'rawCountry', 'dims'
    ],
    summary,
    objects: tuples
  });
  cache.summary = summary;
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
    return cache;
  }

  if (cache.inFlight) {
    await cache.inFlight;
    return cache;
  }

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
  return {
    keepTrackConfigured: Boolean(getKeepTrackKey()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    source: cache.source || (getKeepTrackKey() ? 'pending-keeptrack' : 'pending-fallback'),
    fetchedAt: cache.fetchedAt,
    sourceUpdatedAt: cache.sourceUpdatedAt,
    totalObjects: cache.summary?.totalObjects ?? null,
    reportedDebrisCount: cache.debrisCount,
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
