import * as satellite from 'satellite.js';

export const EARTH_RADIUS_KM = 6378.137;
export const EARTH_MU_KM3_S2 = 398600.4418;
export const DEG = Math.PI / 180;
function resolveApiBaseUrl() {
  try {
    const raw = (typeof window !== 'undefined' && window.__ORBITAL_CONFIG__?.apiBaseUrl)
      || (typeof document !== 'undefined' && document.querySelector('meta[name="orbital-api-base"]')?.getAttribute('content'))
      || '';
    const trimmed = String(raw).trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

const API_BASE = resolveApiBaseUrl();
const OMM_URL = `${API_BASE}/api/omm`;
const TLE_URL = `${API_BASE}/api/tle`;
const CATALOGUE_URL = `${API_BASE}/api/catalogue`;
const CATALOGUE_PREVIEW_URL = `${API_BASE}/api/catalogue/preview`;
const CATALOGUE_SUMMARY_URL = `${API_BASE}/api/catalogue/summary`;
const CATALOGUE_STATUS_URL = `${API_BASE}/api/catalogue/status`;
const SOCRATES_URL = `${API_BASE}/api/socrates`;
const AI_ANALYZE_URL = `${API_BASE}/api/ai/analyze`;
const AI_STREAM_URL = `${API_BASE}/api/ai/stream`;
const IDB_NAME = 'orbital_catalogue_cache_v3';
const IDB_STORE = 'datasets';
const IDB_KEY_FULL = 'full_catalogue';
const IDB_TTL_MS = 30 * 60 * 1000;
const JULIAN_UNIX_EPOCH = 2440587.5;
const DAY_SECONDS = 86400;
const TWO_PI = Math.PI * 2;

export const REFERENCE_FRAME_INFO = Object.freeze({
  propagationFrame: 'TEME (True Equator, Mean Equinox)',
  earthRotation: 'GMST (Greenwich Mean Sidereal Time, UTC)',
  timeStandard: 'UTC',
  positionUnits: 'km',
  velocityUnits: 'km/s',
  elementType: 'SGP4/SDP4 General-Perturbation Mean Elements (not osculating Keplerian)'
});

export const SGP4_ERROR_LABELS = Object.freeze({
  0: 'OK',
  1: 'Mean eccentricity or motion out of range',
  2: 'Mean motion negative',
  3: 'Perturbed eccentricity out of range',
  4: 'Semi-latus rectum below zero',
  5: 'Epoch elements sub-orbital',
  6: 'Satellite decayed below Earth surface'
});

const TIME_MODE_STORAGE_KEY = 'orbital_time_display_mode';

export function getLocalTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getTimeDisplayMode() {
  try {
    const saved = window.localStorage.getItem(TIME_MODE_STORAGE_KEY);
    if (saved === 'utc' || saved === 'local') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'local';
}

export function setTimeDisplayMode(mode) {
  const next = mode === 'utc' ? 'utc' : 'local';
  try {
    window.localStorage.setItem(TIME_MODE_STORAGE_KEY, next);
  } catch {
    // ignore storage restrictions
  }
  return next;
}

export function formatDisplayDateTime(value, { mode = getTimeDisplayMode(), includeZone = true, includeSeconds = true } = {}) {
  if (!value) return 'Unknown timestamp';
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Invalid timestamp';
  const isUtc = mode === 'utc';
  const tz = isUtc ? 'UTC' : getLocalTimeZone();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {}),
      hour12: false,
      ...(includeZone ? { timeZoneName: 'short' } : {})
    }).formatToParts(date);
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    const timeStr = includeSeconds ? `${get('hour')}:${get('minute')}:${get('second')}` : `${get('hour')}:${get('minute')}`;
    const zoneStr = includeZone ? ` ${isUtc ? 'UTC' : (get('timeZoneName') || tz)}` : '';
    return `${get('year')}-${get('month')}-${get('day')} ${timeStr}${zoneStr}`;
  } catch {
    return `${date.toISOString().slice(0, includeSeconds ? 19 : 16).replace('T', ' ')} UTC`;
  }
}

export function formatDisplayTimeOnly(value, { mode = getTimeDisplayMode() } = {}) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  const isUtc = mode === 'utc';
  const tz = isUtc ? 'UTC' : getLocalTimeZone();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short'
    }).formatToParts(date);
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    return `${get('hour')}:${get('minute')}:${get('second')} ${isUtc ? 'UTC' : (get('timeZoneName') || tz)}`;
  } catch {
    return `${date.toISOString().slice(11, 19)} UTC`;
  }
}

