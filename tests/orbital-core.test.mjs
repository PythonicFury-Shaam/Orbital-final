import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';

// Resolve browser importmap specifier 'satellite.js' to the vendored ESM build
const vendorSatUrl = pathToFileURL(
  path.resolve(process.cwd(), 'orbital-debris-site/assets/vendor/satellite.es.js')
).href;

const hookSource = `
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === 'satellite.js') {
      return { url: ${JSON.stringify(vendorSatUrl)}, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
`;
register(`data:text/javascript;base64,${Buffer.from(hookSource).toString('base64')}`);

const core = await import(
  pathToFileURL(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/orbital-core.js')).href
);

// Standard ISS-like reference TLE (epoch 2026 day 100.5)
const ISS_TLE1 = '1 25544U 98067A   26100.50000000  .00016717  00000-0  29795-3 0  9990';
const ISS_TLE2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49815350445672';

// Geostationary reference TLE (n ≈ 1.0027 rev/day)
const GEO_TLE1 = '1 41866U 16069A   26100.50000000 -.00000239  00000-0  00000-0 0  9995';
const GEO_TLE2 = '2 41866   0.0482  95.1234 0001250 180.0000  45.0000  1.00270512 34201';

describe('orbital-core physical constants & analytical invariants', () => {
  test('orbitalPeriodSeconds and circularSpeedKmS match vis-viva / Kepler 3rd law', () => {
    const rIss = core.EARTH_RADIUS_KM + 408;
    const tIss = core.orbitalPeriodSeconds(rIss);
    const vIss = core.circularSpeedKmS(rIss);
    // ~92.7 min period, ~7.66 km/s circular speed
    assert.ok(tIss > 5500 && tIss < 5620, `unexpected ISS period: ${tIss}`);
    assert.ok(vIss > 7.62 && vIss < 7.70, `unexpected ISS speed: ${vIss}`);
    // 2 * pi * r / v === T for circular orbit
    assert.ok(Math.abs((2 * Math.PI * rIss) / vIss - tIss) < 1e-6);

    // Sub-surface / non-finite radii return NaN gracefully
    assert.ok(Number.isNaN(core.orbitalPeriodSeconds(core.EARTH_RADIUS_KM)));
    assert.ok(Number.isNaN(core.orbitalPeriodSeconds(-10)));
    assert.ok(Number.isNaN(core.circularSpeedKmS(100)));
  });

  test('greenwichMeanSiderealTime is bounded in [0, 2π) and sunDirectionEci is a unit vector', () => {
    const dates = [
      new Date('2000-01-01T12:00:00Z'), // J2000.0
      new Date('2026-06-21T12:00:00Z'),
      new Date('2026-12-21T12:00:00Z')
    ];
    for (const d of dates) {
      const gmst = core.greenwichMeanSiderealTime(d);
      assert.ok(gmst >= 0 && gmst < Math.PI * 2, `GMST out of bounds: ${gmst}`);
      const sun = core.sunDirectionEci(d);
      const norm = Math.hypot(sun.x, sun.y, sun.z);
      assert.ok(Math.abs(norm - 1) < 1e-12, `sun norm != 1: ${norm}`);
    }
    // Near June solstice, Sun declination (+z) must be positive; near Dec solstice, negative
    assert.ok(core.sunDirectionEci(new Date('2026-06-21T12:00:00Z')).z > 0.35);
    assert.ok(core.sunDirectionEci(new Date('2026-12-21T12:00:00Z')).z < -0.35);
  });
});

describe('TLE parsing & SGP4 propagation', () => {
  test('parseTleEpoch & parseTleMeanElements parse valid ISS TLE and reject malformed inputs', () => {
    const epoch = core.parseTleEpoch(ISS_TLE1);
    assert.ok(epoch instanceof Date);
    assert.equal(epoch.getUTCFullYear(), 2026);
    assert.equal(epoch.getUTCHours(), 12);

    const els = core.parseTleMeanElements(ISS_TLE2);
    assert.ok(els);
    assert.ok(Math.abs(els.inclinationDeg - 51.6416) < 1e-4);
    assert.ok(Math.abs(els.eccentricity - 0.0006703) < 1e-7);
    assert.ok(els.meanAltKm > 390 && els.meanAltKm < 440, `unexpected meanAltKm: ${els.meanAltKm}`);

    assert.equal(core.parseTleEpoch('bad line'), null);
    assert.equal(core.parseTleEpoch('1 25544U 98067A   26999.00000000'), null);
    assert.equal(core.parseTleMeanElements('too short'), null);
  });

  test('SGP4 propagation yields physically consistent LEO & GEO states and handles invalid records', () => {
    const parsed = core.parseTle(`ISS (ZARYA)\n${ISS_TLE1}\n${ISS_TLE2}\nGOES-16\n${GEO_TLE1}\n${GEO_TLE2}`);
    assert.equal(parsed.length, 2);

    const iss = parsed[0];
    const issState = core.propagateObject(iss, iss.epoch);
    assert.ok(issState?.position && issState?.velocity);
    const rIss = Math.hypot(issState.position.x, issState.position.y, issState.position.z);
    const vIss = Math.hypot(issState.velocity.x, issState.velocity.y, issState.velocity.z);
    assert.ok(rIss > core.EARTH_RADIUS_KM + 350 && rIss < core.EARTH_RADIUS_KM + 480);
    assert.ok(vIss > 7.5 && vIss < 7.85);

    const geo = parsed[1];
    const geoState = core.propagateObject(geo, geo.epoch);
    assert.ok(geoState?.position && geoState?.velocity);
    const rGeo = Math.hypot(geoState.position.x, geoState.position.y, geoState.position.z);
    assert.ok(rGeo > 42000 && rGeo < 42350, `unexpected GEO radius: ${rGeo}`);

    // Geodetic transform returns plausible latitude & altitude
    const geoCoord = core.eciToGeodetic(issState.position, iss.epoch);
    assert.ok(geoCoord);
    assert.ok(geoCoord.latitudeDeg >= -53 && geoCoord.latitudeDeg <= 53);
    assert.ok(geoCoord.longitudeDeg >= -180 && geoCoord.longitudeDeg <= 180);
    assert.ok(geoCoord.heightKm > 350 && geoCoord.heightKm < 480);

    // Malformed TLE degrades gracefully without throwing
    const badObj = {
      id: 'BAD',
      name: 'BROKEN',
      kind: 'sgp4',
      line1: '1 00000U 00000A   26100.50000000  .00000000  00000-0  00000-0 0  0000',
      line2: '2 00000  99.9999 000.0000 9999999 000.0000 000.0000  0.00000000    00'
    };
    assert.equal(core.propagateObject(badObj, new Date()), null);
  });
});

describe('Two-body Keplerian round-trip & impulsive maneuvers', () => {
  test('propagateKepler <-> stateToElements preserves classical elements', () => {
    const epoch = new Date('2026-04-10T00:00:00Z');
    const elements = {
      a: core.EARTH_RADIUS_KM + 750,
      e: 0.08,
      i: 63.4 * core.DEG,
      raan: 42 * core.DEG,
      argp: 115 * core.DEG,
      meanAnomaly: 30 * core.DEG
    };
    const state = core.propagateKepler(elements, new Date(epoch.getTime() + 1800 * 1000), epoch);
    assert.ok(state);
    const recovered = core.stateToElements(state);
    assert.ok(Math.abs(recovered.a - elements.a) < 1e-6);
    assert.ok(Math.abs(recovered.e - elements.e) < 1e-8);
    assert.ok(Math.abs(recovered.i - elements.i) < 1e-8);
    assert.ok(Math.abs(recovered.raan - elements.raan) < 1e-8);
    assert.ok(Math.abs(recovered.argp - elements.argp) < 1e-8);
  });

  test('applyDeltaV changes apsides and inclination in expected directions', () => {
    const base = {
      a: core.EARTH_RADIUS_KM + 550,
      e: 0.001,
      i: 53.2 * core.DEG,
      raan: 35 * core.DEG,
      argp: 0,
      meanAnomaly: 0
    };
    const pro = core.applyDeltaV(base, 120, 'prograde');
    assert.equal(pro.hyperbolic, false);
    assert.ok(pro.newElements.a > base.a);

    const retro = core.applyDeltaV(base, 120, 'retrograde');
    assert.equal(retro.hyperbolic, false);
    assert.ok(retro.newElements.a < base.a);

    const norm = core.applyDeltaV(base, 250, 'normal');
    assert.equal(norm.hyperbolic, false);
    assert.ok(Math.abs(norm.newElements.i - base.i) > 0.01);

    const esc = core.applyDeltaV(base, 5000, 'prograde');
    assert.equal(esc.hyperbolic, true);
  });

  test('propagateKepler rejects sub-orbital and hyperbolic eccentricities', () => {
    assert.equal(core.propagateKepler({ a: core.EARTH_RADIUS_KM - 10, e: 0 }, new Date()), null);
    assert.equal(core.propagateKepler({ a: core.EARTH_RADIUS_KM + 500, e: 1.05 }, new Date()), null);
    assert.equal(core.propagateKepler({ a: core.EARTH_RADIUS_KM + 500, e: 0.5 }, new Date()), null);
  });
});

describe('Closest-approach screening invariants', () => {
  test('co-located orbits yield ~0 km separation; antipodal circular orbits yield ~2R', () => {
    const epoch = new Date('2026-04-10T00:00:00Z');
    const r = core.EARTH_RADIUS_KM + 550;
    const objA = {
      id: 'A',
      kind: 'kepler',
      epoch,
      elements: { a: r, e: 0, i: 0, raan: 0, argp: 0, meanAnomaly: 0 }
    };
    const objSame = {
      id: 'A2',
      kind: 'kepler',
      epoch,
      elements: { a: r, e: 0, i: 0, raan: 0, argp: 0, meanAnomaly: 0 }
    };
    const sameRes = core.closestApproach(objA, objSame, epoch, 3600, 60);
    assert.ok(sameRes.closest.separationKm < 1e-6);

    const objOpposite = {
      id: 'B',
      kind: 'kepler',
      epoch,
      elements: { a: r, e: 0, i: 0, raan: 0, argp: 0, meanAnomaly: Math.PI }
    };
    const oppRes = core.closestApproach(objA, objOpposite, epoch, 3600, 60);
    assert.ok(Math.abs(oppRes.closest.separationKm - 2 * r) < 1e-3);
  });

  test('crossing inclined orbits refine minimum <= coarse grid minimum', () => {
    const epoch = new Date('2026-04-10T00:00:00Z');
    const r = core.EARTH_RADIUS_KM + 600;
    const objA = {
      id: 'CROSS-A',
      kind: 'kepler',
      epoch,
      elements: { a: r, e: 0, i: 51.6 * core.DEG, raan: 0, argp: 0, meanAnomaly: 0.25 }
    };
    const objB = {
      id: 'CROSS-B',
      kind: 'kepler',
      epoch,
      elements: { a: r, e: 0, i: 51.6 * core.DEG, raan: 180 * core.DEG, argp: 0, meanAnomaly: 0.25 }
    };
    const res = core.closestApproach(objA, objB, epoch, 6000, 120);
    const gridMin = Math.min(...res.series.map((s) => s.separationKm));
    assert.ok(res.closest.separationKm <= gridMin + 1e-9);
    assert.ok(res.searchMeta.candidatesRefined >= 1);
  });
});
