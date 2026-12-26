import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const keeptrack = require('../server/keeptrack.js');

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
    if (context.parentURL && context.parentURL.includes('trajectory-lab.js?t=phase2')) {
      if (specifier === './orbital-scene.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function createOrbitalScene() {
              const root = {
                add() {}, remove() {}, children: []
              };
              return {
                root,
                camera: { position: { set() {} } },
                resetCamera() {},
                playEntryFlight() {},
                addDashedOrbitLine() {},
                addOrbitLine() {},
                addOrbitalPlane() {},
                addMarker() { return { position: { copy() {} } }; },
                toSceneVector(v) { return v; },
                render(date) { globalThis.__tl2State.renderedDates.push(date); }
              };
            }
          \`),
          shortCircuit: true
        };
      }
      if (specifier === './ai-analyst.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function mountAiAnalyst() { return { setMode() {} }; }
          \`),
          shortCircuit: true
        };
      }
      if (specifier === './orbital-transitions.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function initOrbitalTransitions() {}
          \`),
          shortCircuit: true
        };
      }
      if (specifier === './report-export.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function openReportPreview() {}
          \`),
          shortCircuit: true
        };
      }
    }
    if (context.parentURL && context.parentURL.includes('traffic-analysis.js?t=phase2')) {
      if (specifier === './orbital-core.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export const loadFullCatalogue = async () => ({
              source: 'keeptrack',
              format: 'KeepTrack',
              cacheHit: false,
              fetchedAt: new Date('2026-12-24T12:00:00Z'),
              objects: globalThis.__ta2State.objects
            });
            export const loadSocrates = async () => globalThis.__ta2State.loadSocrates();
            export const closestApproach = (a, b, start) => ({
              closest: { separationKm: 5.0, relativeVelocityKmS: 10.0, date: start, stateA: { position: { x: 6900, y: 0, z: 0 } }, stateB: { position: { x: 6905, y: 0, z: 0 } } },
              series: [
                { date: start, separationKm: 5.0, relativeVelocityKmS: 10.0, stateA: { position: { x: 6900, y: 0, z: 0 } }, stateB: { position: { x: 6905, y: 0, z: 0 } } }
              ],
              searchMeta: { sampleCount: 2, searchResolutionSeconds: 60, candidatesFound: 1, candidatesRefined: 1, propagationFailures: 0 }
            });
            export const propagateObject = () => ({ position: { x: 6900, y: 0, z: 0 }, velocity: { x: 0, y: 7.5, z: 0 } });
            export const getLocalTimeZone = () => 'UTC';
            export const getTimeDisplayMode = () => 'utc';
            export const setTimeDisplayMode = (m) => m;
            export const formatDisplayDateTime = (d) => { const dt = new Date(d); return Number.isFinite(dt.getTime()) ? dt.toISOString() : 'Invalid timestamp'; };
            export const formatDisplayTimeOnly = (d) => { const dt = new Date(d); return Number.isFinite(dt.getTime()) ? dt.toISOString().slice(11, 19) : '—'; };
            export const toDateTimeLocalInputValue = () => '2026-12-24T12:00';
            export const parseUserDateTimeInput = (v) => new Date(v);
            export const formatElementAge = () => ({ text: '1h old', days: 0.04, stale: false });
          \`),
          shortCircuit: true
        };
      }
      if (specifier === './orbital-scene.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function createOrbitalScene() {
              const root = { children: [], add() {}, remove() {}, clone() { return {}; } };
              return { root, camera: { position: { set() {} } }, resetCamera() {}, playEntryFlight() {}, addOrbitLine() {}, addMarker() { return { position: { copy() {} } }; }, toSceneVector(v) { return v; }, render() {} };
            }
          \`),
          shortCircuit: true
        };
      }
      if (specifier === './ai-analyst.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function mountAiAnalyst(_el, cfg) { globalThis.__ta2State.getContext = cfg.getContext; return { setMode() {} }; }
          \`),
          shortCircuit: true
        };
      }
      if (specifier === './orbital-transitions.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function initOrbitalTransitions() {}
          \`),
          shortCircuit: true
        };
      }
      if (specifier === './report-export.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(\`
            export function openReportPreview() {}
          \`),
          shortCircuit: true
        };
      }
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

// Independent reference check for Keplerian perifocal->ECI (does not call orbital-core)
function independentReferenceState(a, e, inc, raan, argp, M, mu = 398600.4418) {
  let lo = 0;
  let hi = 2 * Math.PI;
  const Mn = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  for (let k = 0; k < 100; k += 1) {
    const mid = 0.5 * (lo + hi);
    if (mid - e * Math.sin(mid) < Mn) lo = mid;
    else hi = mid;
  }
  const E = 0.5 * (lo + hi);
  const n = Math.sqrt(mu / (a ** 3));
  const denom = 1 - e * Math.cos(E);
  const sqrtOneMinusE2 = Math.sqrt(1 - e * e);
  const px = a * (Math.cos(E) - e);
  const py = a * sqrtOneMinusE2 * Math.sin(E);
  const vx = -a * n * Math.sin(E) / denom;
  const vy = a * n * sqrtOneMinusE2 * Math.cos(E) / denom;
  const cO = Math.cos(raan), sO = Math.sin(raan);
  const cI = Math.cos(inc), sI = Math.sin(inc);
  const cW = Math.cos(argp), sW = Math.sin(argp);
  const rot = (x, y) => ({
    x: (cO * cW - sO * sW * cI) * x + (-cO * sW - sO * cW * cI) * y,
    y: (sO * cW + cO * sW * cI) * x + (-sO * sW + cO * cW * cI) * y,
    z: sW * sI * x + cW * sI * y
  });
  return { position: rot(px, py), velocity: rot(vx, vy) };
}

function createMockEl(id, tag = 'div') {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const node = {
    id,
    tagName: tag.toUpperCase(),
    value: '',
    textContent: '',
    hidden: false,
    disabled: false,
    clientWidth: 320,
    clientHeight: 180,
    dataset: {},
    style: {},
    children: [],
    get options() { return node.children; },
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
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); },
    append(...items) { node.children.push(...items); },
    appendChild(item) { node.children.push(item); return item; },
    prepend(...items) { node.children.unshift(...items); },
    replaceChildren(...items) { node.children = [...items]; },
    showModal() {},
    close() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 180 }),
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

describe('Phase 2A: Equatorial & near-equatorial orbital element conversion', () => {
  const epoch = new Date('2026-12-24T00:00:00Z');
  // Tolerance justified by double precision (1e-15) amplified by near-equatorial sin(i) ~ 1e-10
  // yielding <= 1e-5 km (1 cm) position error and <= 1e-8 km/s velocity error across all regimes.
  const cases = [
    { name: 'Exact 0° eccentric equatorial (audit repro)', a: 10000, e: 0.2, i: 0, raan: 0, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Exact 0° eccentric equatorial (nonzero input RAAN)', a: 12000, e: 0.35, i: 0, raan: 0.9, argp: 1.7, meanAnomaly: 2.3 },
    { name: 'Exact 180° eccentric equatorial (retrograde)', a: 10000, e: 0.2, i: Math.PI, raan: 0.4, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Near-zero inclination (1e-12 rad)', a: 10000, e: 0.2, i: 1e-12, raan: 0.8, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Near-zero inclination (1e-9 rad)', a: 10000, e: 0.2, i: 1e-9, raan: 0.8, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Near-zero inclination (1e-5 rad)', a: 10000, e: 0.2, i: 1e-5, raan: 0.8, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Near-180° inclination (pi - 1e-12 rad)', a: 10000, e: 0.2, i: Math.PI - 1e-12, raan: 0.5, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Near-180° inclination (pi - 1e-9 rad)', a: 10000, e: 0.2, i: Math.PI - 1e-9, raan: 0.5, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Near-180° inclination (pi - 1e-5 rad)', a: 10000, e: 0.2, i: Math.PI - 1e-5, raan: 0.5, argp: 1.1, meanAnomaly: 0.7 },
    { name: 'Circular equatorial prograde (0°)', a: 42164, e: 0, i: 0, raan: 0, argp: 0, meanAnomaly: 2.15 },
    { name: 'Circular equatorial retrograde (180°)', a: 42164, e: 0, i: Math.PI, raan: 0.3, argp: 0.8, meanAnomaly: 4.1 },
    { name: 'Ordinary inclined eccentric orbit', a: 9000, e: 0.15, i: 51.64 * core.DEG, raan: 247.4 * core.DEG, argp: 130.5 * core.DEG, meanAnomaly: 3.1 }
  ];

  for (const tc of cases) {
    test(tc.name, () => {
      const refState = independentReferenceState(tc.a, tc.e, tc.i, tc.raan, tc.argp, tc.meanAnomaly);
      const s0 = core.propagateKepler(tc, epoch, epoch);
      assert.ok(s0, 'initial propagation returned null');
      const refPosDiff = core.stateDistanceKm(s0.position, refState.position);
      assert.ok(refPosDiff < 1e-7, `independent reference pos mismatch: ${refPosDiff} km`);

      const recovered = core.stateToElements(s0);
      assert.ok(Object.values(recovered).every(Number.isFinite), `non-finite element: ${JSON.stringify(recovered)}`);
      const s1 = core.propagateKepler(recovered, epoch, epoch);
      assert.ok(s1, 'reconstructed propagation returned null');

      const posErr = core.stateDistanceKm(s0.position, s1.position);
      const velErr = Math.hypot(
        s0.velocity.x - s1.velocity.x,
        s0.velocity.y - s1.velocity.y,
        s0.velocity.z - s1.velocity.z
      );
      assert.ok(posErr < 1e-5, `pos error too large: ${posErr} km`);
      assert.ok(velErr < 1e-8, `vel error too large: ${velErr} km/s`);
    });
  }
});

describe('Phase 2F: Safeguarded high-eccentricity Kepler solver', () => {
  test('converges accurately across circular, low, moderate, and extreme eccentricities', () => {
    const eccs = [0, 0.001, 0.05, 0.4, 0.75, 0.9, 0.99, 0.999, 0.9999];
    const ms = [0, 1e-6, 1e-4, 0.01, 0.5, Math.PI, 2 * Math.PI - 0.01, 2 * Math.PI - 1e-6, -0.01, 10 * Math.PI + 0.01];
    for (const e of eccs) {
      for (const M of ms) {
        const res = core.solveEllipticKepler(M, e);
        assert.equal(res.converged, true, `failed for e=${e}, M=${M}: ${res.reason}`);
        assert.ok(Number.isFinite(res.eccentricAnomaly));
        const Mn = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const independentRes = (res.eccentricAnomaly - e * Math.sin(res.eccentricAnomaly)) - Mn;
        assert.ok(Math.abs(independentRes) < 1e-11, `residual ${independentRes} for e=${e}, M=${M}`);
      }
    }
  });

  test('audit repro e=0.999, M=0.01 matches independent bisection reference and propagateKepler stays physical', () => {
    const res = core.solveEllipticKepler(0.01, 0.999);
    assert.equal(res.converged, true);
    assert.ok(Math.abs(res.residual) < 1e-12);
    // Independent bisection reference
    let lo = 0, hi = Math.PI;
    for (let k = 0; k < 100; k += 1) {
      const mid = 0.5 * (lo + hi);
      if (mid - 0.999 * Math.sin(mid) < 0.01) lo = mid;
      else hi = mid;
    }
    const Eref = 0.5 * (lo + hi);
    assert.ok(Math.abs(res.eccentricAnomaly - Eref) < 1e-11);

    const state = core.propagateKepler(
      { a: 7000000, e: 0.999, i: 0.5, raan: 0.3, argp: 0.2, meanAnomaly: 0.01 },
      new Date('2026-12-24T00:00:00Z'),
      new Date('2026-12-24T00:00:00Z')
    );
    assert.ok(state);
    const rMag = core.vectorMagnitude(state.position);
    const vMag = core.vectorMagnitude(state.velocity);
    // Check vis-viva energy equation independently
    const eps = 0.5 * vMag * vMag - core.EARTH_MU_KM3_S2 / rMag;
    const expectedEps = -core.EARTH_MU_KM3_S2 / (2 * 7000000);
    assert.ok(Math.abs(eps - expectedEps) / Math.abs(expectedEps) < 1e-11);
  });

  test('rejects invalid/non-finite inputs and reports non-convergence explicitly', () => {
    for (const [M, e] of [[0.1, -0.1], [0.1, 1.0], [0.1, 1.5], [NaN, 0.2], [0.1, NaN], [Infinity, 0.2], [0.1, Infinity]]) {
      const res = core.solveEllipticKepler(M, e);
      assert.equal(res.converged, false);
      assert.ok(Number.isNaN(res.eccentricAnomaly));
    }
    const capped = core.solveEllipticKepler(0.01, 0.999, { maxIterations: 1, tol: 1e-15 });
    assert.equal(capped.converged, false);
    assert.equal(capped.reason, 'max-iterations-exceeded');
    assert.ok(Number.isNaN(capped.eccentricAnomaly));
  });
});

describe('Phase 2B: Trajectory Lab animation clock integrity', () => {
  test('never produces NaN/Infinity across load, play, pause, resume, scrub, tab switch, and bad timestamps', async () => {
    const elements = new Map();
    const getOrCreate = (id) => {
      if (!elements.has(id)) elements.set(id, createMockEl(id));
      return elements.get(id);
    };
    const defaults = {
      dvRange: '100', dvDir: 'prograde',
      elAlt: '550', elInc: '53.2', elRaan: '35', elEcc: '0.005',
      fragCount: '32', fragSpread: '140',
      compScenario: '5yr', compBand: '550',
      labScrub: '0'
    };
    for (const [k, v] of Object.entries(defaults)) getOrCreate(k).value = v;

    let pendingRaf = null;
    const docListeners = new Map();
    globalThis.__tl2State = { renderedDates: [] };

    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origRaf = globalThis.requestAnimationFrame;
    const origPerf = globalThis.performance;

    globalThis.document = {
      getElementById: (id) => getOrCreate(id),
      querySelectorAll: () => [],
      createElement: (tag) => createMockEl(`dyn-${tag}`, tag),
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      }
    };
    globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
    globalThis.requestAnimationFrame = (fn) => { pendingRaf = fn; return 1; };
    globalThis.performance = { now: () => 1000 };

    try {
      await import(
        pathToFileURL(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/trajectory-lab.js')).href + '?t=phase2'
      );
      assert.equal(typeof pendingRaf, 'function', 'animation frame callback must be scheduled');
      assert.equal(getOrCreate('labTimeOut').textContent, '+0 min');
      assert.ok(globalThis.__tl2State.renderedDates.length >= 1, 'initial render must happen');

      const assertClean = (stage) => {
        const txt = getOrCreate('labTimeOut').textContent;
        const val = Number(getOrCreate('labScrub').value);
        assert.ok(!/NaN|Infinity/.test(txt), `${stage}: bad readout "${txt}"`);
        assert.ok(Number.isFinite(val), `${stage}: bad scrub value ${getOrCreate('labScrub').value}`);
        const lastDate = globalThis.__tl2State.renderedDates.at(-1);
        assert.ok(lastDate instanceof Date && Number.isFinite(lastDate.getTime()), `${stage}: bad render date`);
      };

      assertClean('initial load');
      // Guard against accidental undefined/NaN timestamps
      pendingRaf(undefined);
      assertClean('undefined timestamp');
      pendingRaf(NaN);
      assertClean('NaN timestamp');

      // Normal play frames (16ms, 50ms)
      pendingRaf(1000);
      pendingRaf(1050);
      assertClean('playing');
      assert.ok(Number(getOrCreate('labTimeOut').textContent.replace(/[^\d.]/g, '')) >= 0);

      // Pause & resume without time jump
      getOrCreate('labPlayBtn').dispatch('click');
      const pausedText = getOrCreate('labTimeOut').textContent;
      pendingRaf(50000);
      assert.equal(getOrCreate('labTimeOut').textContent, pausedText, 'paused clock must not advance');
      getOrCreate('labPlayBtn').dispatch('click');
      pendingRaf(60000);
      assert.equal(getOrCreate('labTimeOut').textContent, pausedText, 'first resumed frame must not jump');
      pendingRaf(60050);
      assertClean('after resume');

      // Scrub forward, backward, and invalid value
      getOrCreate('labScrub').value = '90';
      getOrCreate('labScrub').dispatch('input', { target: { value: '90' } });
      assert.equal(getOrCreate('labTimeOut').textContent, '+90 min');
      getOrCreate('labScrub').value = '15';
      getOrCreate('labScrub').dispatch('input', { target: { value: '15' } });
      assert.equal(getOrCreate('labTimeOut').textContent, '+15 min');
      getOrCreate('labScrub').dispatch('input', { target: { value: 'NaN' } });
      assert.equal(getOrCreate('labTimeOut').textContent, '+15 min');

      // Tab suspension / return
      (docListeners.get('visibilitychange') || []).forEach((fn) => fn());
      pendingRaf(120000);
      assert.equal(getOrCreate('labTimeOut').textContent, '+15 min', 'tab resume must not jump');
      pendingRaf(120050);
      assertClean('after tab return');

      // Repeated pause/resume cycles
      for (let i = 0; i < 5; i += 1) {
        getOrCreate('labPlayBtn').dispatch('click');
        pendingRaf(130000 + i * 1000);
        assertClean(`cycle-${i}-toggle`);
      }
    } finally {
      globalThis.document = origDoc;
      globalThis.window = origWin;
      globalThis.requestAnimationFrame = origRaf;
      globalThis.performance = origPerf;
      delete globalThis.__tl2State;
    }
  });
});

describe('Phase 2C: Traffic Analysis historical vs upcoming conjunction KPI', () => {
  test('separates upcoming, historical, exact-now, invalid TCA, missing range, empty, and unavailable feeds', async () => {
    const fixedNowMs = Date.parse('2026-12-24T12:00:00Z');
    const origNow = Date.now;
    Date.now = () => fixedNowMs;

    const elements = new Map();
    const getOrCreate = (id) => {
      if (!elements.has(id)) elements.set(id, createMockEl(id));
      return elements.get(id);
    };
    getOrCreate('caHours').value = '6';
    getOrCreate('caStart').value = '2026-12-24T12:00';

    const sampleEvents = [
      { ID: 1, SAT1: '1001', SAT2: '1002', TOCA: '2026-12-24T10:00:00Z', MIN_RNG: 1.5, REL_SPEED: 10 }, // past close
      { ID: 2, SAT1: '1001', SAT2: '1002', TOCA: '2026-12-24T12:00:00Z', MIN_RNG: 3.0, REL_SPEED: 10 }, // exact now close (upcoming)
      { ID: 3, SAT1: '1001', SAT2: '1002', TOCA: '2026-12-24T15:00:00Z', MIN_RNG: 8.5, REL_SPEED: 10 }, // future close (upcoming)
      { ID: 4, SAT1: '1001', SAT2: '1002', TOCA: '2026-12-24T16:00:00Z', MIN_RNG: 12.0, REL_SPEED: 10 }, // future far
      { ID: 5, SAT1: '1001', SAT2: '1002', TOCA: '', MIN_RNG: 0.5, REL_SPEED: 10 }, // missing TCA close (must NOT count upcoming)
      { ID: 6, SAT1: '1001', SAT2: '1002', TOCA: 'not-a-date', MIN_RNG: 0.8, REL_SPEED: 10 }, // invalid TCA close (must NOT count upcoming)
      { ID: 7, SAT1: '1001', SAT2: '1002', TOCA: '2026-12-24T18:00:00Z', MIN_RNG: '', REL_SPEED: 10 } // blank range (must NOT coerce to 0)
    ];

    let socResponse = { source: 'keeptrack-socrates', events: sampleEvents };
    globalThis.__ta2State = {
      objects: [
        { id: '1001', name: 'SAT A', objectType: 'PAYLOAD', regime: 'LEO', constellation: 'Other', status: 'Operational', epoch: new Date(fixedNowMs), meanElements: { meanAltKm: 550, inclinationDeg: 53, eccentricity: 0.001 } },
        { id: '1002', name: 'SAT B', objectType: 'DEBRIS', regime: 'LEO', constellation: 'Other', status: 'Inactive', epoch: new Date(fixedNowMs), meanElements: { meanAltKm: 552, inclinationDeg: 53, eccentricity: 0.001 } }
      ],
      loadSocrates: async () => socResponse,
      getContext: null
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
    globalThis.window = { location: { search: '' }, devicePixelRatio: 1, addEventListener() {} };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.performance = { now: () => 100 };

    try {
      await import(
        pathToFileURL(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/traffic-analysis.js')).href + '?t=phase2'
      );
      await new Promise((r) => setTimeout(r, 30));

      // Only ID 2 (exact now, 3.0 km) and ID 3 (future, 8.5 km) are upcoming <10 km
      assert.equal(getOrCreate('kpiClose').textContent, '2');
      assert.match(getOrCreate('kpiCloseBreakdown').textContent, /1 historical/i);
      assert.match(getOrCreate('kpiCloseBreakdown').textContent, /2 invalid TCA/i);
      // Historical records remain available in the modal table (all 7 rows)
      assert.equal(getOrCreate('socModalBody').children.length, 7);
      const ctx = globalThis.__ta2State.getContext();
      assert.equal(ctx.socratesBreakdown.upcoming, 4);
      assert.equal(ctx.socratesBreakdown.upcomingClose, 2);
      assert.equal(ctx.socratesBreakdown.historical, 1);
      assert.equal(ctx.socratesBreakdown.historicalClose, 1);
      assert.equal(ctx.socratesBreakdown.invalidTimestamp, 2);
      assert.equal(ctx.socratesBreakdown.invalidTimestampClose, 2);

      // Empty successful feed -> '0'
      socResponse = { source: 'keeptrack-socrates', events: [] };
      getOrCreate('retryFeedBtn').dispatch('click');
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(getOrCreate('kpiClose').textContent, '0');
      assert.equal(getOrCreate('socSourceTag').textContent, 'KeepTrack V4 SOCRATES · 0 events returned');

      // Unavailable feed -> 'Unavailable' (NOT '0')
      socResponse = { source: 'unavailable', events: [], warning: 'Feed offline' };
      getOrCreate('retryFeedBtn').dispatch('click');
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(getOrCreate('kpiClose').textContent, 'Unavailable');
      assert.equal(getOrCreate('socSourceTag').textContent, 'Provider feed unavailable');
    } finally {
      Date.now = origNow;
      globalThis.document = origDoc;
      globalThis.window = origWin;
      globalThis.requestAnimationFrame = origRaf;
      globalThis.performance = origPerf;
      delete globalThis.__ta2State;
    }
  });
});

describe('Phase 2D: 3D Visualiser spacecraft model identification (UME/ISS)', () => {
  test('does not classify UME (08709), ISS DEB, or unrelated ISS-substring names as Space Stations', () => {
    const nonStations = [
      { id: '08709', name: 'UME (ISS)', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '8709', name: 'UME (ISS)', objectType: 'PAYLOAD', constellation: 'Space Stations', regime: 'LEO' },
      { id: '40001', name: 'ISS DEB', objectType: 'DEBRIS', constellation: 'Other', regime: 'LEO' },
      { id: '40002', name: 'ISS DEB', objectType: 'UNKNOWN', constellation: 'Other', regime: 'LEO' },
      { id: '40003', name: 'ISS DEB', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '35932', name: 'SWISSCUBE', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '36797', name: 'AISSAT 1', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '40075', name: 'AISSAT 2', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '59999', name: 'AISSAT 4', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '39370', name: 'MARS ORBITER MISSION', objectType: 'PAYLOAD', constellation: 'Other', regime: 'HEO' },
      { id: '55000', name: 'OUTPOST MISSION 2', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '60001', name: 'ISSUESAT', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '60002', name: 'MISSOURI-1', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' }
    ];
    for (const obj of nonStations) {
      const info = models.classifySpacecraftModel(obj);
      assert.notEqual(info.modelClass, 'station', `misclassified ${obj.name} (${obj.id}) as station`);
    }

    const stations = [
      { id: '25544', name: 'ISS (ZARYA)', objectType: 'PAYLOAD', constellation: 'Space Stations', regime: 'LEO' },
      { id: '25544', name: 'INTERNATIONAL SPACE STATION', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '99991', name: 'INTERNATIONAL SPACE STATION', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '48274', name: 'CSS (TIANHE)', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '53239', name: 'WENTIAN', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' },
      { id: '54216', name: 'MENGTIAN', objectType: 'PAYLOAD', constellation: 'Other', regime: 'LEO' }
    ];
    for (const obj of stations) {
      const info = models.classifySpacecraftModel(obj);
      assert.equal(info.modelClass, 'station', `failed to classify ${obj.name} (${obj.id}) as station`);
    }
  });
});

describe('Phase 2E: Catalogue ingestion validation before deduplication', () => {
  const VALID_TLE1 = '1 25544U 98067A   26100.50000000  .00016717  00000-0  29795-3 0  9990';
  const VALID_TLE2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49815350445672';
  const SUBORBITAL_TLE2 = '2 25544  51.6416 247.4627 1000000 130.5360 325.0288 15.49815350445672';

  test('retains valid record when preceded by invalid record with the same ID and keeps accounting reconciled', () => {
    const records = [
      // 1. Invalid TLE followed by valid TLE for 25544
      { noradCatId: '25544', name: 'ISS BAD', type: 1, tle1: VALID_TLE1, tle2: SUBORBITAL_TLE2 },
      { noradCatId: '25544', name: 'ISS GOOD', type: 1, tle1: VALID_TLE1, tle2: VALID_TLE2 },
      // 2. Valid record followed by invalid duplicate for 30001
      {
        noradCatId: '30001', name: 'OMM FIRST VALID', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 15.0, ECCENTRICITY: 0.001, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      {
        noradCatId: '30001', name: 'OMM SECOND INVALID', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 15.0, ECCENTRICITY: 1.5, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      // 3. Two valid records with same ID 30002 (first retained, second duplicate)
      {
        noradCatId: '30002', name: 'DUP VALID 1', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 15.0, ECCENTRICITY: 0.002, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      {
        noradCatId: '30002', name: 'DUP VALID 2', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 15.0, ECCENTRICITY: 0.003, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      // 4. Multiple invalid records with same ID 30003
      {
        noradCatId: '30003', name: 'INV 1', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 15.0, ECCENTRICITY: -0.1, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      {
        noradCatId: '30003', name: 'INV 2', type: 1, EPOCH: 'bad-epoch',
        MEAN_MOTION: 15.0, ECCENTRICITY: 0.001, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      // 5. Missing ID (must not collide in dedup set)
      {
        name: 'NO ID 1', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 15.0, ECCENTRICITY: 0.001, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      {
        name: 'NO ID 2', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 15.0, ECCENTRICITY: 0.001, INCLINATION: 53.0, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      },
      // 6. Invalid TLE followed by valid OMM for same ID 30004 (source recovery)
      { noradCatId: '30004', name: 'BAD TLE', type: 1, tle1: VALID_TLE1, tle2: SUBORBITAL_TLE2 },
      {
        noradCatId: '30004', name: 'GOOD OMM', type: 1, EPOCH: '2026-12-24T00:00:00Z',
        MEAN_MOTION: 14.8, ECCENTRICITY: 0.001, INCLINATION: 51.6, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30
      }
    ];

    const { classified, accounting } = keeptrack.normalizeKeepTrackRecords(records, new Map());
    const ids = classified.map((o) => o.id);
    assert.deepEqual(ids, ['25544', '30001', '30002', '30004']);
    assert.equal(classified.find((o) => o.id === '25544').name, 'ISS GOOD');
    assert.equal(classified.find((o) => o.id === '30001').name, 'OMM FIRST VALID');
    assert.equal(classified.find((o) => o.id === '30002').name, 'DUP VALID 1');
    assert.equal(classified.find((o) => o.id === '30004').name, 'GOOD OMM');

    assert.equal(accounting.rawReturned, 12);
    assert.equal(accounting.usableElements, 4);
    assert.equal(accounting.tleRecords, 1);
    assert.equal(accounting.ommRecords, 3);
    assert.equal(accounting.duplicatesRemoved, 2);
    assert.equal(accounting.missingIdCount, 2);
    assert.equal(accounting.invalidElementsCount, 4);
    assert.equal(accounting.missingOrInvalidElements, 6);
    assert.equal(
      accounting.usableElements + accounting.missingOrInvalidElements + accounting.duplicatesRemoved,
      accounting.rawReturned
    );
  });

  test('parseCelesTrakTleFallback retains valid TLE after invalid TLE with same ID', () => {
    const text = [
      'BAD FIRST',
      VALID_TLE1,
      SUBORBITAL_TLE2,
      'GOOD SECOND',
      VALID_TLE1,
      VALID_TLE2
    ].join('\n');
    const res = keeptrack.parseCelesTrakTleFallback(text);
    assert.equal(res.classified.length, 1);
    assert.equal(res.classified[0].name, 'GOOD SECOND');
    assert.equal(res.accounting.rawReturned, 2);
    assert.equal(res.accounting.usableElements, 1);
    assert.equal(res.accounting.invalidElementsCount, 1);
    assert.equal(res.accounting.duplicatesRemoved, 0);
  });
});