export function toDateTimeLocalInputValue(date, mode = getTimeDisplayMode()) {
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  if (mode === 'utc') {
    return d.toISOString().slice(0, 16);
  }
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseUserDateTimeInput(value, mode = getTimeDisplayMode()) {
  if (!value || typeof value !== 'string') return new Date();
  const parsed = mode === 'utc'
    ? new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`)
    : new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : new Date();
}

export function formatElementAge(epochValue, refDate = new Date()) {
  if (!epochValue) return { text: 'Unknown', days: NaN, stale: false };
  const epoch = epochValue instanceof Date ? epochValue : new Date(epochValue);
  if (!Number.isFinite(epoch.getTime())) return { text: 'Invalid', days: NaN, stale: false };
  const diffMs = refDate.getTime() - epoch.getTime();
  const hours = diffMs / 3600000;
  const days = diffMs / 86400000;
  const stale = days > 14;
  if (Math.abs(hours) < 1) {
    return { text: `${Math.round(diffMs / 60000)}m ${diffMs >= 0 ? 'old' : 'ahead'}`, days, stale: false };
  }
  if (Math.abs(days) < 2) {
    return { text: `${Math.abs(hours).toFixed(1)}h ${diffMs >= 0 ? 'old' : 'ahead'}`, days, stale: false };
  }
  return {
    text: `${Math.abs(days).toFixed(1)}d ${diffMs >= 0 ? 'old' : 'ahead'}${stale ? ' (stale)' : ''}`,
    days,
    stale
  };
}

function julianDate(date) {
  return JULIAN_UNIX_EPOCH + date.getTime() / (DAY_SECONDS * 1000);
}

export function greenwichMeanSiderealTime(date) {
  const jd = julianDate(date);
  const centuries = (jd - 2451545) / 36525;
  const degrees = 280.46061837 +
    360.98564736629 * (jd - 2451545) +
    0.000387933 * centuries ** 2 -
    centuries ** 3 / 38710000;
  return ((degrees % 360) + 360) % 360 * DEG;
}

export function sunDirectionEci(date) {
  const daysSinceJ2000 = julianDate(date) - 2451545;
  const meanLongitude = ((280.460 + 0.9856474 * daysSinceJ2000) % 360 + 360) % 360 * DEG;
  const meanAnomaly = ((357.528 + 0.9856003 * daysSinceJ2000) % 360 + 360) % 360 * DEG;
  const eclipticLongitude = meanLongitude +
    (1.915 * Math.sin(meanAnomaly) + 0.020 * Math.sin(2 * meanAnomaly)) * DEG;
  const obliquity = (23.439 - 0.0000004 * daysSinceJ2000) * DEG;
  return {
    x: Math.cos(eclipticLongitude),
    y: Math.cos(obliquity) * Math.sin(eclipticLongitude),
    z: Math.sin(obliquity) * Math.sin(eclipticLongitude)
  };
}

export function orbitalPeriodSeconds(semiMajorAxisKm) {
  if (!Number.isFinite(semiMajorAxisKm) || semiMajorAxisKm <= EARTH_RADIUS_KM) return NaN;
  return TWO_PI * Math.sqrt(semiMajorAxisKm ** 3 / EARTH_MU_KM3_S2);
}

export function circularPeriodSeconds(radiusKm) {
  return orbitalPeriodSeconds(radiusKm);
}

export function circularSpeedKmS(radiusKm) {
  if (!Number.isFinite(radiusKm) || radiusKm <= EARTH_RADIUS_KM) return NaN;
  return Math.sqrt(EARTH_MU_KM3_S2 / radiusKm);
}

export function parseTleEpoch(line1) {
  if (typeof line1 !== 'string' || line1.length < 32) return null;
  const yearField = Number(line1.slice(18, 20));
  const dayOfYear = Number(line1.slice(20, 32));
  if (!Number.isInteger(yearField) || !Number.isFinite(dayOfYear) || dayOfYear < 1 || dayOfYear >= 367) return null;
  const year = yearField >= 57 ? 1900 + yearField : 2000 + yearField;
  return new Date(Date.UTC(year, 0, 1) + (dayOfYear - 1) * DAY_SECONDS * 1000);
}

export function parseTleMeanElements(line2) {
  if (typeof line2 !== 'string' || line2.length < 63) return null;
  const incDeg = Number(line2.slice(8, 16));
  const raanDeg = Number(line2.slice(17, 25));
  const eccStr = line2.slice(26, 33).trim();
  const eccentricity = eccStr ? Number(`0.${eccStr}`) : NaN;
  const argPericenterDeg = Number(line2.slice(34, 42));
  const meanAnomalyDeg = Number(line2.slice(43, 51));
  const meanMotionRevPerDay = Number(line2.slice(52, 63));
  if (![incDeg, raanDeg, eccentricity, argPericenterDeg, meanAnomalyDeg, meanMotionRevPerDay].every(Number.isFinite) || meanMotionRevPerDay <= 0) {
    return null;
  }
  const nRadSec = (meanMotionRevPerDay * TWO_PI) / DAY_SECONDS;
  const semiMajorAxisKm = Math.cbrt(EARTH_MU_KM3_S2 / (nRadSec * nRadSec));
  return {
    meanMotionRevPerDay,
    eccentricity,
    inclinationDeg: incDeg,
    raanDeg,
    argPericenterDeg,
    meanAnomalyDeg,
    semiMajorAxisKm,
    perigeeAltKm: semiMajorAxisKm * (1 - eccentricity) - EARTH_RADIUS_KM,
    apogeeAltKm: semiMajorAxisKm * (1 + eccentricity) - EARTH_RADIUS_KM,
    meanAltKm: semiMajorAxisKm - EARTH_RADIUS_KM
  };
}

function cacheSatrecMeta(satrec, object) {
  const frac = Number.isFinite(satrec.jdsatepochF) ? satrec.jdsatepochF : 0;
  satrec._epochUnixSec = (satrec.jdsatepoch + frac - JULIAN_UNIX_EPOCH) * DAY_SECONDS;
  if (!object.meanElements) {
    const nRevDay = (satrec.no * 1440) / TWO_PI;
    const nRadSec = nRevDay > 0 ? (nRevDay * TWO_PI) / DAY_SECONDS : NaN;
    const semiMajorAxisKm = Number.isFinite(nRadSec) ? Math.cbrt(EARTH_MU_KM3_S2 / (nRadSec * nRadSec)) : NaN;
    object.meanElements = {
      meanMotionRevPerDay: nRevDay,
      eccentricity: satrec.ecco,
      inclinationDeg: satrec.inclo / DEG,
      raanDeg: satrec.nodeo / DEG,
      argPericenterDeg: satrec.argpo / DEG,
      meanAnomalyDeg: satrec.mo / DEG,
      semiMajorAxisKm,
      perigeeAltKm: semiMajorAxisKm * (1 - satrec.ecco) - EARTH_RADIUS_KM,
      apogeeAltKm: semiMajorAxisKm * (1 + satrec.ecco) - EARTH_RADIUS_KM,
      meanAltKm: semiMajorAxisKm - EARTH_RADIUS_KM
    };
  }
}

export function getSatrec(object) {
  if (!object || object.kind === 'kepler') return null;
  if (object.satrec) return object.satrec;
  if (object.line1 === 'OMM' && object.line2) {
    try {
      const omm = typeof object.omm === 'object' && object.omm ? object.omm : JSON.parse(object.line2);
      const satrec = satellite.json2satrec({
        ...omm,
        TIME_SYSTEM: omm.TIME_SYSTEM || 'UTC',
        EPOCH: new Date(omm.EPOCH).toISOString()
      });
      if (satrec && satrec.error === 0) {
        cacheSatrecMeta(satrec, object);
        object.satrec = satrec;
        object._sgp4ErrorCode = 0;
        return satrec;
      }
      const code = satrec?.error ?? -1;
      object._sgp4Invalid = true;
      object._sgp4ErrorCode = code;
      object._sgp4Reason = SGP4_ERROR_LABELS[code] || `OMM satrec error ${code}`;
    } catch (err) {
      object._sgp4Invalid = true;
      object._sgp4ErrorCode = -1;
      object._sgp4Reason = err?.message || 'OMM parse failed';
    }
    return null;
  }
  if (object.line1 && object.line2) {
    try {
      const satrec = satellite.twoline2satrec(object.line1, object.line2);
      if (satrec && satrec.error === 0) {
        cacheSatrecMeta(satrec, object);
        object.satrec = satrec;
        object._sgp4ErrorCode = 0;
        return satrec;
      }
      const code = satrec?.error ?? -1;
      object._sgp4Invalid = true;
      object._sgp4ErrorCode = code;
      object._sgp4Reason = SGP4_ERROR_LABELS[code] || `TLE satrec error ${code}`;
    } catch (err) {
      object._sgp4Invalid = true;
      object._sgp4ErrorCode = -1;
      object._sgp4Reason = err?.message || 'TLE parse failed';
    }
  }
  return null;
}

export function parseTle(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const objects = [];
  for (let index = 0; index + 2 < lines.length;) {
    const name = lines[index];
    const line1 = lines[index + 1];
    const line2 = lines[index + 2];
    if (!line1.startsWith('1 ') || !line2.startsWith('2 ')) {
      index += 1;
      continue;
    }
    const satrec = satellite.twoline2satrec(line1, line2);
    if (satrec.error === 0) {
      const mean = parseTleMeanElements(line2);
      objects.push({
        id: line1.slice(2, 7).trim(),
        name,
        kind: 'sgp4',
        source: 'CelesTrak GP TLE fallback',
        objectType: /\bR\/B\b/i.test(name) ? 'ROCKET BODY' : /\bDEB\b/i.test(name) ? 'DEBRIS' : 'PAYLOAD',
        status: 'Unknown',
        constellation: 'Other',
        category: 'Active / Other Payload',
        regime: mean ? (mean.eccentricity >= 0.25 ? 'HEO' : mean.meanMotionRevPerDay >= 0.9 && mean.meanMotionRevPerDay <= 1.12 ? 'GEO' : mean.meanAltKm < 2000 ? 'LEO' : 'MEO') : 'UNKNOWN',
        country: 'INTL',
        purpose: '',
        launchDate: null,
        rcs: null,
        altName: '',
        rawCountry: '',
        dims: null,
        epoch: parseTleEpoch(line1),
        line1,
        line2,
        satrec,
        meanElements: mean || {
          meanMotionRevPerDay: satrec.no * 1440 / TWO_PI,
          eccentricity: satrec.ecco,
          inclinationDeg: satrec.inclo / DEG,
          raanDeg: satrec.nodeo / DEG,
          argPericenterDeg: satrec.argpo / DEG,
          meanAnomalyDeg: satrec.mo / DEG
        }
      });
    }
    index += 3;
  }
  return objects;
}

const VERIFIED_STATION_IDS = new Set([
  '25544', // ISS (ZARYA)
  '48274', // CSS (TIANHE)
  '53239', // WENTIAN
  '54216'  // MENGTIAN
]);
const NON_STATION_IDS = new Set([
  '8709' // UME (ISS) — JAXA Ionosphere Sounding Satellite, NOT the International Space Station
]);
const NON_STATION_TOKEN_RE = /\b(?:DEB|DEBRIS|R\/B|ROCKET BODY|FRAG|ADAPTER|SHROUD|TOOLBAG|COVER|PANEL)\b/i;
const EXACT_STATION_NAME_RE = /^(?:INTERNATIONAL\s+SPACE\s+STATION(?:\s*\(ISS\))?|ISS(?:\s*\((?:ZARYA|NAUKA|PIRS|POISK|RASSVET)\))?|ZARYA|TIANGONG(?:[- ]?\d+)?|TIANHE|WENTIAN|MENGTIAN|CSS\s*\((?:TIANHE|WENTIAN|MENGTIAN)\))$/i;

export function isSpaceStationObject(object) {
  const type = String(object?.objectType || '').toUpperCase();
  if (type === 'DEBRIS' || type === 'ROCKET BODY' || type === 'UNCLASSIFIED') return false;
  const name = String(object?.name || '').trim();
  const idNorm = String(object?.id ?? '').trim().replace(/^0+(?=\d)/, '');
  if (idNorm && NON_STATION_IDS.has(idNorm)) return false;
  if (idNorm && VERIFIED_STATION_IDS.has(idNorm)) return true;
  if (NON_STATION_TOKEN_RE.test(name)) return false;
  if (EXACT_STATION_NAME_RE.test(name)) return true;
  const constellation = String(object?.constellation || '').trim();
  if (constellation === 'Space Stations' && !/\bUME\b/i.test(name)) return true;
  return false;
}

export function parseOmm(records) {
  if (!Array.isArray(records)) throw new Error('The CelesTrak OMM response was not a JSON array.');
  return records.flatMap((record) => {
    if (!record || typeof record !== 'object') return [];
    if (String(record.TIME_SYSTEM ?? 'UTC').toUpperCase() !== 'UTC') return [];
    const epochText = String(record.EPOCH ?? '');
    const isUtcWithoutZone = !/(?:Z|[+-]\d{2}:\d{2})$/i.test(epochText);
    const epoch = new Date(isUtcWithoutZone ? `${epochText}Z` : epochText);
    if (!Number.isFinite(epoch.getTime())) return [];
    const id = String(record.NORAD_CAT_ID ?? record.OBJECT_ID ?? '').trim();
    if (!id) return [];
    const nRevDay = Number(record.MEAN_MOTION);
    const ecc = Number(record.ECCENTRICITY);
    const nRadSec = nRevDay > 0 ? (nRevDay * TWO_PI) / DAY_SECONDS : NaN;
    const semiMajorAxisKm = Number.isFinite(nRadSec) ? Math.cbrt(EARTH_MU_KM3_S2 / (nRadSec * nRadSec)) : NaN;
    const meanAltKm = Number.isFinite(semiMajorAxisKm) ? semiMajorAxisKm - EARTH_RADIUS_KM : NaN;
    const meanElements = {
      meanMotionRevPerDay: nRevDay,
      eccentricity: ecc,
      inclinationDeg: Number(record.INCLINATION),
      raanDeg: Number(record.RA_OF_ASC_NODE),
      argPericenterDeg: Number(record.ARG_OF_PERICENTER),
      meanAnomalyDeg: Number(record.MEAN_ANOMALY),
      semiMajorAxisKm,
      meanAltKm
    };
    if (!Number.isFinite(nRevDay) || !Number.isFinite(ecc) || !Number.isFinite(meanElements.inclinationDeg)) return [];
    const satrec = satellite.json2satrec({ ...record, TIME_SYSTEM: 'UTC', EPOCH: epoch.toISOString() });
    if (!satrec || satrec.error !== 0) return [];
    const name = String(record.OBJECT_NAME ?? record.OBJECT_ID ?? 'Unnamed tracked object');
    const objectType = String(record.OBJECT_TYPE ?? 'PAYLOAD').toUpperCase();
    const isStation = isSpaceStationObject({ id, name, objectType });
    const regime = ecc >= 0.25 ? 'HEO' : nRevDay >= 0.9 && nRevDay <= 1.12 ? 'GEO' : meanAltKm < 2000 ? 'LEO' : 'MEO';
    return [{
      id,
      name,
      kind: 'sgp4',
      source: 'CelesTrak GP OMM JSON',
      objectType,
      status: 'Operational',
      constellation: isStation ? 'Space Stations' : 'Other',
      category: isStation ? 'Space Station' : 'Active / Other Payload',
      regime,
      country: String(record.COUNTRY_CODE || 'INTL'),
      purpose: '',
      launchDate: null,
      rcs: null,
      altName: '',
      rawCountry: '',
      dims: null,
      epoch,
      satrec,
      meanElements
    }];
  });
}

function expandTuple(t) {
  // [0:id, 1:name, 2:tle1 (or 'OMM'), 3:tle2 (or OMM JSON), 4:objectType, 5:status, 6:constellation, 7:category, 8:regime, 9:country, 10:purpose, 11:launchDate, 12:rcs, 13:source, 14:altName, 15:rawCountry, 16:dims]
  const line1 = t[2];
  const line2 = t[3];
  let epoch = null;
  let meanElements = null;
  let omm = null;
  if (line1 === 'OMM' && typeof line2 === 'string') {
    try {
      omm = JSON.parse(line2);
      const parsedEpoch = new Date(omm.EPOCH);
      epoch = Number.isFinite(parsedEpoch.getTime()) ? parsedEpoch : null;
      const nRevDay = Number(omm.MEAN_MOTION);
      const ecc = Number(omm.ECCENTRICITY ?? 0);
      const nRadSec = nRevDay > 0 ? (nRevDay * TWO_PI) / DAY_SECONDS : NaN;
      const semiMajorAxisKm = Number.isFinite(nRadSec) ? Math.cbrt(EARTH_MU_KM3_S2 / (nRadSec * nRadSec)) : NaN;
      meanElements = {
        meanMotionRevPerDay: nRevDay,
        eccentricity: ecc,
        inclinationDeg: Number(omm.INCLINATION ?? 0),
        raanDeg: Number(omm.RA_OF_ASC_NODE ?? 0),
        argPericenterDeg: Number(omm.ARG_OF_PERICENTER ?? 0),
        meanAnomalyDeg: Number(omm.MEAN_ANOMALY ?? 0),
        semiMajorAxisKm,
        perigeeAltKm: semiMajorAxisKm * (1 - ecc) - EARTH_RADIUS_KM,
        apogeeAltKm: semiMajorAxisKm * (1 + ecc) - EARTH_RADIUS_KM,
        meanAltKm: semiMajorAxisKm - EARTH_RADIUS_KM
      };
    } catch {
      omm = null;
    }
  } else {
    epoch = parseTleEpoch(line1);
    meanElements = parseTleMeanElements(line2);
  }
  return {
    id: t[0],
    name: t[1],
    kind: 'sgp4',
    line1,
    line2,
    omm,
    satrec: null, // lazily compiled on propagation
    _sgp4Invalid: false,
    _sgp4Reason: null,
    objectType: t[4] || 'UNKNOWN',
    status: t[5] || 'Unknown',
    constellation: t[6] || 'Other',
    category: t[7] || 'Unclassified',
    regime: t[8] || 'UNKNOWN',
    country: t[9] || 'UNKNOWN',
    purpose: t[10] || '',
    launchDate: t[11] || null,
    rcs: t[12] || null,
    source: t[13] || 'keeptrack',
    altName: t[14] || '',
    rawCountry: t[15] || '',
    dims: t[16] || null,
    epoch,
    meanElements
  };
}

export function makeDemoCatalog(epoch = new Date()) {
  const objects = [
    { id: 'DEMO-LEO-1', name: 'DEMO / LEO POLAR', a: EARTH_RADIUS_KM + 570, e: 0.008, i: 97.4, raan: 12, argp: 40, anomaly: 0, objectType: 'PAYLOAD', category: 'Science / Earth Obs', regime: 'LEO' },
    { id: 'DEMO-LEO-2', name: 'DEMO / LEO MID-INCLINATION', a: EARTH_RADIUS_KM + 780, e: 0.015, i: 53.2, raan: 86, argp: 15, anomaly: 135, objectType: 'PAYLOAD', category: 'Communications', regime: 'LEO' },
    { id: 'DEMO-MEO-1', name: 'DEMO / MEO', a: EARTH_RADIUS_KM + 20200, e: 0.04, i: 55, raan: 225, argp: 90, anomaly: 250, objectType: 'PAYLOAD', category: 'Navigation', regime: 'MEO' },
    { id: 'DEMO-HEO-1', name: 'DEMO / ELLIPTICAL', a: 26500, e: 0.35, i: 63.4, raan: 310, argp: 210, anomaly: 315, objectType: 'DEBRIS', category: 'Debris', regime: 'HEO' }
  ].map((item) => ({
    id: item.id,
    name: item.name,
    kind: 'kepler',
    source: 'DEMONSTRATION — SYNTHETIC TWO-BODY ORBIT',
    objectType: item.objectType,
    status: 'Synthetic',
    constellation: 'Demo',
    category: item.category,
    regime: item.regime,
    country: 'SYNTH',
    purpose: 'Demonstration orbit',
    launchDate: null,
    rcs: null,
    dims: null,
    epoch,
    elements: {
      a: item.a,
      e: item.e,
      i: item.i * DEG,
      raan: item.raan * DEG,
      argp: item.argp * DEG,
      meanAnomaly: item.anomaly * DEG
    }
  }));
  return {
    objects,
    source: 'demo',
    attribution: 'Synthetic two-body demonstration orbits.',
    fetchedAt: null,
    sourceUpdatedAt: null,
    summary: null,
    accounting: {
      rawReturned: objects.length,
      duplicatesRemoved: 0,
      missingOrInvalidElements: 0,
      usableElements: objects.length,
      tleRecords: 0,
      ommRecords: 0,
      excludedSamples: []
    }
  };
}

function openCatalogueIdb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCatalogueCache() {
  const db = await openCatalogueIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY_FULL);
      req.onsuccess = () => {
        const entry = req.result;
        db.close();
        if (!entry || !entry.payload || !Array.isArray(entry.payload.objects) || !entry.savedAt) {
          resolve(null);
          return;
        }
        if (Date.now() - entry.savedAt > IDB_TTL_MS) {
          resolve(null);
          return;
        }
        resolve(entry);
      };
      req.onerror = () => { db.close(); resolve(null); };
    } catch {
      try { db.close(); } catch {}
      resolve(null);
    }
  });
}

async function writeCatalogueCache(payload, etag = null) {
  if (!payload || payload.source !== 'keeptrack' || !Array.isArray(payload.objects) || payload.objects.length < 100) return;
  const db = await openCatalogueIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ payload, etag, savedAt: Date.now() }, IDB_KEY_FULL);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    } catch {
      try { db.close(); } catch {}
      resolve();
    }
  });
}

function hydrateCataloguePayload(payload, { cacheHit = false, refreshCooldownSeconds = 0, fromBrowserCache = false, attempts = 1, timing = null } = {}) {
  const tExpStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const objects = payload.objects.map(expandTuple);
  const expandMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tExpStart;
  const fetchedAt = payload.fetchedAt ? new Date(payload.fetchedAt) : new Date();
  const parsedSourceUpdatedAt = payload.sourceUpdatedAt ? new Date(payload.sourceUpdatedAt) : null;
  const sourceUpdatedAt = parsedSourceUpdatedAt && Number.isFinite(parsedSourceUpdatedAt.getTime())
    ? parsedSourceUpdatedAt
    : null;
  const accounting = payload.accounting || payload.summary?.accounting || {
    rawReturned: objects.length,
    duplicatesRemoved: 0,
    missingOrInvalidElements: 0,
    usableElements: objects.length,
    tleRecords: objects.filter((o) => o.line1 !== 'OMM').length,
    ommRecords: objects.filter((o) => o.line1 === 'OMM').length,
    excludedSamples: []
  };
  return {
    objects,
    partial: Boolean(payload.partial),
    totalObjectsReported: Number.isFinite(payload.totalObjects) ? payload.totalObjects : objects.length,
    source: payload.source || 'keeptrack',
    format: payload.source === 'keeptrack' ? 'KeepTrack API V4' : 'CelesTrak GP Stations (Limited Subset)',
    attribution: payload.attribution || 'Orbital data via KeepTrack API V4 (CC BY-NC 4.0 — non-commercial use).',
    fetchedAt,
    sourceUpdatedAt,
    etag: payload.etag || null,
    cacheHit,
    fromBrowserCache,
    refreshCooldownSeconds: Number.isFinite(refreshCooldownSeconds) && refreshCooldownSeconds > 0 ? refreshCooldownSeconds : 0,
    attempts: Number.isFinite(attempts) && attempts > 0 ? attempts : 1,
    summary: payload.summary || null,
    accounting,
    warning: payload.summary?.warning || '',
    timing: timing ? { ...timing, expandMs: Number(expandMs.toFixed(1)) } : { expandMs: Number(expandMs.toFixed(1)) }
  };
}

export async function loadCachedCatalogue() {
  const entry = await readCatalogueCache();
  if (!entry) return null;
  return hydrateCataloguePayload(entry.payload, {
    cacheHit: true,
    fromBrowserCache: true,
    timing: { downloadMs: 0, parseMs: 0 }
  });
}

export async function loadCataloguePreview({ signal = null } = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const response = await fetch(CATALOGUE_PREVIEW_URL, {
    signal: signal || AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error(`Preview endpoint returned HTTP ${response.status}`);
  const tHeaders = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const payload = await response.json();
  const tParsed = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!payload || !Array.isArray(payload.objects) || payload.objects.length === 0) {
    throw new Error('Catalogue preview returned no objects.');
  }
  const cacheHeader = (response.headers.get('x-orbital-cache') || '').toUpperCase();
  const totalHeader = Number(response.headers.get('x-orbital-total') || payload.totalObjects || payload.objects.length);
  const partialHeader = response.headers.get('x-orbital-partial') === 'true' || Boolean(payload.partial);
  return hydrateCataloguePayload({ ...payload, partial: partialHeader, totalObjects: totalHeader }, {
    cacheHit: cacheHeader === 'HIT',
    timing: {
      ttfbMs: Number((tHeaders - t0).toFixed(1)),
      downloadMs: Number((tParsed - t0).toFixed(1))
    }
  });
}

export async function loadFullCatalogue({ refresh = false, onStage = null, useBrowserCache = true } = {}) {
  const MAX_ATTEMPTS = 2;
  const ATTEMPT_TIMEOUTS_MS = [30000, 25000];
  let attemptsMade = 0;

  try {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let cachedEntry = null;
    if (!refresh && useBrowserCache) {
      cachedEntry = await readCatalogueCache();
    }

    const url = refresh ? `${CATALOGUE_URL}?refresh=1` : CATALOGUE_URL;
    const headers = {};
    if (!refresh && cachedEntry?.etag) {
      headers['If-None-Match'] = cachedEntry.etag;
    }

    let response = null;
    let tHeaders = t0;
    let lastAttemptError = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      attemptsMade = attempt;
      if (attempt === 1) {
        if (onStage) onStage('connect', 'Connecting to orbital data source…');
      } else {
        if (onStage) onStage('connect', 'Retrying full orbital catalogue…');
        await new Promise((r) => setTimeout(r, 400));
      }
      try {
        const timeoutMs = ATTEMPT_TIMEOUTS_MS[attempt - 1] ?? 25000;
        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(timeoutMs)
        });
        tHeaders = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (!res.ok && res.status >= 500 && res.status < 600 && attempt < MAX_ATTEMPTS) {
          lastAttemptError = new Error(`Catalogue endpoint returned HTTP ${res.status}`);
          continue;
        }
        response = res;
        lastAttemptError = null;
        break;
      } catch (attemptErr) {
        lastAttemptError = attemptErr;
        if (attempt < MAX_ATTEMPTS) continue;
        throw attemptErr;
      }
    }
    if (!response) {
      throw lastAttemptError || new Error('Catalogue endpoint returned no response.');
    }

    if (response.status === 304 && cachedEntry?.payload) {
      if (onStage) onStage('prepare', 'Using verified browser-cached catalogue…');
      return hydrateCataloguePayload(cachedEntry.payload, {
        cacheHit: true,
        fromBrowserCache: true,
        timing: {
          ttfbMs: Number((tHeaders - t0).toFixed(1)),
          downloadMs: Number((tHeaders - t0).toFixed(1)),
          parseMs: 0
        }
      });
    }

    if (!response.ok) throw new Error(`Catalogue endpoint returned HTTP ${response.status}`);
    if (onStage) onStage('download', 'Retrieving full orbital catalogue…');
    const rawText = await response.text();
    const tDownloaded = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (onStage) onStage('parse', 'Parsing orbital elements…');
    const payload = JSON.parse(rawText);
    const tParsed = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (!payload || !Array.isArray(payload.objects) || payload.objects.length === 0) {
      throw new Error('Catalogue endpoint returned no objects.');
    }

    const etag = response.headers.get('etag') || payload.etag || null;
    if (useBrowserCache && payload.source === 'keeptrack') {
      // Persist asynchronously without blocking rendering
      writeCatalogueCache({ ...payload, etag }, etag).catch(() => {});
    }

    const cacheHeader = (response.headers.get('x-orbital-cache') || '').toUpperCase();
    const cooldownRaw = Number(response.headers.get('x-orbital-refresh-cooldown') || 0);
    const serverFetchMs = Number(response.headers.get('x-orbital-fetch-ms'));
    return hydrateCataloguePayload({ ...payload, etag }, {
      cacheHit: cacheHeader === 'HIT',
      refreshCooldownSeconds: cooldownRaw,
      attempts: attemptsMade,
      timing: {
        ttfbMs: Number((tHeaders - t0).toFixed(1)),
        downloadMs: Number((tDownloaded - t0).toFixed(1)),
        parseMs: Number((tParsed - tDownloaded).toFixed(1)),
        serverFetchMs: Number.isFinite(serverFetchMs) ? serverFetchMs : null,
        rawBytes: rawText.length
      }
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error';
    console.warn('Full catalogue unavailable, falling back to limited CelesTrak OMM/TLE stations feed:', reason);
    const fallback = await loadCatalog();
    const fallbackMsg = fallback.source === 'demo'
      ? `Full catalogue endpoint unavailable after ${attemptsMade || 1} attempt(s) (${reason}), and CelesTrak fallback failed. Showing ${fallback.objects.length} synthetic demonstration orbits — NOT live data.`
      : `Full catalogue endpoint unavailable after ${attemptsMade || 1} attempt(s) (${reason}). Showing limited CelesTrak GP stations subset (${fallback.objects.length} objects) — NOT the complete tracked catalogue.`;
    return {
      ...fallback,
      partial: false,
      totalObjectsReported: fallback.objects.length,
      format: fallback.source === 'demo' ? 'Synthetic Demo (Offline)' : `CelesTrak GP Stations (Limited Subset — ${fallback.objects.length} objects)`,
      cacheHit: false,
      fromBrowserCache: false,
      refreshCooldownSeconds: 0,
      attempts: attemptsMade || 1,
      fallbackReason: reason,
      warning: [fallbackMsg, fallback.warning].filter(Boolean).join(' ')
    };
  }
}

export async function loadCatalogueSummary() {
  const response = await fetch(CATALOGUE_SUMMARY_URL, { signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`Summary endpoint returned HTTP ${response.status}`);
  return response.json();
}

export async function loadCatalogueStatus() {
  const response = await fetch(CATALOGUE_STATUS_URL, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Status endpoint returned HTTP ${response.status}`);
  return response.json();
}

