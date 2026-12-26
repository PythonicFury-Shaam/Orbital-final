const EARTH_RADIUS_KM = 6378.137;
const EARTH_MU_KM3_S2 = 398600.4418;
const TWO_PI = Math.PI * 2;
const DAY_SECONDS = 86400;

function parseTleEpochIso(tle1) {
  if (typeof tle1 !== 'string' || tle1.length < 32) return null;
  const yearField = Number(tle1.slice(18, 20));
  const dayOfYear = Number(tle1.slice(20, 32));
  if (!Number.isInteger(yearField) || !Number.isFinite(dayOfYear) || dayOfYear < 1 || dayOfYear >= 367) return null;
  const year = yearField >= 57 ? 1900 + yearField : 2000 + yearField;
  const ms = Date.UTC(year, 0, 1) + (dayOfYear - 1) * DAY_SECONDS * 1000;
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? d : null;
}

function parseStrictNumber(value) {
  if (value === null || value === undefined) return NaN;
  if (typeof value === 'string' && value.trim() === '') return NaN;
  const num = Number(value);
  return Number.isFinite(num) ? num : NaN;
}

function validateOrbitalElements(raw) {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, reasonCode: 'malformed-elements', reason: 'Missing or malformed orbital elements' };
  }
  const incDeg = parseStrictNumber(raw.incDeg);
  const raanDeg = parseStrictNumber(raw.raanDeg);
  const ecc = parseStrictNumber(raw.ecc);
  const argpDeg = parseStrictNumber(raw.argpDeg);
  const meanAnomalyDeg = parseStrictNumber(raw.meanAnomalyDeg);
  const meanMotionRevDay = parseStrictNumber(raw.meanMotionRevDay);

  if (!Number.isFinite(incDeg) || incDeg < 0 || incDeg > 180) {
    return { valid: false, reasonCode: 'invalid-inclination', reason: `Invalid or non-finite inclination (${raw.incDeg})` };
  }
  if (![raanDeg, argpDeg, meanAnomalyDeg].every(Number.isFinite)) {
    return { valid: false, reasonCode: 'non-finite-angle', reason: 'Non-finite angular element (RAAN, arg. of perigee, or mean anomaly)' };
  }
  if (!Number.isFinite(ecc) || ecc < 0 || ecc >= 1) {
    return { valid: false, reasonCode: 'invalid-eccentricity', reason: `Invalid or non-finite eccentricity (${raw.ecc})` };
  }
  if (!Number.isFinite(meanMotionRevDay) || meanMotionRevDay <= 0) {
    return { valid: false, reasonCode: 'invalid-mean-motion', reason: `Invalid or non-finite mean motion (${raw.meanMotionRevDay})` };
  }

  const nRadSec = (meanMotionRevDay * TWO_PI) / DAY_SECONDS;
  const semiMajorAxisKm = Math.cbrt(EARTH_MU_KM3_S2 / (nRadSec * nRadSec));
  if (!Number.isFinite(semiMajorAxisKm) || semiMajorAxisKm <= EARTH_RADIUS_KM) {
    return { valid: false, reasonCode: 'invalid-semi-major-axis', reason: `Invalid or non-finite semi-major axis (${Number.isFinite(semiMajorAxisKm) ? semiMajorAxisKm.toFixed(1) : semiMajorAxisKm} km)` };
  }

  const perigeeAltKm = semiMajorAxisKm * (1 - ecc) - EARTH_RADIUS_KM;
  const apogeeAltKm = semiMajorAxisKm * (1 + ecc) - EARTH_RADIUS_KM;
  const meanAltKm = semiMajorAxisKm - EARTH_RADIUS_KM;
  if (![perigeeAltKm, apogeeAltKm, meanAltKm].every(Number.isFinite)) {
    return { valid: false, reasonCode: 'non-finite-derived', reason: 'Derived orbital altitudes are non-finite' };
  }
  if (perigeeAltKm <= 0) {
    return { valid: false, reasonCode: 'earth-intersecting-perigee', reason: `Earth-intersecting perigee (${perigeeAltKm.toFixed(1)} km)` };
  }

  return {
    valid: true,
    elements: {
      incDeg,
      raanDeg,
      ecc,
      argpDeg,
      meanAnomalyDeg,
      meanMotionRevDay,
      semiMajorAxisKm,
      perigeeAltKm,
      apogeeAltKm,
      meanAltKm
    }
  };
}

