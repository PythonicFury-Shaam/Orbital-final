import * as satellite from 'satellite.js';

export const EARTH_RADIUS_KM = 6378.137;
export const EARTH_MU_KM3_S2 = 398600.4418;
export const DEG = Math.PI / 180;
const OMM_URL = '/api/omm';
const TLE_URL = '/api/tle';
const JULIAN_UNIX_EPOCH = 2440587.5;
const DAY_SECONDS = 86400;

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
  return 2 * Math.PI * Math.sqrt(semiMajorAxisKm ** 3 / EARTH_MU_KM3_S2);
}

function parseTleEpoch(line1) {
  const yearField = Number(line1.slice(18, 20));
  const dayOfYear = Number(line1.slice(20, 32));
  if (!Number.isInteger(yearField) || !Number.isFinite(dayOfYear) || dayOfYear < 1 || dayOfYear >= 367) return null;
  const year = yearField >= 57 ? 1900 + yearField : 2000 + yearField;
  return new Date(Date.UTC(year, 0, 1) + (dayOfYear - 1) * DAY_SECONDS * 1000);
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
      objects.push({
        id: line1.slice(2, 7).trim(),
        name,
        kind: 'sgp4',
        source: 'CelesTrak GP TLE fallback',
        objectType: 'Unknown object type',
        epoch: parseTleEpoch(line1),
        line1,
        line2,
        satrec,
        meanElements: {
          meanMotionRevPerDay: satrec.no * 1440 / (2 * Math.PI),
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
    const meanElements = {
      meanMotionRevPerDay: Number(record.MEAN_MOTION),
      eccentricity: Number(record.ECCENTRICITY),
      inclinationDeg: Number(record.INCLINATION),
      raanDeg: Number(record.RA_OF_ASC_NODE),
      argPericenterDeg: Number(record.ARG_OF_PERICENTER),
      meanAnomalyDeg: Number(record.MEAN_ANOMALY)
    };
    if (Object.values(meanElements).some((value) => !Number.isFinite(value))) return [];
    const satrec = satellite.json2satrec({ ...record, TIME_SYSTEM: 'UTC', EPOCH: epoch.toISOString() });
    if (!satrec || satrec.error !== 0) return [];
    return [{
      id,
      name: String(record.OBJECT_NAME ?? record.OBJECT_ID ?? 'Unnamed tracked object'),
      kind: 'sgp4',
      source: 'CelesTrak GP OMM JSON',
      objectType: String(record.OBJECT_TYPE ?? 'Tracked object'),
      epoch,
      satrec,
      meanElements
    }];
  });
}

export function makeDemoCatalog(epoch = new Date()) {
  const objects = [
    { id: 'DEMO-LEO-1', name: 'DEMO / LEO POLAR', a: EARTH_RADIUS_KM + 570, e: 0.008, i: 97.4, raan: 12, argp: 40, anomaly: 0 },
    { id: 'DEMO-LEO-2', name: 'DEMO / LEO MID-INCLINATION', a: EARTH_RADIUS_KM + 780, e: 0.015, i: 53.2, raan: 86, argp: 15, anomaly: 135 },
    { id: 'DEMO-MEO-1', name: 'DEMO / MEO', a: EARTH_RADIUS_KM + 20200, e: 0.04, i: 55, raan: 225, argp: 90, anomaly: 250 },
    { id: 'DEMO-HEO-1', name: 'DEMO / ELLIPTICAL', a: 26500, e: 0.35, i: 63.4, raan: 310, argp: 210, anomaly: 315 }
  ].map((item) => ({
    id: item.id,
    name: item.name,
    kind: 'kepler',
    source: 'DEMONSTRATION — SYNTHETIC TWO-BODY ORBIT',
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
  return { objects, source: 'demo', fetchedAt: null };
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
      source: 'live',
      format,
      fetchedAt,
      warning: warnings.filter(Boolean).join(' ')
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown feed error';
    return {
      ...makeDemoCatalog(),
      warning: `Live CelesTrak OMM and TLE data are unavailable (${message}). Showing synthetic demonstration orbits; these are not live satellite data.`
    };
  }
}

export function propagateKepler(elements, date, epoch = new Date()) {
  const a = Number(elements.a);
  const e = Number(elements.e);
  if (!Number.isFinite(a) || a <= EARTH_RADIUS_KM || !Number.isFinite(e) || e < 0 || e >= 1 ||
      a * (1 - e) <= EARTH_RADIUS_KM) return null;
  const meanMotion = Math.sqrt(EARTH_MU_KM3_S2 / (a * a * a));
  const elapsedSeconds = (date.getTime() - epoch.getTime()) / 1000;
  let meanAnomaly = ((Number(elements.meanAnomaly) || 0) + meanMotion * elapsedSeconds) % (2 * Math.PI);
  if (meanAnomaly < 0) meanAnomaly += 2 * Math.PI;

  let eccentricAnomaly = meanAnomaly;
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const correction = (eccentricAnomaly - e * Math.sin(eccentricAnomaly) - meanAnomaly) /
      (1 - e * Math.cos(eccentricAnomaly));
    eccentricAnomaly -= correction;
    if (Math.abs(correction) < 1e-12) break;
  }

  const denominator = 1 - e * Math.cos(eccentricAnomaly);
  const x = a * (Math.cos(eccentricAnomaly) - e);
  const y = a * Math.sqrt(1 - e * e) * Math.sin(eccentricAnomaly);
  const vx = -a * meanMotion * Math.sin(eccentricAnomaly) / denominator;
  const vy = a * meanMotion * Math.sqrt(1 - e * e) * Math.cos(eccentricAnomaly) / denominator;
  const cosO = Math.cos(elements.raan || 0);
  const sinO = Math.sin(elements.raan || 0);
  const cosI = Math.cos(elements.i || 0);
  const sinI = Math.sin(elements.i || 0);
  const cosW = Math.cos(elements.argp || 0);
  const sinW = Math.sin(elements.argp || 0);
  const transform = (px, py) => ({
    x: (cosO * cosW - sinO * sinW * cosI) * px + (-cosO * sinW - sinO * cosW * cosI) * py,
    y: (sinO * cosW + cosO * sinW * cosI) * px + (-sinO * sinW + cosO * cosW * cosI) * py,
    z: sinW * sinI * px + cosW * sinI * py
  });
  return { position: transform(x, y), velocity: transform(vx, vy) };
}

export function propagateObject(object, date) {
  if (object.kind === 'kepler') return propagateKepler(object.elements, date, object.epoch);
  const state = satellite.propagate(object.satrec, date);
  if (!state?.position || !state?.velocity) return null;
  return { position: state.position, velocity: state.velocity };
}

export function stateDistanceKm(left, right) {
  return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z);
}

export function vectorMagnitude(vector) {
  return Math.hypot(vector.x, vector.y, vector.z);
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
  const node = { x: -h.y, y: h.x, z: 0 };
  const nodeMagnitude = vectorMagnitude(node);
  const eccentricityVector = {
    x: (v.y * h.z - v.z * h.y) / EARTH_MU_KM3_S2 - r.x / radius,
    y: (v.z * h.x - v.x * h.z) / EARTH_MU_KM3_S2 - r.y / radius,
    z: (v.x * h.y - v.y * h.x) / EARTH_MU_KM3_S2 - r.z / radius
  };
  const eccentricity = vectorMagnitude(eccentricityVector);
  const specificEnergy = speedSquared / 2 - EARTH_MU_KM3_S2 / radius;
  const a = -EARTH_MU_KM3_S2 / (2 * specificEnergy);
  const i = Math.acos(Math.max(-1, Math.min(1, h.z / hMagnitude)));
  const raan = nodeMagnitude > 1e-10 ? Math.atan2(node.y, node.x) : 0;
  let argp = 0;
  if (eccentricity > 1e-10 && nodeMagnitude > 1e-10) {
    argp = Math.acos(Math.max(-1, Math.min(1,
      (node.x * eccentricityVector.x + node.y * eccentricityVector.y) / (nodeMagnitude * eccentricity))));
    if (eccentricityVector.z < 0) argp = 2 * Math.PI - argp;
  }
  let trueAnomaly;
  if (eccentricity > 1e-10) {
    trueAnomaly = Math.acos(Math.max(-1, Math.min(1,
      (eccentricityVector.x * r.x + eccentricityVector.y * r.y + eccentricityVector.z * r.z) /
      (eccentricity * radius))));
    if (r.x * v.x + r.y * v.y + r.z * v.z < 0) trueAnomaly = 2 * Math.PI - trueAnomaly;
  } else if (nodeMagnitude > 1e-10) {
    trueAnomaly = Math.acos(Math.max(-1, Math.min(1,
      (node.x * r.x + node.y * r.y) / (nodeMagnitude * radius))));
    if (r.z < 0) trueAnomaly = 2 * Math.PI - trueAnomaly;
  } else {
    trueAnomaly = Math.atan2(r.y, r.x);
    if (trueAnomaly < 0) trueAnomaly += 2 * Math.PI;
  }
  const eccentricAnomaly = 2 * Math.atan2(
    Math.sqrt(1 - eccentricity * eccentricity) * Math.sin(trueAnomaly / 2),
    Math.sqrt(1 + eccentricity) * Math.cos(trueAnomaly / 2)
  );
  const meanAnomaly = eccentricAnomaly - eccentricity * Math.sin(eccentricAnomaly);
  return { a, e: eccentricity, i, raan, argp, meanAnomaly };
}

export function closestApproach(objectA, objectB, start, durationSeconds, samples = 240) {
  const sampleCount = Math.max(2, Math.floor(samples));
  const sampleSeconds = durationSeconds / sampleCount;
  const series = [];
  let bestIndex = -1;

  for (let index = 0; index <= sampleCount; index += 1) {
    const offsetSeconds = index * sampleSeconds;
    const date = new Date(start.getTime() + offsetSeconds * 1000);
    const stateA = propagateObject(objectA, date);
    const stateB = propagateObject(objectB, date);
    if (!stateA || !stateB) continue;
    const separationKm = stateDistanceKm(stateA.position, stateB.position);
    const relativeVelocityKmS = vectorMagnitude({
      x: stateA.velocity.x - stateB.velocity.x,
      y: stateA.velocity.y - stateB.velocity.y,
      z: stateA.velocity.z - stateB.velocity.z
    });
    series.push({ date, offsetSeconds, separationKm, relativeVelocityKmS, stateA, stateB });
    if (bestIndex < 0 || separationKm < series[bestIndex].separationKm) bestIndex = series.length - 1;
  }
  if (bestIndex < 0) throw new Error('SGP4 could not propagate both objects across the requested interval.');

  const best = series[bestIndex];
  if (bestIndex > 0 && bestIndex < series.length - 1) {
    let left = series[bestIndex - 1].offsetSeconds;
    let right = series[bestIndex + 1].offsetSeconds;
    const ratio = (Math.sqrt(5) - 1) / 2;
    let x1 = right - ratio * (right - left);
    let x2 = left + ratio * (right - left);
    const separationAt = (seconds) => {
      const date = new Date(start.getTime() + seconds * 1000);
      const a = propagateObject(objectA, date);
      const b = propagateObject(objectB, date);
      return a && b ? stateDistanceKm(a.position, b.position) : Infinity;
    };
    for (let iteration = 0; iteration < 32; iteration += 1) {
      if (separationAt(x1) < separationAt(x2)) {
        right = x2;
        x2 = x1;
        x1 = right - ratio * (right - left);
      } else {
        left = x1;
        x1 = x2;
        x2 = left + ratio * (right - left);
      }
    }
    const offsetSeconds = (left + right) / 2;
    const date = new Date(start.getTime() + offsetSeconds * 1000);
    const stateA = propagateObject(objectA, date);
    const stateB = propagateObject(objectB, date);
    if (stateA && stateB) {
      best.date = date;
      best.offsetSeconds = offsetSeconds;
      best.separationKm = stateDistanceKm(stateA.position, stateB.position);
      best.relativeVelocityKmS = vectorMagnitude({
        x: stateA.velocity.x - stateB.velocity.x,
        y: stateA.velocity.y - stateB.velocity.y,
        z: stateA.velocity.z - stateB.velocity.z
      });
      best.stateA = stateA;
      best.stateB = stateB;
    }
  }

  return { series, closest: best };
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