export async function loadSocrates() {
  const response = await fetch(SOCRATES_URL, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`SOCRATES endpoint returned HTTP ${response.status}`);
  return response.json();
}

export async function askOrbitalAnalyst({ mode = 'general', question, context = null, signal = null }) {
  const response = await fetch(AI_ANALYZE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, question, context }),
    signal: signal || AbortSignal.timeout(40000)
  });
  let json = {};
  try {
    json = await response.json();
  } catch {
    json = {};
  }
  if (!response.ok) {
    const err = new Error(json.error || `AI analysis failed (HTTP ${response.status}).`);
    err.code = json.code || `HTTP_${response.status}`;
    err.retryable = Boolean(json.retryable ?? (response.status >= 500 || response.status === 429));
    if (Number.isFinite(Number(json.retryAfterSeconds))) err.retryAfterSeconds = Number(json.retryAfterSeconds);
    throw err;
  }
  return json;
}

/**
 * Real SSE streaming client for the AI Orbital Analyst.
 * Emits incremental tokens via onDelta(chunkText, accumulatedText).
 * Gracefully falls back to non-streaming /api/ai/analyze if SSE transport is unavailable or interrupted before emitting text.
 */
export async function askOrbitalAnalystStream({
  mode = 'general',
  question,
  context = null,
  signal = null,
  onMeta = null,
  onDelta = null
}) {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const timeoutCtrl = new AbortController();
  let clientTimedOut = false;
  const timer = setTimeout(() => {
    clientTimedOut = true;
    timeoutCtrl.abort(new Error('AI request timed out.'));
  }, 52000);
  const cleanupFns = [];
  let combinedSignal = timeoutCtrl.signal;
  if (signal) {
    if (typeof AbortSignal.any === 'function') {
      combinedSignal = AbortSignal.any([signal, timeoutCtrl.signal]);
    } else {
      const merged = new AbortController();
      const onExternalAbort = () => merged.abort(signal.reason);
      const onTimeoutAbort = () => merged.abort(timeoutCtrl.signal.reason);
      if (signal.aborted) merged.abort(signal.reason);
      else signal.addEventListener('abort', onExternalAbort, { once: true });
      timeoutCtrl.signal.addEventListener('abort', onTimeoutAbort, { once: true });
      cleanupFns.push(() => {
        signal.removeEventListener('abort', onExternalAbort);
        timeoutCtrl.signal.removeEventListener('abort', onTimeoutAbort);
      });
      combinedSignal = merged.signal;
    }
  }

  const NON_FALLBACK_CODES = new Set([
    'KEY_MISSING',
    'AUTH_ERROR',
    'RATE_LIMIT',
    'INVALID_MODE',
    'INVALID_BODY',
    'INVALID_JSON',
    'EMPTY_QUESTION',
    'INVALID_REQUEST',
    'MODEL_UNAVAILABLE',
    'PAYLOAD_TOO_LARGE',
    'TIMEOUT',
    'SERVICE_UNAVAILABLE',
    'UPSTREAM_INTERNAL',
    'CONNECTION_ERROR',
    'UPSTREAM_ERROR',
    'INCOMPLETE_RESPONSE',
    'BUDGET_EXCEEDED',
    'STREAM_CANCELLED'
  ]);
  const EARLY_FALLBACK_MAX_MS = 10000;

  const tryNonStreamingFallback = async (reasonErr) => {
    if (signal?.aborted || reasonErr?.name === 'AbortError') throw reasonErr;
    if (reasonErr?.code && NON_FALLBACK_CODES.has(reasonErr.code)) throw reasonErr;
    const json = await askOrbitalAnalyst({ mode, question, context, signal: combinedSignal });
    const answer = typeof json.answer === 'string' ? json.answer.trim() : '';
    if (!answer) throw reasonErr || new Error('AI service returned an empty response.');
    if (onMeta) onMeta(json);
    if (onDelta) onDelta(answer, answer);
    return {
      ...json,
      answer,
      streamed: false,
      firstTokenMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart),
      totalMs: json.totalMs ?? Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart)
    };
  };

  let receivedAnyDelta = false;

  try {
    const response = await fetch(AI_STREAM_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify({ mode, question, context, stream: true }),
      signal: combinedSignal
    });

    const contentType = response.headers.get('content-type') || '';

    // Non-SSE error or JSON fallback
    if (!response.ok || !/text\/event-stream/i.test(contentType)) {
      let json = {};
      try {
        json = await response.json();
      } catch {
        json = {};
      }
      if (!response.ok) {
        const err = new Error(json.error || `AI analysis failed (HTTP ${response.status}).`);
        err.code = json.code || `HTTP_${response.status}`;
        err.retryable = Boolean(json.retryable ?? (response.status >= 500 || response.status === 429));
        err.requestId = json.requestId || response.headers.get('x-request-id') || null;
        if (Number.isFinite(Number(json.retryAfterSeconds))) err.retryAfterSeconds = Number(json.retryAfterSeconds);
        // Only fall back when the streaming route itself is missing (404) or returned an unstructured 502/504 gateway error.
        if (response.status === 404 || (!json.code && (response.status === 502 || response.status === 504))) {
          return await tryNonStreamingFallback(err);
        }
        throw err;
      }
      const answer = typeof json.answer === 'string' ? json.answer : '';
      if (!answer) {
        const err = new Error('AI service returned an empty response. Please retry.');
        err.code = 'EMPTY_RESPONSE';
        err.retryable = true;
        err.requestId = json.requestId || response.headers.get('x-request-id') || null;
        throw err;
      }
      if (onMeta) onMeta(json);
      if (onDelta) onDelta(answer, answer);
      return {
        ...json,
        answer,
        streamed: false,
        firstTokenMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart),
        totalMs: json.totalMs ?? Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart)
      };
    }

    if (!response.body || typeof response.body.getReader !== 'function') {
      return await tryNonStreamingFallback(new Error('Browser streaming body is unavailable.'));
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let metaInfo = {};
    let doneInfo = {};
    let firstTokenMs = null;

    const handleBlock = (rawBlock) => {
      const lines = rawBlock.split(/\r?\n/);
      let eventType = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) return;
      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        return;
      }
      if (eventType === 'meta') {
        metaInfo = parsed || {};
        if (onMeta) onMeta(metaInfo);
      } else if (eventType === 'delta' && parsed?.text) {
        receivedAnyDelta = true;
        if (firstTokenMs === null) {
          firstTokenMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart);
        }
        accumulated += parsed.text;
        if (onDelta) onDelta(parsed.text, accumulated);
      } else if (eventType === 'done') {
        doneInfo = parsed || {};
      } else if (eventType === 'error') {
        const err = new Error(parsed?.error || 'AI stream interrupted.');
        err.code = parsed?.code || 'STREAM_ERROR';
        err.retryable = Boolean(parsed?.retryable ?? true);
        err.requestId = parsed?.requestId || metaInfo.requestId || response.headers.get('x-request-id') || null;
        if (Number.isFinite(Number(parsed?.retryAfterSeconds))) err.retryAfterSeconds = Number(parsed.retryAfterSeconds);
        err.fromServerEvent = true;
        throw err;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        if (block.trim()) handleBlock(block);
      }
    }
    if (buffer.trim()) handleBlock(buffer);

    if (!accumulated.trim()) {
      const err = new Error('The AI model returned an empty stream. Please retry.');
      err.code = 'EMPTY_RESPONSE';
      err.retryable = true;
      err.requestId = doneInfo.requestId || metaInfo.requestId || response.headers.get('x-request-id') || null;
      const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;
      // Only fall back on an early unexpected EOF before an explicit server `done` event.
      if (!Object.keys(doneInfo).length && elapsedMs < EARLY_FALLBACK_MAX_MS) {
        return await tryNonStreamingFallback(err);
      }
      throw err;
    }

    return {
      ...metaInfo,
      ...doneInfo,
      answer: accumulated.trim(),
      streamed: true,
      firstTokenMs: doneInfo.firstTokenMs ?? firstTokenMs,
      totalMs: doneInfo.totalMs ?? Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart)
    };
  } catch (err) {
    if (clientTimedOut && !signal?.aborted) {
      const timeoutErr = new Error('AI request timed out. Please retry.');
      timeoutErr.code = 'TIMEOUT';
      timeoutErr.retryable = true;
      throw timeoutErr;
    }
    // Never issue a redundant non-streaming request after an explicit server SSE error event.
    if (err?.fromServerEvent || receivedAnyDelta || signal?.aborted || err?.name === 'AbortError') {
      throw err;
    }
    const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;
    if (!NON_FALLBACK_CODES.has(err?.code) && err?.code === 'STREAM_ERROR' && elapsedMs < EARLY_FALLBACK_MAX_MS) {
      return await tryNonStreamingFallback(err);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    cleanupFns.forEach((fn) => fn());
  }
}