function parseTleMeanElementsDetailed(tle2) {
  if (typeof tle2 !== 'string' || tle2.length < 63) {
    return { valid: false, reasonCode: 'malformed-tle', reason: 'TLE line 2 missing or shorter than 63 characters' };
  }
  const incDeg = parseStrictNumber(tle2.slice(8, 16));
  const raanDeg = parseStrictNumber(tle2.slice(17, 25));
  const eccStr = tle2.slice(26, 33).trim();
  const ecc = /^\d+$/.test(eccStr) ? Number(`0.${eccStr}`) : NaN;
  const argpDeg = parseStrictNumber(tle2.slice(34, 42));
  const meanAnomalyDeg = parseStrictNumber(tle2.slice(43, 51));
  const meanMotionRevDay = parseStrictNumber(tle2.slice(52, 63));
  return validateOrbitalElements({
    incDeg,
    raanDeg,
    ecc,
    argpDeg,
    meanAnomalyDeg,
    meanMotionRevDay
  });
}

function parseTleMeanElements(tle2) {
  const result = parseTleMeanElementsDetailed(tle2);
  return result.valid ? result.elements : null;
}

function normalizeCountry(raw) {
  if (!raw || typeof raw !== 'string') return 'UNKNOWN';
  const code = raw.trim().toUpperCase();
  if (!code || code === 'TBD' || code === 'UNK') return 'UNKNOWN';
  if (code === 'PRC' || code === 'CHN') return 'CN';
  if (code === 'CIS' || code === 'SU' || code === 'USSR') return 'RU/SU';
  if (code === 'RUS') return 'RU';
  if (code === 'USA') return 'US';
  if (code === 'GBR') return 'UK';
  if (code === 'FRA') return 'F';
  if (code === 'JPN') return 'J';
  if (code === 'DEU' || code === 'GER') return 'D';
  if (code === 'IND') return 'IN';
  if (code === 'CAN') return 'CA';
  return code;
}

function classifyObjectType(rawType, name, source) {
  // 1) Explicit numeric provider codes (KeepTrack / Space-Track)
  if (rawType === 1) return 'PAYLOAD';
  if (rawType === 2) return 'ROCKET BODY';
  if (rawType === 3) return 'DEBRIS';

  // 2) Explicit provider metadata — do NOT override or guess from name when metadata is provided
  if (rawType !== undefined && rawType !== null) {
    const token = String(rawType).trim().toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    if (token !== '') {
      if (token === '1' || token === 'PAYLOAD' || token === 'PAY' || token === 'PL' || token === 'SATELLITE' || token === 'SAT') {
        return 'PAYLOAD';
      }
      if (token === '2' || token === 'ROCKET BODY' || token === 'ROCKET' || token === 'R/B' || token === 'RB' || token === 'UPPER STAGE' || token === 'STAGE') {
        return 'ROCKET BODY';
      }
      if (token === '3' || token === 'DEBRIS' || token === 'DEB' || token === 'SPACE DEBRIS' || token === 'FRAGMENT') {
        return 'DEBRIS';
      }
      if (token === 'UNCLASSIFIED' || token === 'ANALYST' || token === 'UNC') {
        return 'UNCLASSIFIED';
      }
      if (token === 'UNKNOWN' || token === 'UNK' || token === 'TBA' || token === 'TBD' || token === 'OTHER' || token === 'N/A' || token === 'NONE') {
        return 'UNKNOWN';
      }
      return 'UNKNOWN';
    }
  }

  // 3) No explicit provider metadata — infer conservatively from name / source
  const upper = String(name || '').toUpperCase();
  if (/\bR\/B\b|\bROCKET BODY\b|\bSTAGE\b|\bCENTAUR\b|\bBREEZE\b|\bFRIZ\b|\bFREGAT\b/.test(upper)) {
    return 'ROCKET BODY';
  }
  if (/\bDEB\b|\bDEBRIS\b|\bFRAGMENT\b/.test(upper)) {
    return 'DEBRIS';
  }
  if (String(source || '').toLowerCase() === 'vimpel') {
    return 'UNCLASSIFIED';
  }
  return 'UNKNOWN';
}

