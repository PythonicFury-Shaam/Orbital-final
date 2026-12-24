import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire, register } from 'node:module';

const require = createRequire(import.meta.url);
const classify = require('../server/classify.js');
const keeptrack = require('../server/keeptrack.js');

// Valid ISS-like TLE & OMM fixtures
const ISS_TLE1 = '1 25544U 98067A   26357.50000000  .00016717  00000-0  29795-3 0  9990';
const ISS_TLE2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49815350445672';

const VALID_OMM = {
  noradCatId: '99001',
  name: 'TEST OMM SAT',
  OBJECT_TYPE: 'PAYLOAD',
  EPOCH: '2026-12-24T12:00:00Z',
  MEAN_MOTION: 15.05,
  ECCENTRICITY: 0.0012,
  INCLINATION: 53.2,
  RA_OF_ASC_NODE: 45.1,
  ARG_OF_PERICENTER: 120.4,
  MEAN_ANOMALY: 12.7,
  BSTAR: 0.00015
};

describe('Backend orbital element validation (TLE & OMM)', () => {
  test('validateOrbitalElements accepts valid elliptic elements and rejects invalid bounds/non-finite inputs', () => {
    const ok = classify.validateOrbitalElements({
      incDeg: 51.6,
      raanDeg: 10,
      ecc: 0.001,
      argpDeg: 20,
      meanAnomalyDeg: 30,
      meanMotionRevDay: 15.5
    });
    assert.equal(ok.valid, true);
    assert.ok(ok.elements.perigeeAltKm > 350 && ok.elements.perigeeAltKm < 450);

    // Eccentricity < 0
    const negEcc = classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: -0.01, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    });
    assert.equal(negEcc.valid, false);
    assert.equal(negEcc.reasonCode, 'invalid-eccentricity');

    // Eccentricity === 1 and > 1
    assert.equal(classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: 1, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    }).valid, false);
    assert.equal(classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: 1.25, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    }).valid, false);

    // Earth-intersecting perigee (high eccentricity at LEO mean motion)
    const subPe = classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: 0.5, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    });
    assert.equal(subPe.valid, false);
    assert.equal(subPe.reasonCode, 'earth-intersecting-perigee');

    // NaN / Infinity / missing values (must NOT coerce to 0)
    assert.equal(classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: NaN, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    }).valid, false);
    assert.equal(classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: Infinity, ecc: 0.001, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    }).valid, false);
    assert.equal(classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: undefined, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    }).valid, false);
    assert.equal(classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: 0.001, argpDeg: '', meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    }).valid, false);
    assert.equal(classify.validateOrbitalElements({
      incDeg: 51.6, raanDeg: 10, ecc: 0.001, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 25
    }).reasonCode, 'invalid-semi-major-axis');
    assert.equal(classify.validateOrbitalElements({
      incDeg: -5, raanDeg: 10, ecc: 0.001, argpDeg: 20, meanAnomalyDeg: 30, meanMotionRevDay: 15.5
    }).reasonCode, 'invalid-inclination');
  });

  test('parseTleMeanElements rejects malformed/Earth-intersecting TLEs and accepts valid ISS TLE', () => {
    const valid = classify.parseTleMeanElements(ISS_TLE2);
    assert.ok(valid);
    assert.ok(Math.abs(valid.ecc - 0.0006703) < 1e-7);

    // High eccentricity 0.9999999 -> Earth-intersecting perigee (-6378 km)
    const badEccTle2 = '2 25544  51.6416 247.4627 9999999 130.5360 325.0288 15.49815350445672';
    assert.equal(classify.parseTleMeanElements(badEccTle2), null);
    assert.equal(classify.parseTleMeanElementsDetailed(badEccTle2).reasonCode, 'earth-intersecting-perigee');

    // Non-numeric eccentricity string
    const alphaEccTle2 = '2 25544  51.6416 247.4627 ABCDEFG 130.5360 325.0288 15.49815350445672';
    assert.equal(classify.parseTleMeanElements(alphaEccTle2), null);

    // Blank RAAN field must NOT coerce to 0
    const blankRaanTle2 = '2 25544  51.6416          0006703 130.5360 325.0288 15.49815350445672';
    assert.equal(classify.parseTleMeanElements(blankRaanTle2), null);
    assert.equal(classify.parseTleMeanElementsDetailed(blankRaanTle2).reasonCode, 'non-finite-angle');
  });

  test('normalizeKeepTrackRecords validates TLE & OMM records and reports transparent invalidReasonCounts', () => {
    const records = [
      // 1 valid TLE
      { noradCatId: '25544', name: 'ISS (ZARYA)', type: 1, tle1: ISS_TLE1, tle2: ISS_TLE2 },
      // 1 valid OMM (string OBJECT_TYPE)
      VALID_OMM,
      // 1 invalid OMM: missing ECCENTRICITY (must NOT coerce to 0)
      { ...VALID_OMM, noradCatId: '99002', name: 'MISSING ECC', ECCENTRICITY: undefined },
      // 1 invalid OMM: negative eccentricity
      { ...VALID_OMM, noradCatId: '99003', name: 'NEG ECC', ECCENTRICITY: -0.05 },
      // 1 invalid OMM: eccentricity >= 1
      { ...VALID_OMM, noradCatId: '99004', name: 'HYP ECC', ECCENTRICITY: 1.0 },
      // 1 invalid OMM: Earth-intersecting perigee
      { ...VALID_OMM, noradCatId: '99005', name: 'SUBORBITAL', ECCENTRICITY: 0.4 },
      // 1 invalid OMM: non-finite RAAN
      { ...VALID_OMM, noradCatId: '99006', name: 'BAD RAAN', RA_OF_ASC_NODE: 'Infinity' },
      // 1 invalid OMM: invalid epoch
      { ...VALID_OMM, noradCatId: '99007', name: 'BAD EPOCH', EPOCH: 'not-a-date' },
      // 1 invalid TLE: Earth-intersecting perigee
      {
        noradCatId: '99008',
        name: 'BAD TLE SUBPE',
        type: 'DEBRIS',
        tle1: ISS_TLE1,
        tle2: '2 99008  51.6416 247.4627 9999999 130.5360 325.0288 15.49815350445672'
      }
    ];

    const { classified, accounting } = keeptrack.normalizeKeepTrackRecords(records, new Map());
    assert.equal(classified.length, 2);
    assert.equal(accounting.rawReturned, 9);
    assert.equal(accounting.usableElements, 2);
    assert.equal(accounting.tleRecords, 1);
    assert.equal(accounting.ommRecords, 1);
    assert.equal(accounting.invalidElementsCount, 7);
    assert.equal(accounting.missingOrInvalidElements, 7);
    assert.equal(accounting.invalidReasonCounts['invalid-eccentricity'], 3);
    assert.equal(accounting.invalidReasonCounts['earth-intersecting-perigee'], 2);
    assert.equal(accounting.invalidReasonCounts['non-finite-angle'], 1);
    assert.equal(accounting.invalidReasonCounts['invalid-epoch'], 1);
    assert.equal(accounting.rawReturned, accounting.usableElements + accounting.missingOrInvalidElements + accounting.duplicatesRemoved);
    assert.ok(accounting.excludedSamples.some((s) => s.id === '99005' && /perigee/i.test(s.reason)));
    assert.ok(accounting.excludedSamples.some((s) => s.id === '99002' && /eccentricity/i.test(s.reason)));

    // Missing optional BSTAR stays null rather than inventing 0
    const ommNoBstar = { ...VALID_OMM, noradCatId: '99009', BSTAR: undefined };
    const resNoBstar = keeptrack.normalizeKeepTrackRecords([ommNoBstar], new Map());
    assert.equal(resNoBstar.tuples.length, 1);
    const ommJson = JSON.parse(resNoBstar.tuples[0][3]);
    assert.equal(ommJson.BSTAR, null);
  });

  test('parseCelesTrakTleFallback rejects invalid TLEs and records diagnostics', () => {
    const text = [
      'ISS (ZARYA)',
      ISS_TLE1,
      ISS_TLE2,
      'BROKEN SAT',
      '1 99999U 00000A   26357.50000000  .00000000  00000-0  00000-0 0  9990',
      '2 99999  51.6416 247.4627 9999999 130.5360 325.0288 15.49815350445672'
    ].join('\n');
    const res = keeptrack.parseCelesTrakTleFallback(text);
    assert.equal(res.classified.length, 1);
    assert.equal(res.accounting.invalidElementsCount, 1);
    assert.equal(res.accounting.invalidReasonCounts['earth-intersecting-perigee'], 1);
    assert.equal(res.accounting.excludedSamples.length, 1);
  });
});