export async function loadCatalog() {
  try {
    let response;
    let objects;
    let format = 'OMM JSON';
    let fallbackWarning = '';
    try {
      response = await fetch(OMM_URL, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error(`OMM endpoint returned HTTP ${response.status}`);
      objects = parseOmm(await response.json());
      if (objects.length < 2) throw new Error('The CelesTrak OMM response contained fewer than two valid objects.');
    } catch (ommError) {
      const ommMessage = ommError instanceof Error ? ommError.message : 'Unknown OMM feed error';
      try {
        response = await fetch(TLE_URL, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error(`TLE endpoint returned HTTP ${response.status}`);
        objects = parseTle(await response.text());
        if (objects.length < 2) throw new Error('The CelesTrak TLE response contained fewer than two valid objects.');
        format = 'TLE fallback';
        fallbackWarning = `OMM JSON is unavailable (${ommMessage}); using the live TLE fallback.`;
      } catch (tleError) {
        const tleMessage = tleError instanceof Error ? tleError.message : 'Unknown TLE feed error';
        throw new Error(`OMM JSON failed (${ommMessage}); TLE fallback failed (${tleMessage}).`);
      }
    }
    const sourceTimestamp = response.headers.get('x-orbital-source-fetched-at');
    const parsedTimestamp = sourceTimestamp ? new Date(sourceTimestamp) : new Date();
    const fetchedAt = Number.isFinite(parsedTimestamp.getTime()) ? parsedTimestamp : new Date();
    const staleCount = objects.filter((object) =>
      object.epoch && fetchedAt.getTime() - object.epoch.getTime() > 14 * DAY_SECONDS * 1000
    ).length;
    const warnings = [fallbackWarning];
    if (staleCount) warnings.push(`${staleCount} GP records are more than 14 days past epoch; treat their propagated positions cautiously.`);
    return {
      objects,
      source: 'celestrak-fallback',
      format,
      attribution: 'Orbital elements via CelesTrak public GP feed (limited stations subset).',
      fetchedAt,
      sourceUpdatedAt: null,
      accounting: {
        rawReturned: objects.length,
        duplicatesRemoved: 0,
        missingOrInvalidElements: 0,
        missingIdCount: 0,
        missingElementsCount: 0,
        invalidElementsCount: 0,
        usableElements: objects.length,
        tleRecords: format === 'TLE fallback' ? objects.length : 0,
        ommRecords: format === 'OMM JSON' ? objects.length : 0,
        excludedSamples: []
      },
      warning: warnings.filter(Boolean).join(' ')
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown feed error';
    return {
      ...makeDemoCatalog(),
      warning: `Live orbital feeds are unavailable (${message}). Showing synthetic demonstration orbits; these are not live satellite data.`
    };
  }
}

/**
 * Safeguarded solver for the elliptic Kepler equation M = E - e * sin(E).
 * Supported range: finite M and 0 <= e < 1.
 * Uses symmetry reduction to M in [0, pi], a guaranteed root bracket
 * [M, min(pi, M + e)], and bracketed Newton-Raphson with bisection fallback.
 * Never silently returns an unconverged estimate.
 */
export function solveEllipticKepler(meanAnomalyRad, eccentricity, { tol = 1e-13, maxIterations = 80 } = {}) {
  const e = Number(eccentricity);
  const rawM = Number(meanAnomalyRad);
  if (!Number.isFinite(rawM) || !Number.isFinite(e)) {
    return { converged: false, eccentricAnomaly: NaN, residual: NaN, iterations: 0, reason: 'non-finite-input' };
  }
  if (e < 0 || e >= 1) {
    return { converged: false, eccentricAnomaly: NaN, residual: NaN, iterations: 0, reason: 'eccentricity-out-of-range' };
  }
  const safeTol = Number.isFinite(tol) && tol > 0 ? tol : 1e-13;
  const safeMaxIter = Number.isInteger(maxIterations) && maxIterations > 0 ? maxIterations : 80;

  let M = rawM % TWO_PI;
  if (M < 0) M += TWO_PI;
  if (e === 0 || M === 0 || M === Math.PI) {
    return { converged: true, eccentricAnomaly: M, residual: 0, iterations: 0, reason: 'exact' };
  }

  // Exploit odd symmetry about pi so we solve on [0, pi] where f'(E) = 1 - e cos(E) > 0 strictly
  const mirror = M > Math.PI;
  const Ms = mirror ? TWO_PI - M : M;
  let lo = Ms;
  let hi = Math.min(Math.PI, Ms + e);

  // Initial guess strictly inside [lo, hi]
  let E;
  if (e < 0.8) {
    E = Ms + e * Math.sin(Ms);
  } else {
    // Cubic small-angle starter for high e near periapsis (e -> 1, M -> 0)
    const cubic = Math.cbrt(6 * Ms);
    E = Number.isFinite(cubic) ? cubic : 0.5 * (lo + hi);
  }
  if (!Number.isFinite(E) || E <= lo || E >= hi) {
    E = 0.5 * (lo + hi);
  }

  let converged = false;
  let iterations = 0;
  let residual = NaN;

  for (let iter = 1; iter <= safeMaxIter; iter += 1) {
    iterations = iter;
    const f = E - e * Math.sin(E) - Ms;
    residual = f;
    if (!Number.isFinite(f)) {
      return { converged: false, eccentricAnomaly: NaN, residual: NaN, iterations, reason: 'non-finite-iterate' };
    }
    if (f < 0) lo = E;
    else hi = E;

    const fp = 1 - e * Math.cos(E);
    const step = Number.isFinite(fp) && fp > 0 ? f / fp : NaN;
    if (Math.abs(f) <= safeTol && (hi - lo <= Math.max(safeTol, 1e-12) || (Number.isFinite(step) && Math.abs(step) <= Math.max(safeTol, 1e-12)))) {
      converged = true;
      break;
    }

    let next = Number.isFinite(step) ? E - step : NaN;
    if (!Number.isFinite(next) || next <= lo || next >= hi) {
      next = 0.5 * (lo + hi);
    }
    // Terminate if floating-point bracket is exhausted and residual is already tiny
    if (next === E || hi - lo <= 4 * Number.EPSILON * Math.max(1, E)) {
      E = next;
      residual = E - e * Math.sin(E) - Ms;
      converged = Number.isFinite(residual) && Math.abs(residual) <= Math.max(safeTol * 100, 1e-11);
      break;
    }
    E = next;
  }

  if (!converged) {
    return {
      converged: false,
      eccentricAnomaly: NaN,
      residual: Number.isFinite(residual) ? residual : NaN,
      iterations,
      reason: 'max-iterations-exceeded'
    };
  }

  const finalE = mirror ? TWO_PI - E : E;
  const finalResidual = (finalE - e * Math.sin(finalE)) - M;
  if (!Number.isFinite(finalE) || !Number.isFinite(finalResidual)) {
    return { converged: false, eccentricAnomaly: NaN, residual: NaN, iterations, reason: 'non-finite-solution' };
  }
  return { converged: true, eccentricAnomaly: finalE, residual: finalResidual, iterations, reason: 'ok' };
}

export function propagateKepler(elements, date, epoch = new Date()) {
  if (!elements || typeof elements !== 'object') return null;
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  if (!(epoch instanceof Date) || !Number.isFinite(epoch.getTime())) return null;
  const a = Number(elements.a);
  const e = Number(elements.e);
  if (!Number.isFinite(a) || a <= EARTH_RADIUS_KM || !Number.isFinite(e) || e < 0 || e >= 1 ||
      a * (1 - e) <= EARTH_RADIUS_KM) return null;
  const iRad = elements.i === undefined ? 0 : Number(elements.i);
  const raanRad = elements.raan === undefined ? 0 : Number(elements.raan);
  const argpRad = elements.argp === undefined ? 0 : Number(elements.argp);
  const m0Rad = elements.meanAnomaly === undefined ? 0 : Number(elements.meanAnomaly);
  if (![iRad, raanRad, argpRad, m0Rad].every(Number.isFinite)) return null;

  const meanMotion = Math.sqrt(EARTH_MU_KM3_S2 / (a * a * a));
  const elapsedSeconds = (date.getTime() - epoch.getTime()) / 1000;
  const meanAnomaly = ((m0Rad + meanMotion * elapsedSeconds) % TWO_PI + TWO_PI) % TWO_PI;

  const solved = solveEllipticKepler(meanAnomaly, e);
  if (!solved.converged) return null;
  const eccentricAnomaly = solved.eccentricAnomaly;

  const denominator = 1 - e * Math.cos(eccentricAnomaly);
  if (!Number.isFinite(denominator) || denominator <= 0) return null;
  const x = a * (Math.cos(eccentricAnomaly) - e);
  const y = a * Math.sqrt(1 - e * e) * Math.sin(eccentricAnomaly);
  const vx = -a * meanMotion * Math.sin(eccentricAnomaly) / denominator;
  const vy = a * meanMotion * Math.sqrt(1 - e * e) * Math.cos(eccentricAnomaly) / denominator;
  const cosO = Math.cos(raanRad);
  const sinO = Math.sin(raanRad);
  const cosI = Math.cos(iRad);
  const sinI = Math.sin(iRad);
  const cosW = Math.cos(argpRad);
  const sinW = Math.sin(argpRad);
  const transform = (px, py) => ({
    x: (cosO * cosW - sinO * sinW * cosI) * px + (-cosO * sinW - sinO * cosW * cosI) * py,
    y: (sinO * cosW + cosO * sinW * cosI) * px + (-sinO * sinW + cosO * cosW * cosI) * py,
    z: sinW * sinI * px + cosW * sinI * py
  });
  return { position: transform(x, y), velocity: transform(vx, vy) };
}

export function propagateObject(object, date) {
  if (!object) return null;
  if (object.kind === 'kepler') return propagateKepler(object.elements, date, object.epoch);
  if (object._sgp4Invalid) return null;
  const satrec = getSatrec(object);
  if (!satrec) return null;
  const state = satellite.propagate(satrec, date);
  if (!state?.position || !state?.velocity) return null;
  return { position: state.position, velocity: state.velocity };
}

export function propagatePositionAtSec(object, targetUnixSec, out) {
  if (!object) return false;
  if (object.kind === 'kepler') {
    const state = propagateKepler(object.elements, new Date(targetUnixSec * 1000), object.epoch);
    if (!state) return false;
    out.x = state.position.x;
    out.y = state.position.y;
    out.z = state.position.z;
    return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z);
  }
  if (object._sgp4Invalid) return false;
  const satrec = getSatrec(object);
  if (!satrec) return false;
  const epochSec = Number.isFinite(satrec._epochUnixSec)
    ? satrec._epochUnixSec
    : (satrec.jdsatepoch - JULIAN_UNIX_EPOCH) * DAY_SECONDS;
  const m = (targetUnixSec - epochSec) / 60;
  const state = satellite.sgp4(satrec, m);
  if (!state?.position) {
    const code = satrec.error || 0;
    object._sgp4ErrorCode = code;
    object._sgp4Reason = SGP4_ERROR_LABELS[code] || 'SGP4 propagation returned empty state';
    return false;
  }
  out.x = state.position.x;
  out.y = state.position.y;
  out.z = state.position.z;
  const ok = Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z);
  if (ok) {
    object._sgp4ErrorCode = 0;
    object._sgp4Reason = null;
  } else {
    object._sgp4ErrorCode = -2;
    object._sgp4Reason = 'Non-finite propagated coordinates';
  }
  return ok;
}

export function propagatePositionFast(object, date, _gmst, out) {
  if (!date) return false;
  return propagatePositionAtSec(object, date.getTime() / 1000, out);
}

/**
 * Sample an object's orbital path in TEME km using direct SGP4 minutes-since-epoch
 * (avoids per-step Date allocations and stateToElements overhead).
 */
export function propagateOrbitSamples(object, startDate, durationSeconds = null, steps = 64) {
  if (!object) return [];
  const startSec = (startDate instanceof Date ? startDate.getTime() : Date.now()) / 1000;
  let periodSec = Number(durationSeconds);
  if (!Number.isFinite(periodSec) || periodSec <= 0) {
    const n = object.meanElements?.meanMotionRevPerDay;
    if (Number.isFinite(n) && n > 0) {
      periodSec = DAY_SECONDS / n;
    } else if (Number.isFinite(object.elements?.a)) {
      periodSec = orbitalPeriodSeconds(object.elements.a);
    } else if (Number.isFinite(object.meanElements?.semiMajorAxisKm)) {
      periodSec = orbitalPeriodSeconds(object.meanElements.semiMajorAxisKm);
    }
  }
  if (!Number.isFinite(periodSec) || periodSec <= 0) return [];
  const cappedSec = Math.min(periodSec, 48 * 3600);
  const safeSteps = Math.max(12, Math.min(256, Math.floor(steps)));
  const points = [];

  if (object.kind === 'kepler') {
    for (let s = 0; s <= safeSteps; s += 1) {
      const dt = new Date((startSec + (cappedSec * s) / safeSteps) * 1000);
      const st = propagateKepler(object.elements, dt, object.epoch);
      if (st?.position && Number.isFinite(st.position.x)) points.push(st.position);
    }
    return points;
  }

  if (object._sgp4Invalid) return [];
  const satrec = getSatrec(object);
  if (!satrec) return [];
  const epochSec = Number.isFinite(satrec._epochUnixSec)
    ? satrec._epochUnixSec
    : (satrec.jdsatepoch - JULIAN_UNIX_EPOCH) * DAY_SECONDS;
  const baseMin = (startSec - epochSec) / 60;
  const stepMin = (cappedSec / safeSteps) / 60;
  for (let s = 0; s <= safeSteps; s += 1) {
    const st = satellite.sgp4(satrec, baseMin + s * stepMin);
    const p = st?.position;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) {
      points.push(p);
    }
  }
  return points;
}