function classifyStatus(rawStatus, objectType) {
  const code = String(rawStatus || '').trim().toUpperCase();
  if (code === '+') return 'Operational';
  if (code === '-') return 'Defunct';
  if (code === 'P') return 'Partially Operational';
  if (code === 'B') return 'Backup / Standby';
  if (code === 'S') return 'Spare';
  if (code === 'X') return 'Extended Mission';
  return 'Unknown';
}

function classifyConstellation(name, altName, objectType) {
  const objectTypeUpper = String(objectType || '').trim().toUpperCase();
  // Debris and rocket bodies are fragments/hardware, not spacecraft belonging to
  // a constellation. They keep their altName/deployment association but must not
  // be counted in constellation navigation groups (e.g. FALCON 9 DEB with
  // altName "Starlink deployment rail" is DEBRIS, not a Starlink satellite).
  if (objectTypeUpper === 'DEBRIS' || objectTypeUpper === 'ROCKET BODY') return 'Other';
  const text = `${name || ''} ${altName || ''}`.toUpperCase();
  if (/\bSTARLINK\b/.test(text)) return 'Starlink';
  if (/\bONEWEB\b/.test(text)) return 'OneWeb';
  if (/\bGPS\b|\bNAVSTAR\b/.test(text)) return 'GPS';
  if (/\bGALILEO\b|\bGSAT0\d{3}\b/.test(text)) return 'Galileo';
  if (/\bGLONASS\b|\bURAGAN\b/.test(text)) return 'GLONASS';
  if (/\bBEIDOU\b|\bCOMPASS\b/.test(text)) return 'BeiDou';
  if (/\bIRIDIUM\b/.test(text)) return 'Iridium';
  const nameTrim = String(name || '').trim();
  const altTrim = String(altName || '').trim();
  const nonStationTokenRe = /\b(?:DEB|DEBRIS|R\/B|ROCKET BODY|FRAG|ADAPTER|SHROUD|TOOLBAG|COVER|PANEL|UME)\b/i;
  const exactStationRe = /^(?:INTERNATIONAL\s+SPACE\s+STATION(?:\s*\(ISS\))?|ISS(?:\s*\((?:ZARYA|NAUKA|PIRS|POISK|RASSVET)\))?|ZARYA|TIANGONG(?:[- ]?\d+)?|TIANHE|WENTIAN|MENGTIAN|CSS\s*\((?:TIANHE|WENTIAN|MENGTIAN)\))$/i;
  if (!nonStationTokenRe.test(nameTrim) && (exactStationRe.test(nameTrim) || (altTrim && !nonStationTokenRe.test(altTrim) && exactStationRe.test(altTrim)))) {
    return 'Space Stations';
  }
  if (/\bKUIPER\b/.test(text)) return 'Kuiper';
  if (/\bGLOBALSTAR\b/.test(text)) return 'Globalstar';
  if (/\bSPIRE\b|\bLEMUR\b/.test(text)) return 'Spire / Lemur';
  if (/\bFLOCK\b|\bPLANET\b|\bDOVE\b/.test(text)) return 'Planet / Flock';
  return 'Other';
}

