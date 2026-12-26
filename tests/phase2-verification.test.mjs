import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { register, createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const classify = require('../server/classify.js');

const vendorSatUrl = pathToFileURL(
  path.resolve(process.cwd(), 'orbital-debris-site/assets/vendor/satellite.es.js')
).href;
const vendorThreeUrl = pathToFileURL(
  path.resolve(process.cwd(), 'orbital-debris-site/assets/vendor/three.module.js')
).href;

const hookSource = `
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === 'satellite.js') {
      return { url: ${JSON.stringify(vendorSatUrl)}, shortCircuit: true };
    }
    if (specifier === 'three') {
      return { url: ${JSON.stringify(vendorThreeUrl)}, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
`;
register(`data:text/javascript;base64,${Buffer.from(hookSource).toString('base64')}`);

const core = await import(
  pathToFileURL(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/orbital-core.js')).href
);
const models = await import(
  pathToFileURL(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/spacecraft-models.js')).href
);

function makeOmm({ id, name, objectType = 'PAYLOAD', inc = 51.64, ecc = 0.0005, n = 15.49 }) {
  return {
    OBJECT_NAME: name,
    OBJECT_ID: `2020-001A`,
    EPOCH: '2026-12-24T00:00:00Z',
    MEAN_MOTION: n,
    ECCENTRICITY: ecc,
    INCLINATION: inc,
    RA_OF_ASC_NODE: 120.0,
    ARG_OF_PERICENTER: 45.0,
    MEAN_ANOMALY: 10.0,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: 'U',
    NORAD_CAT_ID: Number(id),
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 100,
    BSTAR: 0.0001,
    MEAN_MOTION_DOT: 0.00001,
    MEAN_MOTION_DDOT: 0,
    OBJECT_TYPE: objectType,
    COUNTRY_CODE: 'JPN',
    TIME_SYSTEM: 'UTC'
  };
}

function solveKeplerIndependentBisection(M, e) {
  const Mn = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let lo = 0;
  let hi = 2 * Math.PI;
  for (let i = 0; i < 120; i += 1) {
    const mid = 0.5 * (lo + hi);
    if (mid - e * Math.sin(mid) < Mn) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

describe('Phase 2 Verification: Cross-module Space Station classification parity', () => {
  const nonStations = [
    { id: '08709', name: 'UME (ISS)', altName: '', objectType: 'PAYLOAD' },
    { id: '8709', name: 'UME (ISS)', altName: 'ISS-B', objectType: 'PAYLOAD' },
    { id: '40001', name: 'ISS DEB', altName: '', objectType: 'DEBRIS' },
    { id: '40002', name: 'ISS DEB', altName: 'ISS', objectType: 'UNKNOWN' },
    { id: '40003', name: 'ISS DEB', altName: 'ISS (ZARYA)', objectType: 'PAYLOAD' },
    { id: '35932', name: 'SWISSCUBE', altName: '', objectType: 'PAYLOAD' },
    { id: '36797', name: 'AISSAT 1', altName: '', objectType: 'PAYLOAD' },
    { id: '40075', name: 'AISSAT 2', altName: '', objectType: 'PAYLOAD' },
    { id: '59999', name: 'AISSAT 4', altName: '', objectType: 'PAYLOAD' },
    { id: '39370', name: 'MARS ORBITER MISSION', altName: '', objectType: 'PAYLOAD' },
    { id: '55000', name: 'OUTPOST MISSION 2', altName: '', objectType: 'PAYLOAD' },
    { id: '60001', name: 'ISSUESAT', altName: '', objectType: 'PAYLOAD' }
  ];

  const stations = [
    { id: '25544', name: 'ISS (ZARYA)', altName: 'INTERNATIONAL SPACE STATION', objectType: 'PAYLOAD' },
    { id: '48274', name: 'CSS (TIANHE)', altName: '', objectType: 'PAYLOAD' },
    { id: '53239', name: 'WENTIAN', altName: '', objectType: 'PAYLOAD' },
    { id: '54216', name: 'MENGTIAN', altName: '', objectType: 'PAYLOAD' },
    { id: '37820', name: 'TIANGONG-1', altName: '', objectType: 'PAYLOAD' },
    { id: '41765', name: 'TIANGONG-2', altName: '', objectType: 'PAYLOAD' }
  ];

  test('orbital-core.isSpaceStationObject, parseOmm, spacecraft-models, and server/classify agree on all non-stations and stations', () => {
    for (const item of nonStations) {
      assert.equal(core.isSpaceStationObject(item), false, `orbital-core misclassified ${item.name}`);
      assert.notEqual(classify.classifyConstellation(item.name, item.altName), 'Space Stations', `server/classify misclassified ${item.name}`);
      const ommParsed = core.parseOmm([makeOmm({ id: item.id, name: item.name, objectType: item.objectType })]);
      if (ommParsed.length) {
        assert.notEqual(ommParsed[0].constellation, 'Space Stations', `parseOmm constellation misclassified ${item.name}`);
        assert.notEqual(ommParsed[0].category, 'Space Station', `parseOmm category misclassified ${item.name}`);
        assert.notEqual(models.classifySpacecraftModel(ommParsed[0]).modelClass, 'station', `model misclassified ${item.name}`);
      }
      assert.notEqual(models.classifySpacecraftModel({ ...item, regime: 'LEO' }).modelClass, 'station', `model misclassified ${item.name}`);
    }

    for (const item of stations) {
      assert.equal(core.isSpaceStationObject(item), true, `orbital-core missed ${item.name}`);
      assert.equal(classify.classifyConstellation(item.name, item.altName), 'Space Stations', `server/classify missed ${item.name}`);
      const ommParsed = core.parseOmm([makeOmm({ id: item.id, name: item.name, objectType: item.objectType })]);
      assert.equal(ommParsed.length, 1, `parseOmm dropped ${item.name}`);
      assert.equal(ommParsed[0].constellation, 'Space Stations', `parseOmm constellation missed ${item.name}`);
      assert.equal(ommParsed[0].category, 'Space Station', `parseOmm category missed ${item.name}`);
      assert.equal(models.classifySpacecraftModel(ommParsed[0]).modelClass, 'station', `model missed ${item.name}`);
    }
  });

  test('visualiser.js default selector no longer uses broad unanchored ISS substring regex', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/visualiser.js'), 'utf8');
    assert.ok(!/\/ISS \\?\(ZARYA\\?\)\|ISS\|ZARYA\/i/.test(src), 'broad ISS regex still present in visualiser.js');
    assert.ok(src.includes('isSpaceStationObject(o)'), 'visualiser.js should reuse isSpaceStationObject');
  });
});

describe('Phase 2 Verification: Independent analytical references & cross-module orbital consumers', () => {
  const mu = 398600.4418;
  const epoch = new Date('2026-12-24T00:00:00Z');

  test('analytical circular equatorial, apoapsis eccentric equatorial, and retrograde equatorial periapsis match closed-form vectors', () => {
    // 1. Circular equatorial prograde at M=0: r=(7000,0,0), v=(0, sqrt(mu/7000), 0)
    const c1 = core.propagateKepler({ a: 7000, e: 0, i: 0, raan: 0, argp: 0, meanAnomaly: 0 }, epoch, epoch);
    const vCirc = Math.sqrt(mu / 7000);
    assert.ok(Math.hypot(c1.position.x - 7000, c1.position.y, c1.position.z) < 1e-11);
    assert.ok(Math.hypot(c1.velocity.x, c1.velocity.y - vCirc, c1.velocity.z) < 1e-14);

    // 2. Eccentric equatorial prograde at apoapsis (M=pi): r=(-12000,0,0), v=(0,-v_ap,0)
    const c2 = core.propagateKepler({ a: 10000, e: 0.2, i: 0, raan: 0, argp: 0, meanAnomaly: Math.PI }, epoch, epoch);
    const vAp = Math.sqrt(mu * (2 / 12000 - 1 / 10000));
    assert.ok(Math.hypot(c2.position.x + 12000, c2.position.y, c2.position.z) < 1e-10);
    assert.ok(Math.hypot(c2.velocity.x, c2.velocity.y + vAp, c2.velocity.z) < 1e-13);

    // 3. Retrograde equatorial periapsis with i=pi, raan=0, argp=pi/2, M=0:
    // Rz(0) Rx(pi) Rz(pi/2) * (8000,0,0) = (0,-8000,0)
    // Rz(0) Rx(pi) Rz(pi/2) * (0,v_pe,0) = (-v_pe,0,0), giving h = r x v = (0,0,-8000*v_pe) (retrograde)
    const c3 = core.propagateKepler({ a: 10000, e: 0.2, i: Math.PI, raan: 0, argp: Math.PI / 2, meanAnomaly: 0 }, epoch, epoch);
    const vPe = Math.sqrt(mu * (2 / 8000 - 1 / 10000));
    assert.ok(Math.hypot(c3.position.x, c3.position.y + 8000, c3.position.z) < 1e-10);
    assert.ok(Math.hypot(c3.velocity.x + vPe, c3.velocity.y, c3.velocity.z) < 1e-13);
    const hz3 = c3.position.x * c3.velocity.y - c3.position.y * c3.velocity.x;
    assert.ok(Math.abs(hz3 + 8000 * vPe) < 1e-9);
    const el3 = core.stateToElements(c3);
    const c3Back = core.propagateKepler(el3, epoch, epoch);
    assert.ok(core.stateDistanceKm(c3.position, c3Back.position) < 1e-10);
    assert.ok(Math.hypot(c3.velocity.x - c3Back.velocity.x, c3.velocity.y - c3Back.velocity.y, c3.velocity.z - c3Back.velocity.z) < 1e-13);
  });

  test('one exact orbital period propagation returns to initial Cartesian state and conserves specific energy & angular momentum', () => {
    const el = { a: 7500, e: 0.1, i: 51.6 * core.DEG, raan: 40 * core.DEG, argp: 30 * core.DEG, meanAnomaly: 1.2 };
    const periodMs = 2 * Math.PI * Math.sqrt((el.a ** 3) / mu) * 1000;
    const s0 = core.propagateKepler(el, epoch, epoch);
    // Exact zero-truncation 2π mean-anomaly wrap matches initial state to double precision
    const sWrap = core.propagateKepler({ ...el, meanAnomaly: el.meanAnomaly + 2 * Math.PI }, epoch, epoch);
    assert.ok(core.stateDistanceKm(s0.position, sWrap.position) < 1e-10);
    assert.ok(Math.hypot(s0.velocity.x - sWrap.velocity.x, s0.velocity.y - sWrap.velocity.y, s0.velocity.z - sWrap.velocity.z) < 1e-13);

    // Date-truncated 1-period propagation: verify residual equals exact integer-ms Date truncation motion
    const s1Date = new Date(epoch.getTime() + periodMs);
    const s1 = core.propagateKepler(el, s1Date, epoch);
    const truncErrSec = (periodMs - (s1Date.getTime() - epoch.getTime())) / 1000;
    const expectedGapKm = core.vectorMagnitude(s0.velocity) * truncErrSec;
    assert.ok(Math.abs(core.stateDistanceKm(s0.position, s1.position) - expectedGapKm) < 1e-6);

    // Verify independent bisection + rotation matrix matches propagateKepler at s1Date exactly
    const dtSec = (s1Date.getTime() - epoch.getTime()) / 1000;
    const n = Math.sqrt(mu / (el.a ** 3));
    const M1 = el.meanAnomaly + n * dtSec;
    const E1 = solveKeplerIndependentBisection(M1, el.e);
    const rPqwX = el.a * (Math.cos(E1) - el.e);
    const rPqwY = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E1);
    const vFactor = Math.sqrt(mu * el.a) / (el.a * (1 - el.e * Math.cos(E1)));
    const vPqwX = -vFactor * Math.sin(E1);
    const vPqwY = vFactor * Math.sqrt(1 - el.e * el.e) * Math.cos(E1);
    const cO = Math.cos(el.raan), sO = Math.sin(el.raan);
    const cW = Math.cos(el.argp), sW = Math.sin(el.argp);
    const cI = Math.cos(el.i), sI = Math.sin(el.i);
    const refPos = {
      x: (cO * cW - sO * sW * cI) * rPqwX + (-cO * sW - sO * cW * cI) * rPqwY,
      y: (sO * cW + cO * sW * cI) * rPqwX + (-sO * sW + cO * cW * cI) * rPqwY,
      z: (sW * sI) * rPqwX + (cW * sI) * rPqwY
    };
    const refVel = {
      x: (cO * cW - sO * sW * cI) * vPqwX + (-cO * sW - sO * cW * cI) * vPqwY,
      y: (sO * cW + cO * sW * cI) * vPqwX + (-sO * sW + cO * cW * cI) * vPqwY,
      z: (sW * sI) * vPqwX + (cW * sI) * vPqwY
    };
    assert.ok(core.stateDistanceKm(s1.position, refPos) < 1e-9);
    assert.ok(Math.hypot(s1.velocity.x - refVel.x, s1.velocity.y - refVel.y, s1.velocity.z - refVel.z) < 1e-12);

    const energy = (s) => 0.5 * (s.velocity.x ** 2 + s.velocity.y ** 2 + s.velocity.z ** 2) - mu / core.vectorMagnitude(s.position);
    const expectedEnergy = -mu / (2 * el.a);
    assert.ok(Math.abs(energy(s0) - expectedEnergy) / Math.abs(expectedEnergy) < 1e-13);
    assert.ok(Math.abs(energy(s1) - expectedEnergy) / Math.abs(expectedEnergy) < 1e-13);

    const hVec = (s) => ({
      x: s.position.y * s.velocity.z - s.position.z * s.velocity.y,
      y: s.position.z * s.velocity.x - s.position.x * s.velocity.z,
      z: s.position.x * s.velocity.y - s.position.y * s.velocity.x
    });
    const h0 = hVec(s0);
    const h1 = hVec(s1);
    const hMag0 = Math.hypot(h0.x, h0.y, h0.z);
    assert.ok(Math.hypot(h1.x - h0.x, h1.y - h0.y, h1.z - h0.z) / hMag0 < 1e-13);
  });

  test('applyDeltaV matches exact specific-energy work theorem and closestApproach stays consistent', () => {
    const base = { a: core.EARTH_RADIUS_KM + 550, e: 0.005, i: 53.2 * core.DEG, raan: 35 * core.DEG, argp: 20 * core.DEG, meanAnomaly: 0.4 };
    const res = core.applyDeltaV(base, 120, 'prograde', epoch);
    assert.equal(res.hyperbolic, false);
    const e0 = -mu / (2 * base.a);
    const e1 = -mu / (2 * res.newElements.a);
    const v0 = core.vectorMagnitude(res.baseState.velocity);
    const dvKmS = 0.12;
    const expectedDeltaE = v0 * dvKmS + 0.5 * dvKmS * dvKmS;
    assert.ok(Math.abs((e1 - e0) - expectedDeltaE) < 1e-10);

    // Closest approach crossing inclined circular orbits: minimum separation must be ~0 km
    const r = core.EARTH_RADIUS_KM + 550;
    const objA = { id: 'A', kind: 'kepler', epoch, elements: { a: r, e: 0, i: 0, raan: 0, argp: 0, meanAnomaly: 0 } };
    const objB = { id: 'B', kind: 'kepler', epoch, elements: { a: r, e: 0, i: 60 * core.DEG, raan: 0, argp: 0, meanAnomaly: 0 } };
    const ca = core.closestApproach(objA, objB, epoch, 6000, 120);
    assert.ok(ca.closest.separationKm < 1e-3, `expected crossing node ~0 km, got ${ca.closest.separationKm}`);
  });

  test('solveEllipticKepler matches independent 120-step bisection at extreme eccentricities and rejects invalid inputs', () => {
    for (const [e, M] of [[0.99, 0.01], [0.999, 0.01], [0.9999, 1e-4], [0.999, 2 * Math.PI - 0.01]]) {
      const refE = solveKeplerIndependentBisection(M, e);
      const sol = core.solveEllipticKepler(M, e);
      assert.equal(sol.converged, true);
      assert.ok(Math.abs(sol.eccentricAnomaly - refE) < 1e-11, `mismatch for e=${e}, M=${M}`);
    }
    assert.equal(core.propagateKepler({ a: 10000, e: 0.2, i: 0, raan: 0, argp: 0, meanAnomaly: NaN }, epoch, epoch), null);
    assert.equal(core.propagateKepler({ a: 10000, e: 0.2, i: 0, raan: 0, argp: 0, meanAnomaly: 0 }, new Date('invalid'), epoch), null);
    assert.equal(core.propagateKepler({ a: 10000, e: 1.0, i: 0, raan: 0, argp: 0, meanAnomaly: 0 }, epoch, epoch), null);
  });
});

describe('Phase 2 Verification: Trajectory Lab dt cap & Traffic Analysis boundary invariants', () => {
  test('trajectory-lab.js caps frame delta at 0.1 s (0.45 min max step at 4.5 min/s) and resets lastFrameMs on pause/scrub/visibilitychange', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/trajectory-lab.js'), 'utf8');
    assert.match(src, /const MAX_DT_SEC = 0\.1;/);
    assert.match(src, /const SIM_SPEED_MIN_PER_SEC = 4\.5;/);
    assert.match(src, /visibilitychange[\s\S]*lastFrameMs = null;/);
    assert.ok(!src.includes('(function tick('), 'IIFE tick() without timestamp must remain removed');
    // Confirm Trajectory Lab has no separate playback speed slider; speed is constant SIM_SPEED_MIN_PER_SEC
    assert.ok(!src.includes('speedRange') && !src.includes('simSpeed'));
  });
});