export function eciToGeodetic(positionKm, date) {
  if (!positionKm || !Number.isFinite(positionKm.x)) return null;
  try {
    const gmst = greenwichMeanSiderealTime(date);
    const geo = satellite.eciToGeodetic(positionKm, gmst);
    return {
      latitudeDeg: satellite.degreesLat(geo.latitude),
      longitudeDeg: satellite.degreesLong(geo.longitude),
      heightKm: geo.height
    };
  } catch {
    return null;
  }
}

export function computePopulationStats(objects) {
  const counts = {
    total: objects.length,
    byType: {},
    byConstellation: {},
    byRegime: {},
    byStatus: {},
    byCountry: {}
  };
  for (const obj of objects) {
    counts.byType[obj.objectType] = (counts.byType[obj.objectType] || 0) + 1;
    counts.byConstellation[obj.constellation] = (counts.byConstellation[obj.constellation] || 0) + 1;
    counts.byRegime[obj.regime] = (counts.byRegime[obj.regime] || 0) + 1;
    counts.byStatus[obj.status] = (counts.byStatus[obj.status] || 0) + 1;
    counts.byCountry[obj.country] = (counts.byCountry[obj.country] || 0) + 1;
  }
  return counts;
}

export function stateDistanceKm(left, right) {
  return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z);
}