function classifyCategory(objectType, status, constellation, purpose, name) {
  if (objectType === 'ROCKET BODY') return 'Rocket Body';
  if (objectType === 'DEBRIS') return 'Debris';
  if (objectType === 'UNCLASSIFIED') return 'Unclassified';
  if (objectType === 'PAYLOAD' && status === 'Defunct') return 'Defunct Satellite';
  if (constellation === 'Space Stations') return 'Space Station';

  const p = String(purpose || '').toLowerCase();
  const n = String(name || '').toUpperCase();

  if (p.includes('meteorol') || p.includes('weather') || /\bNOAA\b|\bGOES\b|\bMETEOSAT\b|\bMETOP\b|\bHIMAWARI\b|\bFENGYUN\b|\bDMSP\b/.test(n)) {
    return 'Weather';
  }
  if (['GPS', 'Galileo', 'GLONASS', 'BeiDou'].includes(constellation) || p.includes('navigation') || p.includes('positioning') || p.includes('gnss')) {
    return 'Navigation';
  }
  if (['Starlink', 'OneWeb', 'Iridium', 'Kuiper', 'Globalstar'].includes(constellation) || p.includes('communicat') || p.includes('broadcast') || p.includes('m2m') || p.includes('iot')) {
    return 'Communications';
  }
  if (p.includes('earth obs') || p.includes('science') || p.includes('geodesy') || p.includes('research') || p.includes('astronomy') || p.includes('imaging') || ['Spire / Lemur', 'Planet / Flock'].includes(constellation)) {
    return 'Science / Earth Obs';
  }
  if (p.includes('technology') || p.includes('early warning') || p.includes('sigint') || p.includes('military') || p.includes('recon') || p.includes('surveillance')) {
    return 'Technology / Defense';
  }
  if (objectType === 'PAYLOAD') {
    return ['Operational', 'Partially Operational', 'Extended Mission'].includes(status)
      ? 'Active / Other Payload'
      : 'Other Payload';
  }
  return 'Unclassified';
}

function classifyRegimeDetail(elements) {
  if (!elements) {
    return {
      regime: 'UNKNOWN',
      label: 'Unknown regime',
      isGeostationaryLike: false,
      basis: 'Missing orbital elements'
    };
  }
  const { meanMotionRevDay, ecc, meanAltKm, perigeeAltKm, apogeeAltKm, incDeg } = elements;
  if (ecc >= 0.25) {
    return {
      regime: 'HEO',
      label: 'Highly elliptical orbit (HEO, e ≥ 0.25)',
      isGeostationaryLike: false,
      basis: 'Eccentricity threshold (e ≥ 0.25)'
    };
  }
  if (meanMotionRevDay >= 0.90 && meanMotionRevDay <= 1.12 && ecc < 0.25) {
    const hasInc = Number.isFinite(incDeg);
    const isGeoStationaryLike =
      hasInc &&
      incDeg <= 1.0 &&
      ecc <= 0.01 &&
      meanMotionRevDay >= 0.99 &&
      meanMotionRevDay <= 1.01;
    return {
      regime: 'GEO',
      label: isGeoStationaryLike
        ? 'Geostationary-like (low-i, near-circular, ~1 rev/day)'
        : 'Geosynchronous band (broad mean-motion; not necessarily geostationary)',
      isGeostationaryLike: isGeoStationaryLike,
      basis: hasInc
        ? 'Mean motion (0.90–1.12 rev/day), eccentricity (<0.25), and inclination'
        : 'Broad mean motion band (0.90–1.12 rev/day) and eccentricity (<0.25); inclination unavailable'
    };
  }
  if (meanAltKm < 2000 || (perigeeAltKm < 2000 && apogeeAltKm < 2400)) {
    return {
      regime: 'LEO',
      label: 'LEO (semi-major-axis-derived altitude < 2,000 km)',
      isGeostationaryLike: false,
      basis: 'Semi-major-axis-derived altitude (a − R_Earth) and apsides'
    };
  }
  if (meanAltKm >= 2000 && meanAltKm < 34000) {
    return {
      regime: 'MEO',
      label: 'MEO (semi-major-axis-derived altitude 2,000–34,000 km)',
      isGeostationaryLike: false,
      basis: 'Semi-major-axis-derived altitude (a − R_Earth)'
    };
  }
  return {
    regime: 'OTHER',
    label: 'Other / super-geosynchronous orbit',
    isGeostationaryLike: false,
    basis: 'Outside standard LEO/MEO/GSO/HEO heuristics'
  };
}

