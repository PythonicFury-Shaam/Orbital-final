import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const keeptrack = require('../server/keeptrack.js');
const classify = require('../server/classify.js');

import {
  classifyDataFreshness,
  resolveObservatoryStatus,
  fmtPctOf
} from '../orbital-debris-site/assets/js/observatory-status.js';
import { computeVisualiserCounters } from '../orbital-debris-site/assets/js/visualiser-counters.js';
import { computePayloadStatusBreakdown } from '../orbital-debris-site/assets/js/traffic-integrity.js';

const readText = (relPath) => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

function extractFunctionSource(source, fnName) {
  const start = source.indexOf(`function ${fnName}(`);
  assert.ok(start >= 0, `Could not find function ${fnName}`);
  let parenDepth = 0;
  let bodyStart = -1;
  for (let i = start + `function ${fnName}`.length; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth -= 1;
    else if (ch === '{' && parenDepth === 0) {
      bodyStart = i;
      break;
    }
  }
  assert.ok(bodyStart >= 0, `Could not find body start for ${fnName}`);
  let braceDepth = 0;
  for (let i = bodyStart; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') {
      braceDepth -= 1;
      if (braceDepth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Unclosed function body for ${fnName}`);
}

describe('Phase 4.1.1 A1 (M7): Fallback object & status classification', () => {
  test('fallback TLE with no status is classified as Unknown (never Operational)', () => {
    const tle = [
      'EXAMPLE SAT 1',
      '1 90001U 24001A   26358.50000000  .00001000  00000-0  10000-4 0  9991',
      '2 90001  51.6400 100.0000 0005000  45.0000 315.0000 15.49000000000010'
    ].join('\n');
    const { classified } = keeptrack.parseCelesTrakTleFallback(tle);
    assert.equal(classified.length, 1);
    assert.equal(classified[0].objectType, 'UNKNOWN');
    assert.equal(classified[0].status, 'Unknown');
    assert.notEqual(classified[0].status, 'Operational');
    assert.equal(classified[0].objectTypeSource, 'unavailable');
    assert.equal(classified[0].statusSource, 'unavailable');
  });

  test('fallback rocket body and debris are classified accurately and not as Operational PAYLOAD', () => {
    const tle = [
      'FALCON 9 R/B',
      '1 90002U 24002B   26358.50000000  .00001000  00000-0  10000-4 0  9992',
      '2 90002  53.0000 100.0000 0005000  45.0000 315.0000 15.10000000000010',
      'COSMOS 1408 DEB',
      '1 90003U 82092AB  26358.50000000  .00002000  00000-0  20000-4 0  9993',
      '2 90003  82.5000 100.0000 0010000  45.0000 315.0000 15.20000000000010',
      'ISS (ZARYA)',
      '1 25544U 98067A   26358.50000000  .00001000  00000-0  10000-4 0  9994',
      '2 25544  51.6400 100.0000 0005000  45.0000 315.0000 15.49000000000010'
    ].join('\n');
    const { classified } = keeptrack.parseCelesTrakTleFallback(tle);
    assert.equal(classified.length, 3);
    const byId = Object.fromEntries(classified.map((r) => [r.id, r]));
    assert.equal(byId['90002'].objectType, 'ROCKET BODY');
    assert.equal(byId['90002'].status, 'Unknown');
    assert.equal(byId['90002'].objectTypeSource, 'inferred-from-name');
    assert.equal(byId['90002'].statusSource, 'unavailable');
    assert.equal(byId['90003'].objectType, 'DEBRIS');
    assert.equal(byId['90003'].status, 'Unknown');
    assert.equal(byId['90003'].objectTypeSource, 'inferred-from-name');
    assert.equal(byId['90003'].statusSource, 'unavailable');
    assert.equal(byId['25544'].objectType, 'UNKNOWN');
    assert.equal(byId['25544'].status, 'Unknown');
    assert.equal(byId['25544'].statusSource, 'unavailable');

    // Direct regression check: missing provider operational status must never convert objectType into Inactive
    assert.equal(classify.classifyStatus('', 'DEBRIS'), 'Unknown');
    assert.equal(classify.classifyStatus('', 'ROCKET BODY'), 'Unknown');
    assert.equal(classify.classifyStatus(null, 'PAYLOAD'), 'Unknown');
    assert.equal(classify.classifyStatus(undefined, 'UNKNOWN'), 'Unknown');
    assert.equal(classify.classifyStatus('+', 'PAYLOAD'), 'Operational');
    assert.equal(classify.classifyStatus('-', 'PAYLOAD'), 'Defunct');
    assert.equal(classify.classifyStatus('P', 'PAYLOAD'), 'Partially Operational');
    assert.equal(classify.classifyStatus('B', 'PAYLOAD'), 'Backup / Standby');
    assert.equal(classify.classifyStatus('S', 'PAYLOAD'), 'Spare');
    assert.equal(classify.classifyStatus('X', 'PAYLOAD'), 'Extended Mission');

    // Payload status accounting reconciles and keeps Unknown distinct from Defunct/Inactive
    const breakdown = computePayloadStatusBreakdown([
      ...classified,
      { objectType: 'PAYLOAD', status: 'Unknown' },
      { objectType: 'PAYLOAD', status: 'Defunct' },
      { objectType: 'PAYLOAD', status: 'Operational' }
    ]);
    assert.equal(breakdown.totalPayloads, 3);
    assert.equal(breakdown.confirmedOperational, 1);
    assert.equal(breakdown.confirmedNonOperational, 1);
    assert.equal(breakdown.uncertainStatus, 1);
  });

  test('normalizeKeepTrackRecords preserves verified provider status code and separates Unknown', () => {
    const records = [
      {
        id: '91001',
        name: 'ACTIVE SAT',
        tle1: '1 91001U 24001A   26358.50000000  .00001000  00000-0  10000-4 0  9991',
        tle2: '2 91001  51.6400 100.0000 0005000  45.0000 315.0000 15.49000000000010',
        type: 'PAYLOAD',
        status: '+'
      },
      {
        id: '91002',
        name: 'NO STATUS SAT',
        tle1: '1 91002U 24002A   26358.50000000  .00001000  00000-0  10000-4 0  9992',
        tle2: '2 91002  51.6400 100.0000 0005000  45.0000 315.0000 15.49000000000010',
        type: 'PAYLOAD'
      }
    ];
    const { classified } = keeptrack.normalizeKeepTrackRecords(records, new Map());
    const byId = Object.fromEntries(classified.map((r) => [r.id, r]));
    assert.equal(byId['91001'].status, 'Operational');
    assert.equal(byId['91002'].status, 'Unknown');
  });
});

describe('Phase 4.1.1 A2 (H2a): Truthful freshness classification', () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const freshIso = '2026-12-25T11:00:00Z';
  const staleIso = '2026-12-20T12:00:00Z';

  test('fresh retrieval + fresh source + unknown elements is NOT unqualified LIVE', () => {
    const f = classifyDataFreshness({
      fetchedAt: freshIso,
      sourceUpdatedAt: freshIso,
      medianTleAgeHours: null,
      staleTleCount: null,
      totalObjects: 1000,
      nowMs
    });
    assert.equal(f.sourceFreshness, 'LIVE');
    assert.equal(f.elementFreshness, 'UNKNOWN');
    assert.equal(f.state, 'UNKNOWN');

    const resolved = resolveObservatoryStatus({
      summary: {
        snapshotId: 'kt-1',
        source: 'keeptrack',
        totalObjects: 1000,
        fetchedAt: freshIso,
        sourceUpdatedAt: freshIso,
        objectTypes: { PAYLOAD: 1000 },
        statuses: { Operational: 1000 },
        sources: { 'space-track': 1000 }
      },
      status: { snapshotId: 'kt-1', source: 'keeptrack', totalObjects: 1000 },
      socrates: { source: 'keeptrack-socrates', events: [] },
      summaryOk: true,
      statusOk: true,
      socratesOk: true,
      nowMs
    });
    assert.equal(resolved.state, 'unknown');
    assert.equal(resolved.label, 'INCOMPLETE FRESHNESS');
    assert.ok(!/LIVE SNAPSHOT/i.test(resolved.label));
  });

  test('fresh retrieval + stale elements is STALE; unknown timestamps is UNKNOWN; fresh source + fresh elements is LIVE', () => {
    const staleEl = classifyDataFreshness({
      fetchedAt: freshIso,
      sourceUpdatedAt: freshIso,
      medianTleAgeHours: 16 * 24,
      staleTleCount: 600,
      totalObjects: 1000,
      nowMs
    });
    assert.equal(staleEl.state, 'STALE');

    const staleSrc = classifyDataFreshness({
      fetchedAt: freshIso,
      sourceUpdatedAt: staleIso,
      medianTleAgeHours: 12,
      staleTleCount: 10,
      totalObjects: 1000,
      nowMs
    });
    assert.equal(staleSrc.state, 'STALE');

    const unknownAll = classifyDataFreshness({ nowMs });
    assert.equal(unknownAll.state, 'UNKNOWN');

    const genuinelyLive = classifyDataFreshness({
      fetchedAt: freshIso,
      sourceUpdatedAt: freshIso,
      medianTleAgeHours: 12,
      staleTleCount: 20,
      totalObjects: 1000,
      nowMs
    });
    assert.equal(genuinelyLive.state, 'LIVE');
  });
});

describe('Phase 4.1.1 A3 (H2b): Snapshot-matched provenance', () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const baseSummary = {
    snapshotId: 'kt-aaa',
    source: 'keeptrack',
    totalObjects: 500,
    fetchedAt: '2026-12-25T11:00:00Z',
    sourceUpdatedAt: null,
    medianTleAgeHours: 10,
    staleTleCount: 5,
    objectTypes: { PAYLOAD: 500 },
    statuses: { Operational: 500 },
    sources: { 'space-track': 500 }
  };

  test('does NOT merge fields when snapshotId differs', () => {
    const resolved = resolveObservatoryStatus({
      summary: baseSummary,
      status: {
        snapshotId: 'kt-bbb',
        source: 'keeptrack',
        totalObjects: 500,
        sourceUpdatedAt: '2026-12-25T11:30:00Z',
        revalidatedAt: '2026-12-25T11:55:00Z'
      },
      socrates: { source: 'keeptrack-socrates', events: [] },
      summaryOk: true,
      statusOk: true,
      socratesOk: true,
      nowMs
    });
    assert.equal(resolved.snapshotsMatched, false);
    assert.equal(resolved.sourceUpdatedAt, null);
    assert.equal(resolved.revalidatedAt, null);
  });

  test('does NOT merge fields when snapshotId is missing', () => {
    const resolved = resolveObservatoryStatus({
      summary: { ...baseSummary, snapshotId: undefined },
      status: {
        source: 'keeptrack',
        totalObjects: 500,
        sourceUpdatedAt: '2026-12-25T11:30:00Z'
      },
      socrates: { source: 'keeptrack-socrates', events: [] },
      summaryOk: true,
      statusOk: true,
      socratesOk: true,
      nowMs
    });
    assert.equal(resolved.snapshotsMatched, false);
    assert.equal(resolved.sourceUpdatedAt, null);
  });

  test('merges secondary endpoint fields only when snapshotId matches exactly', () => {
    const resolved = resolveObservatoryStatus({
      summary: baseSummary,
      status: {
        snapshotId: 'kt-aaa',
        source: 'keeptrack',
        totalObjects: 500,
        sourceUpdatedAt: '2026-12-25T11:30:00Z',
        revalidatedAt: '2026-12-25T11:55:00Z'
      },
      socrates: { source: 'keeptrack-socrates', events: [] },
      summaryOk: true,
      statusOk: true,
      socratesOk: true,
      nowMs
    });
    assert.equal(resolved.snapshotsMatched, true);
    assert.equal(resolved.sourceUpdatedAt, '2026-12-25T11:30:00.000Z');
    assert.equal(resolved.revalidatedAt, '2026-12-25T11:55:00.000Z');
  });
});

describe('Phase 4.1.1 A4 (H2c): Cache revalidation timestamp synchronization', () => {
  test('applyRevalidationToCache updates revalidatedAt on both cache and summary while preserving retrievedAt and sourceUpdatedAt', () => {
    const mockCache = {
      snapshotId: 'kt-123456',
      fetchedAt: '2026-12-25T08:00:00.000Z',
      retrievedAt: '2026-12-25T08:00:00.000Z',
      revalidatedAt: null,
      lastCheckedAt: '2026-12-25T08:00:00.000Z',
      sourceUpdatedAt: '2026-12-25T07:30:00.000Z',
      summary: {
        snapshotId: 'kt-123456',
        fetchedAt: '2026-12-25T08:00:00.000Z',
        retrievedAt: '2026-12-25T08:00:00.000Z',
        revalidatedAt: null,
        sourceUpdatedAt: '2026-12-25T07:30:00.000Z'
      }
    };
    keeptrack.applyRevalidationToCache(mockCache, '2026-12-25T10:15:00.000Z');
    assert.equal(mockCache.revalidatedAt, '2026-12-25T10:15:00.000Z');
    assert.equal(mockCache.summary.revalidatedAt, '2026-12-25T10:15:00.000Z');
    assert.equal(mockCache.lastCheckedAt, '2026-12-25T10:15:00.000Z');
    assert.equal(mockCache.retrievedAt, '2026-12-25T08:00:00.000Z');
    assert.equal(mockCache.fetchedAt, '2026-12-25T08:00:00.000Z');
    assert.equal(mockCache.sourceUpdatedAt, '2026-12-25T07:30:00.000Z');
    assert.equal(mockCache.summary.sourceUpdatedAt, '2026-12-25T07:30:00.000Z');
  });

  test('server/keeptrack.js uses applyRevalidationToCache on both ETag-match and 304 paths', () => {
    const src = readText('server/keeptrack.js');
    const hits = src.match(/applyRevalidationToCache\(/g) || [];
    assert.ok(hits.length >= 2, 'Expected applyRevalidationToCache in ETag-match and 304 paths');
    assert.match(src, /cache\.revalidatedAt\s*=\s*null/);
    assert.match(src, /createSnapshotId\(/);
  });
});

describe('Phase 4.1.1 B1 (M3a): Missing-value percentage formatting', () => {
  test('treats null, undefined, blank, non-numeric, and boolean values as Unavailable while preserving genuine 0', () => {
    for (const bad of [null, undefined, '', '   ', 'abc', NaN, Infinity, true, false]) {
      assert.equal(fmtPctOf(bad, 100), 'Unavailable', `Expected Unavailable for ${String(bad)}`);
      assert.equal(fmtPctOf(10, bad), 'Unavailable', `Expected Unavailable for denom ${String(bad)}`);
    }
    assert.equal(fmtPctOf(0, 100), '0.0%');
    assert.equal(fmtPctOf(0, 100, 'usable'), '0.0% of usable');
    assert.equal(fmtPctOf(25, 100, 'raw'), '25.0% of raw');
    assert.equal(fmtPctOf(10, 0), 'Unavailable');
  });
});

describe('Phase 4.1.1 B2 (M3b): Accurate median computation', () => {
  test('handles odd, even, single, empty, unsorted, invalid, and negative values', () => {
    assert.equal(classify.computeMedian([1, 5, 3]), 3);
    assert.equal(classify.computeMedian([0, 2, 4, 10]), 3);
    assert.equal(classify.computeMedian([42]), 42);
    assert.equal(classify.computeMedian([]), null);
    assert.equal(classify.computeMedian([null, undefined, '', 'bad', NaN]), null);
    assert.equal(classify.computeMedian([10, null, 0, '', 4, 'x', 2]), 3);
    assert.equal(classify.computeMedian([-10, -2, 0, 8]), -1);
  });
});

describe('Phase 4.1.1 B3 (M4): Orbital regime terminology and histogram overflow bins', () => {
  test('distinguishes broad geosynchronous band from geostationary-like and avoids inclination-only SSO label', () => {
    const inclinedGso = { meanMotionRevDay: 1.0027, ecc: 0.002, meanAltKm: 35786, perigeeAltKm: 35700, apogeeAltKm: 35872, incDeg: 15 };
    const geostationaryLike = { meanMotionRevDay: 1.0027, ecc: 0.0002, meanAltKm: 35786, perigeeAltKm: 35780, apogeeAltKm: 35792, incDeg: 0.2 };
    assert.equal(classify.classifyRegime(geostationaryLike), 'GEO');
    const detailInclined = classify.classifyRegimeDetail(inclinedGso);
    const detailGeo = classify.classifyRegimeDetail(geostationaryLike);
    assert.match(detailInclined.label, /Geosynchronous/i);
    assert.match(detailInclined.label, /not necessarily geostationary/i);
    assert.match(detailGeo.label, /Geostationary-like/i);

    const summary = classify.computeSummary([
      { objectType: 'PAYLOAD', status: 'Operational', source: 'space-track', constellation: 'Other', country: 'US', epochMs: Date.now() - 3600000, regime: 'GEO', elements: inclinedGso },
      { objectType: 'PAYLOAD', status: 'Operational', source: 'space-track', constellation: 'Other', country: 'US', epochMs: Date.now() - 3600000, regime: 'GEO', elements: geostationaryLike },
      { objectType: 'PAYLOAD', status: 'Operational', source: 'space-track', constellation: 'Other', country: 'US', epochMs: Date.now() - 3600000, regime: 'LEO', elements: { meanAltKm: 550, incDeg: 97.6, ecc: 0.001, meanMotionRevDay: 15.0 } }
    ]);
    assert.ok(!summary.inclinationDistribution.some((b) => /\bSSO\b/.test(b.label)));
    assert.match(summary.altitudeMetric, /a − R_Earth/i);
    assert.equal(summary.geosynchronousBreakdown.geostationaryLike, 1);
    assert.equal(summary.geosynchronousBreakdown.broadGeosynchronous, 1);
    assert.equal(summary.medianTleAgeHours !== null, true);
  });

  test('server buildHistogram and Traffic Analysis bins capture out-of-range values in explicit overflow bins', () => {
    const hist = classify.buildHistogram([-5, 10, 150, 2500], [[0, 100, '0–100'], [100, 200, '100–200']]);
    const total = hist.reduce((a, b) => a + b.count, 0);
    assert.equal(total, 4);
    assert.ok(hist.some((b) => b.isOverflow && b.label === '<0 (out of range)' && b.count === 1));
    assert.ok(hist.some((b) => b.isOverflow && b.label === '>200 (out of range)' && b.count === 1));

    const taSrc = readText('orbital-debris-site/assets/js/traffic-analysis.js');
    const altFn = extractFunctionSource(taSrc, 'buildAltitudeBins');
    const incFn = extractFunctionSource(taSrc, 'buildInclinationBins');
    const ctx = vm.createContext({
      allObjects: [
        { meanElements: { meanAltKm: 150, inclinationDeg: -2 } },
        { meanElements: { meanAltKm: 550, inclinationDeg: 51.6 } },
        { meanElements: { meanAltKm: 35786, inclinationDeg: 180 } },
        { meanElements: { meanAltKm: -10, inclinationDeg: 190 } }
      ],
      Number
    });
    const leoBins = vm.runInContext(`${altFn}; buildAltitudeBins('leo')`, ctx);
    const allBins = vm.runInContext(`buildAltitudeBins('all')`, ctx);
    const incBins = vm.runInContext(`${incFn}; buildInclinationBins()`, ctx);
    assert.equal(leoBins.reduce((s, b) => s + b.count, 0), 4);
    assert.ok(leoBins.some((b) => b.overflow && b.label.includes('<200')));
    assert.ok(leoBins.some((b) => b.overflow && b.label.includes('≥2000')));
    assert.equal(allBins.reduce((s, b) => s + b.count, 0), 4);
    assert.ok(allBins.some((b) => b.label.includes('GSO band')));
    assert.ok(allBins.some((b) => b.overflow && b.label.includes('<0')));
    assert.equal(incBins.reduce((s, b) => s + b.count, 0), 4);
    assert.ok(incBins.some((b) => b.overflow && b.label.includes('Out of range') && b.count === 2));

    const taHtml = readText('orbital-debris-site/traffic-analysis/index.html');
    assert.match(taHtml, /Semi-major-axis-derived altitude/i);
  });
});

describe('Phase 4.1.1 C1 (M1): Cold-start catalogue state', () => {
  test('resolveCatalogueState distinguishes pending, loading, ready, empty, and failed', () => {
    assert.equal(keeptrack.resolveCatalogueState({ inFlight: null, cataloguePayload: null, summary: null, lastError: null }), 'pending');
    assert.equal(keeptrack.resolveCatalogueState({ inFlight: Promise.resolve(), cataloguePayload: null, summary: null, lastError: null }), 'loading');
    assert.equal(keeptrack.resolveCatalogueState({ inFlight: null, cataloguePayload: null, summary: null, lastError: 'boom' }), 'failed');
    assert.equal(keeptrack.resolveCatalogueState({ inFlight: null, cataloguePayload: '{}', summary: { totalObjects: 0 }, lastError: null }), 'empty');
    assert.equal(keeptrack.resolveCatalogueState({ inFlight: null, cataloguePayload: '{}', summary: { totalObjects: 5 }, lastError: null }), 'ready');
  });

  test('cold-start getStatus reports pending with null totalObjects (never 0)', () => {
    const st = keeptrack.getStatus();
    assert.equal(st.catalogueState, 'pending');
    assert.equal(st.isPending, true);
    assert.equal(st.isReady, false);
    assert.equal(st.totalObjects, null);
  });
});

describe('Phase 4.1.1 C2 (M2): Visualiser population counters', () => {
  test('computes consistent Loaded, Eligible/Visible, Displayed, and Thinned counts across all states', () => {
    const initial = computeVisualiserCounters({ totalLoaded: 12000, visible: 12000, displayVisible: 12000, thinnedByDensity: 0 });
    assert.equal(initial.loadedText, 'Loaded: 12,000');
    assert.equal(initial.visibleText, 'Visible: 12,000');
    assert.equal(initial.displayedText, 'Displayed: 12,000');

    const filtered = computeVisualiserCounters({ totalLoaded: 12000, visible: 3500, displayVisible: 3500, thinnedByDensity: 0 });
    assert.equal(filtered.loaded, 12000);
    assert.equal(filtered.eligible, 3500);
    assert.equal(filtered.displayed, 3500);

    const thinned = computeVisualiserCounters({ totalLoaded: 12000, visible: 12000, displayVisible: 6000, thinnedByDensity: 6000 });
    assert.equal(thinned.loadedText, 'Loaded: 12,000');
    assert.equal(thinned.displayedText, 'Displayed: 6,000 (6,000 thinned)');

    const empty = computeVisualiserCounters({ totalLoaded: 12000, visible: 0, displayVisible: 0, thinnedByDensity: 0 });
    assert.equal(empty.visibleText, 'Visible: 0');
    assert.equal(empty.displayedText, 'Displayed: 0');

    const missing = computeVisualiserCounters(null, 50);
    assert.equal(missing.loadedText, 'Loaded: 50');
    assert.equal(missing.visibleText, 'Visible: 0');
    assert.equal(missing.displayedText, 'Displayed: 0');
  });

  test('visualiser.js updates counters during progress chunks, filters, density thinning, and tick', () => {
    const src = readText('orbital-debris-site/assets/js/visualiser.js');
    assert.ok((src.match(/syncPopulationCounters\(/g) || []).length >= 7);
    assert.match(src, /onProgress:\s*\(\{\s*processed,\s*total\s*\}\)/);
    assert.match(src, /state === 'pending' \|\| state === 'loading'/);
  });
});

describe('Phase 4.1.1 C3 (M6): Conjunction event classification currency', () => {
  test('event transitions from upcoming to historical as referenceMs crosses TOCA and scheduler prevents duplicate timers', () => {
    const taSrc = readText('orbital-debris-site/assets/js/traffic-analysis.js');
    assert.match(taSrc, /clearSocratesBoundaryTimer\(\)/);
    assert.match(taSrc, /visibilitychange/);
    assert.match(taSrc, /pagehide/);
    assert.match(taSrc, /beforeunload/);
    assert.match(taSrc, /Classified at /);

    const parseTca = extractFunctionSource(taSrc, 'parseSocratesTcaMs');
    const parseRng = extractFunctionSource(taSrc, 'parseSocratesRangeKm');
    const classifyFn = extractFunctionSource(taSrc, 'classifySocratesEvents');
    const ctx = vm.createContext({ CLOSE_APPROACH_THRESHOLD_KM: 10, Date, Number, String, Array, Boolean });
    const events = [{ TOCA: '2026-12-25T12:00:00.000Z', MIN_RNG: 2.5 }];
    const before = vm.runInContext(`${parseTca}\n${parseRng}\n${classifyFn}\nclassifySocratesEvents(${JSON.stringify(events)}, { referenceMs: Date.parse('2026-12-25T11:59:59.000Z') })`, ctx);
    const exact = vm.runInContext(`classifySocratesEvents(${JSON.stringify(events)}, { referenceMs: Date.parse('2026-12-25T12:00:00.000Z') })`, ctx);
    const after = vm.runInContext(`classifySocratesEvents(${JSON.stringify(events)}, { referenceMs: Date.parse('2026-12-25T12:00:01.000Z') })`, ctx);

    assert.equal(before.upcoming, 1);
    assert.equal(before.historical, 0);
    assert.equal(exact.upcoming, 1);
    assert.equal(after.upcoming, 0);
    assert.equal(after.historical, 1);
    assert.equal(after.historicalClose, 1);
    assert.equal(after.referenceIso, '2026-12-25T12:00:01.000Z');
  });
});