export function vectorMagnitude(vector) {
  return Math.hypot(vector.x, vector.y, vector.z);
}

const EQUATORIAL_SIN_I_TOL = 1e-10;
const CIRCULAR_ECC_TOL = 1e-10;

function wrapTwoPi(angle) {
  const wrapped = angle % TWO_PI;
  return wrapped < 0 ? wrapped + TWO_PI : wrapped;
}

export function stateToElements(state) {
  const r = state.position;
  const v = state.velocity;
  const radius = vectorMagnitude(r);
  const speedSquared = v.x * v.x + v.y * v.y + v.z * v.z;
  const h = {
    x: r.y * v.z - r.z * v.y,
    y: r.z * v.x - r.x * v.z,
    z: r.x * v.y - r.y * v.x
  };
  const hMagnitude = vectorMagnitude(h);
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(hMagnitude) || hMagnitude <= 0) {
    return { a: NaN, e: NaN, i: NaN, raan: NaN, argp: NaN, meanAnomaly: NaN };
  }
  const node = { x: -h.y, y: h.x, z: 0 };
  const nodeMagnitude = Math.hypot(node.x, node.y);
  const sinI = nodeMagnitude / hMagnitude;
  const eccentricityVector = {
    x: (v.y * h.z - v.z * h.y) / EARTH_MU_KM3_S2 - r.x / radius,
    y: (v.z * h.x - v.x * h.z) / EARTH_MU_KM3_S2 - r.y / radius,
    z: (v.x * h.y - v.y * h.x) / EARTH_MU_KM3_S2 - r.z / radius
  };
  const eccentricity = vectorMagnitude(eccentricityVector);
  const specificEnergy = speedSquared / 2 - EARTH_MU_KM3_S2 / radius;
  const a = Math.abs(specificEnergy) > 1e-15 ? -EARTH_MU_KM3_S2 / (2 * specificEnergy) : Infinity;

  // Use atan2(|n|, h_z) to preserve precision near i = 0 and i = pi
  const i = Math.atan2(nodeMagnitude, h.z);
  const isEquatorial = sinI <= EQUATORIAL_SIN_I_TOL;
  const isCircular = eccentricity <= CIRCULAR_ECC_TOL;
  const isRetrogradeEquatorial = isEquatorial && h.z < 0;

  let raan = 0;
  let argp = 0;
  let trueAnomaly = 0;

  if (!isEquatorial) {
    raan = wrapTwoPi(Math.atan2(node.y, node.x));
    const nHat = { x: node.x / nodeMagnitude, y: node.y / nodeMagnitude, z: 0 };
    // pHat = (h x nHat) / |h|: unit vector in the orbital plane 90 deg ahead of ascending node
    const pHat = {
      x: (h.y * nHat.z - h.z * nHat.y) / hMagnitude,
      y: (h.z * nHat.x - h.x * nHat.z) / hMagnitude,
      z: (h.x * nHat.y - h.y * nHat.x) / hMagnitude
    };
    if (!isCircular) {
      const eDotN = eccentricityVector.x * nHat.x + eccentricityVector.y * nHat.y + eccentricityVector.z * nHat.z;
      const eDotP = eccentricityVector.x * pHat.x + eccentricityVector.y * pHat.y + eccentricityVector.z * pHat.z;
      argp = wrapTwoPi(Math.atan2(eDotP, eDotN));
      const eHat = {
        x: eccentricityVector.x / eccentricity,
        y: eccentricityVector.y / eccentricity,
        z: eccentricityVector.z / eccentricity
      };
      const qHat = {
        x: (h.y * eHat.z - h.z * eHat.y) / hMagnitude,
        y: (h.z * eHat.x - h.x * eHat.z) / hMagnitude,
        z: (h.x * eHat.y - h.y * eHat.x) / hMagnitude
      };
      const rDotE = r.x * eHat.x + r.y * eHat.y + r.z * eHat.z;
      const rDotQ = r.x * qHat.x + r.y * qHat.y + r.z * qHat.z;
      trueAnomaly = wrapTwoPi(Math.atan2(rDotQ, rDotE));
    } else {
      // Circular inclined: set argp = 0 and measure argument of latitude from ascending node
      argp = 0;
      const rDotN = r.x * nHat.x + r.y * nHat.y + r.z * nHat.z;
      const rDotP = r.x * pHat.x + r.y * pHat.y + r.z * pHat.z;
      trueAnomaly = wrapTwoPi(Math.atan2(rDotP, rDotN));
    }
  } else {
    // Equatorial (prograde i ≈ 0 or retrograde i ≈ pi): set raan = 0 so the undefined node
    // collapses into longitude of periapsis (eccentric) or true longitude (circular).
    // Note: in the Rz(0)Rx(i)Rz(w) perifocal->ECI transform, cos(pi) = -1 flips the y-axis sign.
    raan = 0;
    const ySign = isRetrogradeEquatorial ? -1 : 1;
    if (!isCircular) {
      argp = wrapTwoPi(Math.atan2(ySign * eccentricityVector.y, eccentricityVector.x));
      const eHat = {
        x: eccentricityVector.x / eccentricity,
        y: eccentricityVector.y / eccentricity,
        z: eccentricityVector.z / eccentricity
      };
      const qHat = {
        x: (h.y * eHat.z - h.z * eHat.y) / hMagnitude,
        y: (h.z * eHat.x - h.x * eHat.z) / hMagnitude,
        z: (h.x * eHat.y - h.y * eHat.x) / hMagnitude
      };
      const rDotE = r.x * eHat.x + r.y * eHat.y + r.z * eHat.z;
      const rDotQ = r.x * qHat.x + r.y * qHat.y + r.z * qHat.z;
      trueAnomaly = wrapTwoPi(Math.atan2(rDotQ, rDotE));
    } else {
      argp = 0;
      trueAnomaly = wrapTwoPi(Math.atan2(ySign * r.y, r.x));
    }
  }

  const eccentricAnomaly = 2 * Math.atan2(
    Math.sqrt(Math.max(0, 1 - eccentricity)) * Math.sin(trueAnomaly / 2),
    Math.sqrt(1 + eccentricity) * Math.cos(trueAnomaly / 2)
  );
  const meanAnomaly = wrapTwoPi(eccentricAnomaly - eccentricity * Math.sin(eccentricAnomaly));
  return { a, e: eccentricity, i, raan, argp, meanAnomaly };
}

