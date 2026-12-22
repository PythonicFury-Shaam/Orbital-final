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

function parseTleMeanElements(tle2) {
  if (typeof tle2 !== 'string' || tle2.length < 63) return null;
  const incDeg = Number(tle2.slice(8, 16));
  const raanDeg = Number(tle2.slice(17, 25));
  const eccStr = tle2.slice(26, 33).trim();
  const ecc = eccStr ? Number(`0.${eccStr}`) : NaN;
  const argpDeg = Number(tle2.slice(34, 42));
  const meanAnomalyDeg = Number(tle2.slice(43, 51));
  const meanMotionRevDay = Number(tle2.slice(52, 63));
  if (![incDeg, raanDeg, ecc, argpDeg, meanAnomalyDeg, meanMotionRevDay].every(Number.isFinite) || meanMotionRevDay <= 0) {
    return null;
  }
  const nRadSec = (meanMotionRevDay * TWO_PI) / DAY_SECONDS;
  const semiMajorAxisKm = Math.cbrt(EARTH_MU_KM3_S2 / (nRadSec * nRadSec));
  const perigeeAltKm = semiMajorAxisKm * (1 - ecc) - EARTH_RADIUS_KM;
  const apogeeAltKm = semiMajorAxisKm * (1 + ecc) - EARTH_RADIUS_KM;
  const meanAltKm = semiMajorAxisKm - EARTH_RADIUS_KM;
  return {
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
  };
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
  if (rawType === 1) return 'PAYLOAD';
  if (rawType === 2) return 'ROCKET BODY';
  if (rawType === 3) return 'DEBRIS';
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
  if (objectType === 'DEBRIS' || objectType === 'ROCKET BODY') return 'Inactive';
  return 'Unknown';
}

function classifyConstellation(name, altName) {
  const text = `${name || ''} ${altName || ''}`.toUpperCase();
  if (/\bSTARLINK\b/.test(text)) return 'Starlink';
  if (/\bONEWEB\b/.test(text)) return 'OneWeb';
  if (/\bGPS\b|\bNAVSTAR\b/.test(text)) return 'GPS';
  if (/\bGALILEO\b|\bGSAT0\d{3}\b/.test(text)) return 'Galileo';
  if (/\bGLONASS\b|\bURAGAN\b/.test(text)) return 'GLONASS';
  if (/\bBEIDOU\b|\bCOMPASS\b/.test(text)) return 'BeiDou';
  if (/\bIRIDIUM\b/.test(text)) return 'Iridium';
  if (/^ISS\b|\bZARYA\b|\bTIANGONG\b|\bTIANHE\b|\bMENGTIAN\b|\bWENTIAN\b/.test(text)) return 'Space Stations';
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
  if (objectType === 'PAYLOAD') return 'Active / Other Payload';
  return 'Unclassified';
}

function classifyRegime(elements) {
  if (!elements) return 'UNKNOWN';
  const { meanMotionRevDay, ecc, meanAltKm, perigeeAltKm, apogeeAltKm } = elements;
  if (ecc >= 0.25) return 'HEO';
  if (meanMotionRevDay >= 0.90 && meanMotionRevDay <= 1.12 && ecc < 0.25) return 'GEO';
  if (meanAltKm < 2000 || (perigeeAltKm < 2000 && apogeeAltKm < 2400)) return 'LEO';
  if (meanAltKm >= 2000 && meanAltKm < 34000) return 'MEO';
  return 'OTHER';
}

function buildHistogram(values, bins) {
  const counts = new Array(bins.length).fill(0);
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    for (let i = 0; i < bins.length; i += 1) {
      const [min, max] = bins[i];
      if (v >= min && (i === bins.length - 1 ? v <= max : v < max)) {
        counts[i] += 1;
        break;
      }
    }
  }
  return bins.map(([min, max, label], i) => ({ min, max, label, count: counts[i] }));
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
  epochAgesHours.sort((a, b) => a - b);
  const medianTleAgeHours = epochAgesHours.length
    ? Number(epochAgesHours[Math.floor(epochAgesHours.length / 2)].toFixed(1))
    : null;

  const sortCounts = (obj, limit = 15) => Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));

  const altitudeBins = buildHistogram(altitudes, [
    [0, 400, '0–400'],
    [400, 600, '400–600'],
    [600, 800, '600–800'],
    [800, 1000, '800–1k'],
    [1000, 1500, '1k–1.5k'],
    [1500, 2000, '1.5k–2k'],
    [2000, 10000, '2k–10k'],
    [10000, 25000, '10k–25k'],
    [25000, 35000, '25k–35k'],
    [35000, 37000, 'GEO'],
    [37000, 250000, '>37k']
  ]);

  const inclinationBins = buildHistogram(inclinations, [
    [0, 10, '0–10°'],
    [10, 30, '10–30°'],
    [30, 50, '30–50°'],
    [50, 60, '50–60°'],
    [60, 70, '60–70°'],
    [70, 85, '70–85°'],
    [85, 95, '85–95°'],
    [95, 102, 'SSO'],
    [102, 180, '>102°']
  ]);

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
    ]
  );

  return {
    totalObjects: records.length,
    objectTypes,
    categories: sortCounts(categories, 20),
    constellations: sortCounts(constellations, 20),
    regimes,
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
  parseTleEpochIso,
  parseTleMeanElements,
  normalizeCountry,
  classifyObjectType,
  classifyStatus,
  classifyConstellation,
  classifyCategory,
  classifyRegime,
  computeSummary
};