function classifyRegime(elements) {
  return classifyRegimeDetail(elements).regime;
}

function computeMedian(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const valid = [];
  for (const v of values) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    const n = typeof v === 'number' ? v : Number(v);
    if (Number.isFinite(n)) valid.push(n);
  }
  if (valid.length === 0) return null;
  valid.sort((a, b) => a - b);
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return valid[mid];
  return (valid[mid - 1] + valid[mid]) / 2;
}

function buildHistogram(values, bins, { includeOverflow = true, unit = '' } = {}) {
  const counts = new Array(bins.length).fill(0);
  let underflow = 0;
  let overflow = 0;
  const firstMin = bins.length ? bins[0][0] : -Infinity;
  const lastMax = bins.length ? bins[bins.length - 1][1] : Infinity;

  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < firstMin) {
      underflow += 1;
      continue;
    }
    if (v > lastMax) {
      overflow += 1;
      continue;
    }
    for (let i = 0; i < bins.length; i += 1) {
      const [min, max] = bins[i];
      if (v >= min && (i === bins.length - 1 ? v <= max : v < max)) {
        counts[i] += 1;
        break;
      }
    }
  }

  const result = bins.map(([min, max, label], i) => ({ min, max, label, count: counts[i] }));
  if (includeOverflow && underflow > 0) {
    result.unshift({ min: -Infinity, max: firstMin, label: `<${firstMin}${unit} (out of range)`, count: underflow, isOverflow: true });
  }
  if (includeOverflow && overflow > 0) {
    result.push({ min: lastMax, max: Infinity, label: `>${lastMax}${unit} (out of range)`, count: overflow, isOverflow: true });
  }
  return result;
}