/**
 * Apply an impulsive delta-v maneuver in the local RSW/RTN frame.
 * R = radial outward, W = orbit normal (r x v), S = along-track in-plane (W x R).
 */
export function applyDeltaV(elements, deltaVMps, direction = 'prograde', epoch = new Date()) {
  const baseState = propagateKepler(elements, epoch, epoch);
  if (!baseState) throw new Error('Invalid baseline orbital elements for maneuver.');
  const r = baseState.position;
  const v = baseState.velocity;
  const rMag = vectorMagnitude(r);
  const vMag = vectorMagnitude(v);
  if (rMag <= 0 || vMag <= 0) throw new Error('Degenerate state vector for maneuver.');

  // RSW unit basis
  const R = { x: r.x / rMag, y: r.y / rMag, z: r.z / rMag };
  const hx = r.y * v.z - r.z * v.y;
  const hy = r.z * v.x - r.x * v.z;
  const hz = r.x * v.y - r.y * v.x;
  const hMag = Math.hypot(hx, hy, hz) || 1;
  const W = { x: hx / hMag, y: hy / hMag, z: hz / hMag };
  const S = {
    x: W.y * R.z - W.z * R.y,
    y: W.z * R.x - W.x * R.z,
    z: W.x * R.y - W.y * R.x
  };
  const Vhat = { x: v.x / vMag, y: v.y / vMag, z: v.z / vMag };

  const dvKmS = Number(deltaVMps) / 1000;
  let unit = Vhat;
  switch (direction) {
    case 'prograde': unit = Vhat; break;
    case 'retrograde': unit = { x: -Vhat.x, y: -Vhat.y, z: -Vhat.z }; break;
    case 'normal': unit = W; break;
    case 'antinormal': unit = { x: -W.x, y: -W.y, z: -W.z }; break;
    case 'radial-out': unit = R; break;
    case 'radial-in': unit = { x: -R.x, y: -R.y, z: -R.z }; break;
    case 'along-track': unit = S; break;
    default: unit = Vhat;
  }

  const newVelocity = {
    x: v.x + unit.x * dvKmS,
    y: v.y + unit.y * dvKmS,
    z: v.z + unit.z * dvKmS
  };
  const newState = { position: r, velocity: newVelocity };
  const newElements = stateToElements(newState);
  return {
    baseState,
    newState,
    newElements,
    deltaVAppliedMps: Math.abs(Number(deltaVMps)),
    direction,
    hyperbolic: !Number.isFinite(newElements.a) || newElements.a <= 0 || newElements.e >= 1
  };
}