describe('Backend object type classification', () => {
  test('handles numeric codes, string values, aliases, explicit precedence, and UNKNOWN fallback', () => {
    // Numeric codes
    assert.equal(classify.classifyObjectType(1, 'MYSTERY', 'spacetrack'), 'PAYLOAD');
    assert.equal(classify.classifyObjectType(2, 'MYSTERY', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType(3, 'MYSTERY', 'spacetrack'), 'DEBRIS');

    // String values & aliases
    assert.equal(classify.classifyObjectType('DEBRIS', 'MYSTERY SAT', 'spacetrack'), 'DEBRIS');
    assert.equal(classify.classifyObjectType('deb', 'MYSTERY SAT', 'spacetrack'), 'DEBRIS');
    assert.equal(classify.classifyObjectType('SPACE_DEBRIS', 'MYSTERY SAT', 'spacetrack'), 'DEBRIS');
    assert.equal(classify.classifyObjectType('ROCKET BODY', 'MYSTERY SAT', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType('rocket-body', 'MYSTERY SAT', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType('R/B', 'MYSTERY SAT', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType('UPPER_STAGE', 'MYSTERY SAT', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType('PAYLOAD', 'MYSTERY', 'spacetrack'), 'PAYLOAD');
    assert.equal(classify.classifyObjectType('satellite', 'MYSTERY', 'spacetrack'), 'PAYLOAD');
    assert.equal(classify.classifyObjectType('UNCLASSIFIED', 'MYSTERY', 'spacetrack'), 'UNCLASSIFIED');
    assert.equal(classify.classifyObjectType('ANALYST', 'MYSTERY', 'spacetrack'), 'UNCLASSIFIED');
    assert.equal(classify.classifyObjectType('UNKNOWN', 'MYSTERY', 'spacetrack'), 'UNKNOWN');
    assert.equal(classify.classifyObjectType('TBA', 'MYSTERY', 'spacetrack'), 'UNKNOWN');

    // Do NOT override explicit provider metadata by guessing from name
    assert.equal(classify.classifyObjectType('PAYLOAD', 'COSMOS 1408 DEB', 'spacetrack'), 'PAYLOAD');
    assert.equal(classify.classifyObjectType('UNKNOWN', 'COSMOS 1408 DEB', 'spacetrack'), 'UNKNOWN');
    assert.equal(classify.classifyObjectType('FUTURE_PROVIDER_CODE', 'SL-16 R/B', 'spacetrack'), 'UNKNOWN');

    // Fallback to name/source only when provider metadata is absent/blank
    assert.equal(classify.classifyObjectType(undefined, 'COSMOS 1408 DEB', 'spacetrack'), 'DEBRIS');
    assert.equal(classify.classifyObjectType(null, 'SL-16 R/B', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType('', 'SL-16 R/B', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType(undefined, 'UNKNOWN OBJ', 'vimpel'), 'UNCLASSIFIED');
    assert.equal(classify.classifyObjectType(undefined, 'OBJECT 99999', 'spacetrack'), 'UNKNOWN');
  });
});

// Minimal DOM harness to execute real production frontend ES modules in Node
function createMockEl(id, tag = 'div') {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const node = {
    id,
    tagName: tag.toUpperCase(),
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    style: {},
    dataset: {},
    children: [],
    options: [],
    width: 300,
    height: 180,
    clientWidth: 300,
    clientHeight: 180,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (x) => (classes.has(x) ? (classes.delete(x), false) : (classes.add(x), true)),
      contains: (x) => classes.has(x)
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      const ev = { target: node, currentTarget: node, preventDefault() {}, ...event };
      (listeners.get(type) || []).forEach((fn) => fn(ev));
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'href') node._href = String(v);
    },
    getAttribute(k) {
      if (k === 'href') return node._href ?? null;
      return attrs.get(k) ?? null;
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'href') delete node._href;
    },
    get href() { return node._href || ''; },
    set href(v) { node._href = String(v); attrs.set('href', String(v)); },
    append(...items) { node.children.push(...items); },
    appendChild(item) { node.children.push(item); return item; },
    removeChild(item) {
      const idx = node.children.indexOf(item);
      if (idx >= 0) node.children.splice(idx, 1);
      return item;
    },
    prepend(...items) { node.children.unshift(...items); },
    replaceChildren(...items) { node.children = [...items]; },
    scrollIntoView() {},
    showModal() {},
    close() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 180 }),
    getContext() {
      return {
        setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
        stroke() {}, fill() {}, arc() {}, fillRect() {}, fillText() {}, strokeRect() {},
        roundRect() {}, quadraticCurveTo() {}, setLineDash() {},
        measureText: () => ({ width: 10 }),
        save() {}, restore() {}, closePath() {},
        createLinearGradient: () => ({ addColorStop() {} })
      };
    }
  };
  return node;
}

describe('Frontend regression tests (real traffic-analysis.js & trajectory-lab.js)', () => {
  test('Traffic Analysis clears stale chart, 3D scene, readouts, Open in 3D link, and report exports on all failure paths', async () => {
    const elements = new Map();
    const getOrCreate = (id) => {
      if (!elements.has(id)) elements.set(id, createMockEl(id));
      return elements.get(id);
    };
    const presetDefaults = {
      caHours: '6',
      caStart: '2026-12-24T12:00',
      caOpenVisLink: '/visualiser'
    };
    for (const [k, v] of Object.entries(presetDefaults)) {
      const n = getOrCreate(k);
      if (k === 'caOpenVisLink') n.href = v;
      else n.value = v;
    }

    const removedRoots = [];
    const addedRoots = [];
    let reportCaptured = null;
    let closestBehavior = 'ok';
    const rootChildren = [];
    const mockRoot = {
      children: rootChildren,
      add(obj) { rootChildren.push(obj); addedRoots.push(obj); },
      remove(obj) {
        const i = rootChildren.indexOf(obj);
        if (i >= 0) rootChildren.splice(i, 1);
        removedRoots.push(obj);
      },
      clone() {
        return {
          position: { set() {} },
          rotation: { set() {} },
          scale: { set() {} },
          traverse() {}
        };
      }
    };

    const obj1 = {
      id: '1001',
      name: 'SAT ALPHA',
      objectType: 'PAYLOAD',
      regime: 'LEO',
      constellation: 'Other',
      status: 'Operational',
      source: 'keeptrack',
      epoch: new Date('2026-12-24T00:00:00Z'),
      meanElements: { meanAltKm: 550, inclinationDeg: 53, eccentricity: 0.001 }
    };
    const obj2 = {
      id: '1002',
      name: 'SAT BETA',
      objectType: 'DEBRIS',
      regime: 'LEO',
      constellation: 'Other',
      status: 'Inactive',
      source: 'keeptrack',
      epoch: new Date('2026-12-24T00:00:00Z'),
      meanElements: { meanAltKm: 555, inclinationDeg: 53, eccentricity: 0.002 }
    };

    globalThis.__taTestState = {
      objects: [obj1, obj2],
      socrates: [
        {
          ID: 1,
          SAT1: '99999',
          SAT1_NAME: 'MISSING ONE',
          SAT2: '1002',
          SAT2_NAME: 'SAT BETA',
          TOCA: '2026-12-24T12:00:00Z',
          MIN_RNG: 1.2,
          REL_SPEED: 7.5,
          MAX_PROB: 0.001,
          DILUTION_THRESHOLD: 1
        },
        {
          ID: 2,
          SAT1: '',
          SAT1_NAME: 'NO ID',
          SAT2: '1002',
          SAT2_NAME: 'SAT BETA',
          TOCA: '2026-12-24T12:00:00Z',
          MIN_RNG: 2.0,
          REL_SPEED: 5.0,
          MAX_PROB: 0.001,
          DILUTION_THRESHOLD: 1
        }
      ],
      mockRoot,
      onReport: (payload) => { reportCaptured = payload; },
      closestApproach: (a, b, start) => {
        if (closestBehavior === 'throw') throw new Error('Simulated propagation failure');
        if (closestBehavior === 'invalid') return { closest: { separationKm: NaN, relativeVelocityKmS: 1, date: start }, series: [] };
        return {
          closest: {
            separationKm: 3.45,
            relativeVelocityKmS: 11.234,
            date: new Date('2026-12-24T13:00:00Z'),
            stateA: { position: { x: 6900, y: 0, z: 0 } },
            stateB: { position: { x: 6903, y: 0, z: 0 } }
          },
          series: [
            { date: new Date('2026-12-24T12:00:00Z'), separationKm: 120, relativeVelocityKmS: 11.1, stateA: { position: { x: 6900, y: 0, z: 0 } }, stateB: { position: { x: 7020, y: 0, z: 0 } } },
            { date: new Date('2026-12-24T13:00:00Z'), separationKm: 3.45, relativeVelocityKmS: 11.234, stateA: { position: { x: 6900, y: 0, z: 0 } }, stateB: { position: { x: 6903, y: 0, z: 0 } } }
          ],
          searchMeta: { sampleCount: 10, searchResolutionSeconds: 60, candidatesFound: 1, candidatesRefined: 1, propagationFailures: 0 }
        };
      }
    };

    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origRaf = globalThis.requestAnimationFrame;
    const origPerf = globalThis.performance;

    globalThis.document = {
      getElementById: (id) => getOrCreate(id),
      querySelectorAll: () => [],
      createElement: (tag) => createMockEl(`dyn-${tag}`, tag),
      createElementNS: (_ns, tag) => createMockEl(`svg-${tag}`, tag)
    };
    globalThis.window = {
      location: { search: '' },
      devicePixelRatio: 1,
      addEventListener() {}
    };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.performance = { now: () => 100 };

    const stubHook = `
      export async function resolve(specifier, context, nextResolve) {
        if (specifier === './orbital-core.js' && context.parentURL.includes('traffic-analysis.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent(\`
            export const loadFullCatalogue = async () => ({ source: 'keeptrack', format: 'KeepTrack', cacheHit: false, fetchedAt: new Date('2026-12-24T12:00:00Z'), objects: globalThis.__taTestState.objects });
            export const loadSocrates = async () => ({ source: 'keeptrack-socrates', events: globalThis.__taTestState.socrates });
            export const closestApproach = (...args) => globalThis.__taTestState.closestApproach(...args);
            export const propagateObject = () => ({ position: { x: 6900, y: 0, z: 0 }, velocity: { x: 0, y: 7.5, z: 0 } });
            export const getLocalTimeZone = () => 'UTC';
            export const getTimeDisplayMode = () => 'utc';
            export const setTimeDisplayMode = (m) => m;
            export const formatDisplayDateTime = (d) => new Date(d).toISOString();
            export const formatDisplayTimeOnly = (d) => new Date(d).toISOString().slice(11, 19);
            export const toDateTimeLocalInputValue = (d) => new Date(d).toISOString().slice(0, 16);
            export const parseUserDateTimeInput = (s) => new Date(s + 'Z');
          \`), shortCircuit: true };
        }
        if (specifier === './orbital-scene.js' && context.parentURL.includes('traffic-analysis.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent(\`
            export function createOrbitalScene() {
              return {
                camera: { position: { set() {} } },
                root: globalThis.__taTestState.mockRoot,
                addOrbitLine() {},
                addDashedOrbitLine() {},
                addMarker: (obj) => ({ userData: { object: obj }, position: { copy() {} } }),
                toSceneVector: (v) => v,
                render() {},
                playEntryFlight() {}
              };
            }
          \`), shortCircuit: true };
        }
        if (specifier === './ai-analyst.js' && context.parentURL.includes('traffic-analysis.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent('export function mountAiAnalyst() { return { setMode() {} }; }'), shortCircuit: true };
        }
        if (specifier === './orbital-transitions.js' && context.parentURL.includes('traffic-analysis.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent('export function initOrbitalTransitions() {}'), shortCircuit: true };
        }
        if (specifier === './report-export.js' && context.parentURL.includes('traffic-analysis.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent('export function openReportPreview(p) { globalThis.__taTestState.onReport(p); }'), shortCircuit: true };
        }
        return nextResolve(specifier, context);
      }
    `;
    register(`data:text/javascript;base64,${Buffer.from(stubHook).toString('base64')}`);

    try {
      const taUrl = pathToFileURL(path.resolve('orbital-debris-site/assets/js/traffic-analysis.js')).href;
      await import(`${taUrl}?t=phase1-test`);
      await new Promise((r) => setTimeout(r, 30));

      // Verify initial valid comparison succeeded
      assert.equal(getOrCreate('sepCard').hidden, false);
      assert.equal(getOrCreate('caMinDist').textContent, '3.45 km');
      assert.equal(getOrCreate('caOpenVisLink').getAttribute('href'), '/visualiser?select=1001');
      assert.ok(mockRoot.children.length > 0, '3D pair scene should contain lines/markers');

      getOrCreate('taExportReportBtn').dispatch('click');
      assert.equal(reportCaptured.objects.length, 2);
      assert.ok(reportCaptured.results.some((r) => r.label === 'Local Min Separation' && r.value === '3.450 km'));

      // Helper verifying complete cleanup
      const assertCleanCleared = (expectedMsgRe) => {
        assert.equal(getOrCreate('sepCard').hidden, true, '#sepCard must be hidden');
        assert.equal(getOrCreate('sepReadout').textContent, '—', '#sepReadout must reset');
        assert.equal(getOrCreate('sepScrubVal').textContent, '—', '#sepScrubVal must reset');
        assert.equal(getOrCreate('sepScrub').value, '0', '#sepScrub must reset');
        assert.equal(getOrCreate('caMinDist').textContent, '—', '#caMinDist must reset');
        assert.equal(getOrCreate('caRelSpeed').textContent, '—', '#caRelSpeed must reset');
        assert.equal(getOrCreate('caTca').textContent, '—', '#caTca must reset');
        assert.equal(getOrCreate('caEpochs').textContent, '—', '#caEpochs must reset');
        assert.equal(getOrCreate('caOpenVisLink').getAttribute('href'), null, '#caOpenVisLink href must be removed');
        assert.equal(getOrCreate('caOpenVisLink').getAttribute('aria-disabled'), 'true');
        assert.equal(mockRoot.children.length, 0, '3D pair scene must be empty');
        assert.match(getOrCreate('caStatusMsg').textContent, expectedMsgRe);

        reportCaptured = null;
        getOrCreate('taExportReportBtn').dispatch('click');
        assert.equal(reportCaptured.objects.length, 0, 'report export must not contain stale objects');
        assert.ok(!reportCaptured.results.some((r) => r.label === 'Local Min Separation'), 'report export must not contain stale separation');
        assert.equal(reportCaptured.comparisons, null, 'report export must not contain stale SOCRATES comparison');
      };

      // Case 1: Same-object comparison after successful comparison
      getOrCreate('selectA').value = '1001';
      getOrCreate('selectB').value = '1001';
      getOrCreate('computeCaBtn').dispatch('click');
      assertCleanCleared(/distinct objects/i);

      // Re-run valid comparison
      getOrCreate('selectA').value = '1001';
      getOrCreate('selectB').value = '1002';
      getOrCreate('computeCaBtn').dispatch('click');
      assert.equal(getOrCreate('sepCard').hidden, false);

      // Case 2: Failed closestApproach exception after successful comparison
      closestBehavior = 'throw';
      getOrCreate('computeCaBtn').dispatch('click');
      assertCleanCleared(/Simulated propagation failure/i);

      // Re-run valid comparison
      closestBehavior = 'ok';
      getOrCreate('computeCaBtn').dispatch('click');
      assert.equal(getOrCreate('sepCard').hidden, false);

      // Case 3: Incomplete/NaN closestApproach result
      closestBehavior = 'invalid';
      getOrCreate('computeCaBtn').dispatch('click');
      assertCleanCleared(/incomplete or invalid/i);

      // Re-run valid comparison
      closestBehavior = 'ok';
      getOrCreate('computeCaBtn').dispatch('click');
      assert.equal(getOrCreate('sepCard').hidden, false);

      // Case 4: Missing object ID in SOCRATES Compare button click
      const socRows = getOrCreate('socratesList').children;
      const missingIdBtn = socRows[0].children[1].children[2];
      missingIdBtn.dispatch('click');
      assertCleanCleared(/99999/);

      // Re-run valid comparison
      getOrCreate('selectA').value = '1001';
      getOrCreate('selectB').value = '1002';
      getOrCreate('computeCaBtn').dispatch('click');
      assert.equal(getOrCreate('sepCard').hidden, false);

      // Case 5: Empty SAT1 ID in SOCRATES Compare button click
      const emptyIdBtn = socRows[1].children[1].children[2];
      emptyIdBtn.dispatch('click');
      assertCleanCleared(/SAT1 \(missing ID\)/);
    } finally {
      globalThis.document = origDoc;
      globalThis.window = origWin;
      globalThis.requestAnimationFrame = origRaf;
      globalThis.performance = origPerf;
      delete globalThis.__taTestState;
    }
  });

  test('Trajectory Lab validates custom orbital elements before mutating baseline and blocks NaN/Infinity', async () => {
    const elements = new Map();
    const getOrCreate = (id) => {
      if (!elements.has(id)) elements.set(id, createMockEl(id));
      return elements.get(id);
    };
    const defaults = {
      dvRange: '100',
      dvDir: 'prograde',
      elAlt: '550',
      elInc: '53.2',
      elRaan: '35',
      elEcc: '0.005',
      fragCount: '32',
      fragSpread: '140',
      compScenario: '5yr',
      compBand: '550'
    };
    for (const [k, v] of Object.entries(defaults)) getOrCreate(k).value = v;

    let reportCaptured = null;
    globalThis.__labTestState = {
      onReport: (p) => { reportCaptured = p; }
    };

    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origRaf = globalThis.requestAnimationFrame;
    const origPerf = globalThis.performance;

    globalThis.document = {
      getElementById: (id) => getOrCreate(id),
      querySelectorAll: () => [],
      createElement: (tag) => createMockEl(`dyn-${tag}`, tag)
    };
    globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.performance = { now: () => 100 };

    const vendorSatUrl = pathToFileURL(path.resolve('orbital-debris-site/assets/vendor/satellite.es.js')).href;
    const labStubHook = `
      export async function resolve(specifier, context, nextResolve) {
        if (specifier === 'satellite.js') {
          return { url: ${JSON.stringify(vendorSatUrl)}, shortCircuit: true };
        }
        if (specifier === 'three') {
          return { url: 'data:text/javascript,' + encodeURIComponent(\`
            export class Group { constructor() { this.children = []; } add(c) { this.children.push(c); } remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); } }
            export class SphereGeometry { dispose() {} }
            export class MeshBasicMaterial { dispose() {} }
            export class Mesh { constructor() { this.position = { copy() {} }; } }
          \`), shortCircuit: true };
        }
        if (specifier === './orbital-scene.js' && context.parentURL.includes('trajectory-lab.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent(\`
            export function createOrbitalScene() {
              return {
                camera: { position: { set() {} } },
                root: { add() {}, remove() {} },
                resetCamera() {},
                playEntryFlight() {},
                addDashedOrbitLine() {},
                addOrbitLine() {},
                addOrbitalPlane() {},
                addMarker: () => ({ position: { copy() {} } }),
                toSceneVector: (v) => v,
                render() {}
              };
            }
          \`), shortCircuit: true };
        }
        if (specifier === './ai-analyst.js' && context.parentURL.includes('trajectory-lab.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent('export function mountAiAnalyst() { return { setMode() {} }; }'), shortCircuit: true };
        }
        if (specifier === './orbital-transitions.js' && context.parentURL.includes('trajectory-lab.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent('export function initOrbitalTransitions() {}'), shortCircuit: true };
        }
        if (specifier === './report-export.js' && context.parentURL.includes('trajectory-lab.js')) {
          return { url: 'data:text/javascript,' + encodeURIComponent('export function openReportPreview(p) { globalThis.__labTestState.onReport(p); }'), shortCircuit: true };
        }
        return nextResolve(specifier, context);
      }
    `;
    register(`data:text/javascript;base64,${Buffer.from(labStubHook).toString('base64')}`);

    try {
      const labUrl = pathToFileURL(path.resolve('orbital-debris-site/assets/js/trajectory-lab.js')).href;
      await import(`${labUrl}?t=phase1-test`);

      const getBaselineSnapshot = () => {
        reportCaptured = null;
        getOrCreate('labExportReportBtn').dispatch('click');
        return reportCaptured;
      };

      const initialReport = getBaselineSnapshot();
      const initialAltParam = initialReport.parameters.find((p) => p.label === 'Baseline Mean Altitude').value;
      assert.equal(initialAltParam, '550.0 km');
      assert.ok(!JSON.stringify(initialReport).match(/NaN|Infinity/));

      // Case 1: Low altitude + high eccentricity (250 km, e = 0.65 -> Pe = -4058.3 km)
      getOrCreate('elAlt').value = '250';
      getOrCreate('elEcc').value = '0.65';
      getOrCreate('applyElementsBtn').dispatch('click');
      assert.match(getOrCreate('elementsNote').textContent, /intersects Earth|preserved/i);
      assert.equal(getOrCreate('elementsNote').hidden, false);
      const afterSubOrb = getBaselineSnapshot();
      assert.equal(afterSubOrb.parameters.find((p) => p.label === 'Baseline Mean Altitude').value, '550.0 km', 'baseline must remain unchanged');
      assert.ok(!JSON.stringify(afterSubOrb).match(/NaN|Infinity/), 'no NaN/Infinity allowed');
      assert.ok(!getOrCreate('metricPeriod').textContent.match(/NaN|Infinity/));

      // Case 2: Non-finite inputs (NaN / Infinity / blank)
      for (const badVal of ['NaN', 'Infinity', '']) {
        getOrCreate('elAlt').value = badVal;
        getOrCreate('elEcc').value = '0.005';
        getOrCreate('applyElementsBtn').dispatch('click');
        assert.match(getOrCreate('elementsNote').textContent, /finite/i);
        const snap = getBaselineSnapshot();
        assert.equal(snap.parameters.find((p) => p.label === 'Baseline Mean Altitude').value, '550.0 km');
        assert.ok(!JSON.stringify(snap).match(/NaN|Infinity/));
      }

      // Case 3: Eccentricity < 0 and >= 1
      for (const badEcc of ['-0.1', '1.0', '1.2']) {
        getOrCreate('elAlt').value = '800';
        getOrCreate('elEcc').value = badEcc;
        getOrCreate('applyElementsBtn').dispatch('click');
        assert.match(getOrCreate('elementsNote').textContent, /0 ≤ e < 1/i);
        const snap = getBaselineSnapshot();
        assert.equal(snap.parameters.find((p) => p.label === 'Baseline Mean Altitude').value, '550.0 km');
      }

      // Case 4: Valid maneuver AFTER rejected inputs succeeds cleanly on preserved 550 km baseline
      getOrCreate('dvRange').value = '120';
      getOrCreate('dvDir').value = 'prograde';
      getOrCreate('runManeuverBtn').dispatch('click');
      assert.match(getOrCreate('maneuverNote').textContent, /Applied 120 m\/s Prograde/i);
      const afterValidBurn = getBaselineSnapshot();
      assert.equal(afterValidBurn.parameters.find((p) => p.label === 'Baseline Mean Altitude').value, '550.0 km');
      assert.ok(!JSON.stringify(afterValidBurn).match(/NaN|Infinity/));
    } finally {
      globalThis.document = origDoc;
      globalThis.window = origWin;
      globalThis.requestAnimationFrame = origRaf;
      globalThis.performance = origPerf;
      delete globalThis.__labTestState;
    }
  });
});