function computeSummary(records, meta) {
  const objectTypes = {};
  const categories = {};
  const constellations = {};
  const regimes = {};
  const statuses = {};
  const countries = {};
  const debrisCountries = {};
  const sources = {};
  const altitudes = [];
  const inclinations = [];
  let staleCount = 0;
  let legacyCount = 0;
  let epochSum = 0;
  let epochCount = 0;
  const epochAgesHours = [];
  const nowMs = Date.now();
  const fourteenDaysMs = 14 * DAY_SECONDS * 1000;

  for (const rec of records) {
    objectTypes[rec.objectType] = (objectTypes[rec.objectType] || 0) + 1;
    categories[rec.category] = (categories[rec.category] || 0) + 1;
    constellations[rec.constellation] = (constellations[rec.constellation] || 0) + 1;
    regimes[rec.regime] = (regimes[rec.regime] || 0) + 1;
    statuses[rec.status] = (statuses[rec.status] || 0) + 1;
    countries[rec.country] = (countries[rec.country] || 0) + 1;
    sources[rec.source] = (sources[rec.source] || 0) + 1;
    if (rec.objectType === 'DEBRIS' || rec.objectType === 'ROCKET BODY') {
      debrisCountries[rec.country] = (debrisCountries[rec.country] || 0) + 1;
    }
    if (rec.elements) {
      altitudes.push(rec.elements.meanAltKm);
      inclinations.push(rec.elements.incDeg);
    }
    if (rec.epochMs) {
      const ageHours = (nowMs - rec.epochMs) / 3600000;
      if (nowMs - rec.epochMs > fourteenDaysMs) staleCount += 1;
      if (nowMs - rec.epochMs > 365 * DAY_SECONDS * 1000) legacyCount += 1;
      epochSum += ageHours;
      epochAgesHours.push(ageHours);
      epochCount += 1;
    }
  }
  const rawMedian = computeMedian(epochAgesHours);
  const medianTleAgeHours = rawMedian !== null ? Number(rawMedian.toFixed(1)) : null;

  let geostationaryLikeCount = 0;
  let broadGeosynchronousCount = 0;
  for (const rec of records) {
    if (rec.elements) {
      const detail = classifyRegimeDetail(rec.elements);
      if (detail.regime === 'GEO') {
        if (detail.isGeostationaryLike) geostationaryLikeCount += 1;
        else broadGeosynchronousCount += 1;
      }
    }
  }

  const sortCounts = (obj, limit = 15) => Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));

  const altitudeBins = buildHistogram(altitudes, [
    [0, 400, '0–400 km'],
    [400, 600, '400–600 km'],
    [600, 800, '600–800 km'],
    [800, 1000, '800–1k km'],
    [1000, 1500, '1k–1.5k km'],
    [1500, 2000, '1.5k–2k km'],
    [2000, 10000, '2k–10k km'],
    [10000, 25000, '10k–25k km'],
    [25000, 35000, '25k–35k km'],
    [35000, 37000, '35k–37k km (GSO band)'],
    [37000, 250000, '37k–250k km']
  ], { includeOverflow: true, unit: ' km' });

  const inclinationBins = buildHistogram(inclinations, [
    [0, 10, '0–10°'],
    [10, 30, '10–30°'],
    [30, 50, '30–50°'],
    [50, 60, '50–60°'],
    [60, 70, '60–70°'],
    [70, 85, '70–85°'],
    [85, 95, '85–95°'],
    [95, 102, '95–102° (retrograde)'],
    [102, 180, '102–180°']
  ], { includeOverflow: true, unit: '°' });

  const leoShells = buildHistogram(
    altitudes.filter((a) => a >= 200 && a <= 2000),
    [
      [200, 400, '200–400 km'],
      [400, 500, '400–500 km'],
      [500, 600, '500–600 km'],
      [600, 800, '600–800 km'],
      [800, 1000, '800–1000 km'],
      [1000, 1200, '1000–1200 km'],
      [1200, 1500, '1200–1500 km'],
      [1500, 2000, '1500–2000 km']
    ],
    { includeOverflow: true, unit: ' km' }
  );

  return {
    totalObjects: records.length,
    objectTypes,
    categories: sortCounts(categories, 20),
    constellations: sortCounts(constellations, 20),
    regimes,
    geosynchronousBreakdown: {
      geostationaryLike: geostationaryLikeCount,
      broadGeosynchronous: broadGeosynchronousCount,
      note: 'Broad GEO regime includes geosynchronous/inclined orbits (0.90–1.12 rev/day, e < 0.25); geostationary-like requires i ≤ 1.0°, e ≤ 0.01, and 0.99–1.01 rev/day.'
    },
    altitudeMetric: 'Semi-major-axis-derived altitude (a − R_Earth); not time-averaged physical altitude for eccentric orbits.',
    inclinationClassificationNote: 'Inclination bands (including 95–102° retrograde) do not establish sun-synchronous precession without nodal-rate and local-solar-time calculations.',
    statuses,
    countries: sortCounts(countries, 14),
    debrisCountries: sortCounts(debrisCountries, 10),
    sources,
    altitudeDistribution: altitudeBins,
    leoShellDistribution: leoShells,
    inclinationDistribution: inclinationBins,
    meanTleAgeHours: epochCount ? Number((epochSum / epochCount).toFixed(1)) : null,
    medianTleAgeHours,
    staleTleCount: staleCount,
    legacyTleCount: legacyCount,
    ...meta
  };
}

module.exports = {
  parseStrictNumber,
  validateOrbitalElements,
  parseTleEpochIso,
  parseTleMeanElements,
  parseTleMeanElementsDetailed,
  normalizeCountry,
  classifyObjectType,
  classifyStatus,
  classifyConstellation,
  classifyCategory,
  classifyRegime,
  classifyRegimeDetail,
  computeMedian,
  buildHistogram,
  computeSummary
};