function estimateMinPeriodSeconds(objectA, objectB) {
  const periodOf = (obj) => {
    const n = obj?.meanElements?.meanMotionRevPerDay;
    if (Number.isFinite(n) && n > 0) return DAY_SECONDS / n;
    const a = obj?.elements?.a || obj?.meanElements?.semiMajorAxisKm;
    if (Number.isFinite(a) && a > EARTH_RADIUS_KM) return orbitalPeriodSeconds(a);
    return 5400; // default LEO ~90 min
  };
  return Math.max(4800, Math.min(periodOf(objectA), periodOf(objectB)));
}

export function closestApproach(objectA, objectB, start, durationSeconds, samples = null) {
  const startDate = start instanceof Date && Number.isFinite(start.getTime()) ? start : new Date();
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('Screening duration must be a positive number of seconds.');
  }

  // Adaptive sampling: target <= 1/120th of the faster orbital period, bounded for responsiveness
  const minPeriodSec = estimateMinPeriodSeconds(objectA, objectB);
  const targetStepSec = Math.max(10, Math.min(45, minPeriodSec / 160));
  const adaptiveCount = Math.ceil(duration / targetStepSec);
  const maxSamples = 1200;
  const sampleCount = samples !== null && Number.isFinite(Number(samples))
    ? Math.max(24, Math.min(maxSamples, Math.floor(Number(samples))))
    : Math.max(120, Math.min(maxSamples, adaptiveCount));
  const sampleSeconds = duration / sampleCount;

  const series = [];
  let propagationFailures = 0;

  for (let index = 0; index <= sampleCount; index += 1) {
    const offsetSeconds = index * sampleSeconds;
    const date = new Date(startDate.getTime() + offsetSeconds * 1000);
    const stateA = propagateObject(objectA, date);
    const stateB = propagateObject(objectB, date);
    if (!stateA || !stateB) {
      propagationFailures += 1;
      continue;
    }
    const separationKm = stateDistanceKm(stateA.position, stateB.position);
    const relativeVelocityKmS = vectorMagnitude({
      x: stateA.velocity.x - stateB.velocity.x,
      y: stateA.velocity.y - stateB.velocity.y,
      z: stateA.velocity.z - stateB.velocity.z
    });
    series.push({ date, offsetSeconds, separationKm, relativeVelocityKmS, stateA, stateB });
  }
  if (!series.length) {
    throw new Error('SGP4 could not propagate both objects across the requested interval.');
  }

  // Identify ALL local minima across the adaptive grid (not just the single lowest coarse point)
  const candidateIndices = [];
  for (let i = 0; i < series.length; i += 1) {
    const prev = i > 0 ? series[i - 1].separationKm : Infinity;
    const curr = series[i].separationKm;
    const next = i < series.length - 1 ? series[i + 1].separationKm : Infinity;
    if (curr <= prev && curr <= next) candidateIndices.push(i);
  }
  if (!candidateIndices.length) candidateIndices.push(0);

  const goldenRatio = (Math.sqrt(5) - 1) / 2;
  const separationAt = (seconds) => {
    const date = new Date(startDate.getTime() + seconds * 1000);
    const a = propagateObject(objectA, date);
    const b = propagateObject(objectB, date);
    return a && b ? stateDistanceKm(a.position, b.position) : Infinity;
  };

  let best = { ...series[candidateIndices[0]] };
  const refinedCandidates = [];

  // Refine up to 16 sharpest candidate valleys with golden-section search
  const orderedCandidates = candidateIndices
    .sort((a, b) => series[a].separationKm - series[b].separationKm)
    .slice(0, 16);

  for (const idx of orderedCandidates) {
    let left = idx > 0 ? series[idx - 1].offsetSeconds : series[idx].offsetSeconds;
    let right = idx < series.length - 1 ? series[idx + 1].offsetSeconds : series[idx].offsetSeconds;
    let candOffset = series[idx].offsetSeconds;
    if (right > left) {
      let x1 = right - goldenRatio * (right - left);
      let x2 = left + goldenRatio * (right - left);
      let f1 = separationAt(x1);
      let f2 = separationAt(x2);
      for (let iteration = 0; iteration < 32; iteration += 1) {
        if (f1 < f2) {
          right = x2;
          x2 = x1;
          f2 = f1;
          x1 = right - goldenRatio * (right - left);
          f1 = separationAt(x1);
        } else {
          left = x1;
          x1 = x2;
          f1 = f2;
          x2 = left + goldenRatio * (right - left);
          f2 = separationAt(x2);
        }
      }
      candOffset = (left + right) / 2;
    }
    const date = new Date(startDate.getTime() + candOffset * 1000);
    const stateA = propagateObject(objectA, date);
    const stateB = propagateObject(objectB, date);
    if (!stateA || !stateB) continue;
    const candidate = {
      date,
      offsetSeconds: candOffset,
      separationKm: stateDistanceKm(stateA.position, stateB.position),
      relativeVelocityKmS: vectorMagnitude({
        x: stateA.velocity.x - stateB.velocity.x,
        y: stateA.velocity.y - stateB.velocity.y,
        z: stateA.velocity.z - stateB.velocity.z
      }),
      stateA,
      stateB
    };
    refinedCandidates.push(candidate);
    if (candidate.separationKm < best.separationKm) {
      best = candidate;
    }
  }

  return {
    series,
    closest: best,
    searchMeta: {
      durationSeconds: duration,
      sampleCount,
      searchResolutionSeconds: sampleSeconds,
      candidatesFound: candidateIndices.length,
      candidatesRefined: refinedCandidates.length,
      propagationFailures,
      minPeriodSeconds: minPeriodSec,
      model: objectA.kind === 'kepler' || objectB.kind === 'kepler'
        ? 'Mixed / Two-Body Keplerian (Synthetic)'
        : 'SGP4/SDP4 General-Perturbation Geometric Screening (no covariance)'
    }
  };
}

export function formatKm(value) {
  return Number.isFinite(value) ? `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} km` : '—';
}

export function formatKmS(value) {
  return Number.isFinite(value) ? `${value.toFixed(3)} km/s` : '—';
}

export function formatEci(state) {
  if (!state) return '—';
  return `${state.x.toFixed(1)}, ${state.y.toFixed(1)}, ${state.z.toFixed(1)} km`;
}

export function formatCatalogTimestamp(value) {
  if (!value) return 'Unknown timestamp';
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Unknown timestamp';
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
