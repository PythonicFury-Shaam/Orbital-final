import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const keeptrack = require('../server/keeptrack.js');

const {
  computePayloadStatusBreakdown,
  formatPayloadBreakdownSummary,
  formatSocratesProbability,
  buildSocratesProvenance,
  buildLocalScreeningProvenance,
  CONJUNCTION_COMPARISON_NOTE
} = await import('../orbital-debris-site/assets/js/traffic-integrity.js');

const {
  FRESHNESS_THRESHOLDS,
  FRESHNESS_DEFINITIONS,
  parseValidIsoTimestamp,
  formatUtcTimestamp,
  classifyDataFreshness,
  resolveObservatoryStatus
} = await import('../orbital-debris-site/assets/js/observatory-status.js');

describe('Stage 4.1 Task 1: Active/Operational Payload status classification', () => {
  test('explicitly handles every canonical status, missing values, unexpected strings, and excludes non-PAYLOAD objects', () => {
    const objects = [
      { id: '1', objectType: 'PAYLOAD', status: 'Operational' },
      { id: '2', objectType: 'PAYLOAD', status: 'Operational' },
      { id: '3', objectType: 'PAYLOAD', status: 'Partially Operational' },
      { id: '4', objectType: 'PAYLOAD', status: 'Backup / Standby' },
      { id: '5', objectType: 'PAYLOAD', status: 'Spare' },
      { id: '6', objectType: 'PAYLOAD', status: 'Extended Mission' },
      { id: '7', objectType: 'PAYLOAD', status: 'Defunct' },
      { id: '8', objectType: 'PAYLOAD', status: 'Inactive' },
      { id: '9', objectType: 'PAYLOAD', status: 'Unknown' },
      { id: '10', objectType: 'PAYLOAD', status: '' },
      { id: '11', objectType: 'PAYLOAD', status: '   ' },
      { id: '12', objectType: 'PAYLOAD', status: null },
      { id: '13', objectType: 'PAYLOAD' },
      { id: '14', objectType: 'PAYLOAD', status: 'ExperimentalCodeZ' },
      // Non-PAYLOAD records must never be counted as payloads even if marked Operational
      { id: '15', objectType: 'DEBRIS', status: 'Inactive' },
      { id: '16', objectType: 'ROCKET BODY', status: 'Inactive' },
      { id: '17', objectType: 'UNKNOWN', status: 'Operational' }
    ];

    const breakdown = computePayloadStatusBreakdown(objects);
    assert.equal(breakdown.totalObjects, 17);
    assert.equal(breakdown.totalPayloads, 14);
    assert.equal(breakdown.nonPayloadCount, 3);

    assert.equal(breakdown.operational, 2);
    assert.equal(breakdown.partiallyOperational, 1);
    assert.equal(breakdown.backupStandby, 1);
    assert.equal(breakdown.spare, 1);
    assert.equal(breakdown.extendedMission, 1);
    assert.equal(breakdown.defunct, 1);
    assert.equal(breakdown.inactive, 1);
    assert.equal(breakdown.unknown, 1);
    assert.equal(breakdown.missing, 4);
    assert.equal(breakdown.other, 1);
    assert.deepEqual(breakdown.otherStatuses, { ExperimentalCodeZ: 1 });

    // Confirmed Operational must NOT include Unknown, missing, partial, reserve, inactive, defunct, or unrecognized
    assert.equal(breakdown.confirmedOperational, 2);
    assert.equal(breakdown.limitedOrReserve, 4);
    assert.equal(breakdown.confirmedNonOperational, 2);
    assert.equal(breakdown.uncertainStatus, 6);
    assert.equal(breakdown.reconciles, true);
    assert.equal(
      breakdown.confirmedOperational + breakdown.limitedOrReserve + breakdown.confirmedNonOperational + breakdown.uncertainStatus,
      breakdown.totalPayloads
    );

    const summary = formatPayloadBreakdownSummary(breakdown);
    assert.match(summary, /2 confirmed operational/i);
    assert.match(summary, /4 partial\/reserve\/extended/i);
    assert.match(summary, /2 defunct\/inactive/i);
    assert.match(summary, /6 unknown\/missing/i);
  });

  test('handles empty or missing input safely', () => {
    const empty = computePayloadStatusBreakdown([]);
    assert.equal(empty.totalPayloads, 0);
    assert.equal(empty.confirmedOperational, 0);
    assert.equal(empty.reconciles, true);
    assert.equal(formatPayloadBreakdownSummary(empty), '0 payloads in snapshot');

    const bad = computePayloadStatusBreakdown(null);
    assert.equal(bad.totalPayloads, 0);
    assert.equal(bad.reconciles, true);
  });
});

describe('Stage 4.1 Task 2: Data freshness and timestamp provenance', () => {
  const fixedNowMs = Date.parse('2026-12-25T12:00:00Z');

  test('server/keeptrack.js never fabricates sourceUpdatedAt when upstream metadata and last-modified are absent', () => {
    assert.deepEqual(keeptrack.resolveSourceUpdatedAt({}), {
      sourceUpdatedAt: null,
      sourceUpdatedAtSource: 'unavailable'
    });
    assert.deepEqual(
      keeptrack.resolveSourceUpdatedAt({ remoteUpdatedAt: 'not-a-date', lastModifiedHeader: '' }),
      { sourceUpdatedAt: null, sourceUpdatedAtSource: 'unavailable' }
    );
    assert.deepEqual(
      keeptrack.resolveSourceUpdatedAt({ remoteUpdatedAt: null, lastModifiedHeader: 'Fri, 25 Dec 2026 09:00:00 GMT' }),
      { sourceUpdatedAt: '2026-12-25T09:00:00.000Z', sourceUpdatedAtSource: 'http-last-modified' }
    );
    assert.deepEqual(
      keeptrack.resolveSourceUpdatedAt({ remoteUpdatedAt: '2026-12-25T10:30:00Z', lastModifiedHeader: 'Fri, 25 Dec 2026 09:00:00 GMT' }),
      { sourceUpdatedAt: '2026-12-25T10:30:00.000Z', sourceUpdatedAtSource: 'api-metadata' }
    );
    assert.equal(keeptrack.parseValidIsoTimestamp('invalid-date'), null);

    // Source audit: ensure keeptrack.js no longer falls back to nowIso for sourceUpdatedAt
    const ktSource = fs.readFileSync(path.resolve(process.cwd(), 'server/keeptrack.js'), 'utf8');
    assert.ok(!/sourceUpdatedAt:\s*nowIso/.test(ktSource), 'server/keeptrack.js must never set sourceUpdatedAt: nowIso');
    assert.ok(!/\|\|\s*nowIso/.test(ktSource), 'server/keeptrack.js must never fall back to || nowIso');
  });

  test('orbital-core.js never substitutes fetchedAt for missing sourceUpdatedAt', () => {
    const coreSource = fs.readFileSync(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/orbital-core.js'), 'utf8');
    assert.ok(!/payload\.sourceUpdatedAt\s*\?\s*new Date\(payload\.sourceUpdatedAt\)\s*:\s*fetchedAt/.test(coreSource));
    assert.ok(!/sourceUpdatedAt:\s*fetchedAt/.test(coreSource));
  });

  test('classifyDataFreshness handles missing timestamps, stale source data, recent retrieval of stale data, RECENT, and genuinely fresh LIVE data', () => {
    // Missing upstream sourceUpdatedAt with recent retrieval -> UNKNOWN (never LIVE)
    const missingTs = classifyDataFreshness({
      fetchedAt: '2026-12-25T11:55:00Z',
      sourceUpdatedAt: null,
      medianTleAgeHours: 10,
      staleTleCount: 100,
      totalObjects: 10000,
      nowMs: fixedNowMs
    });
    assert.equal(missingTs.state, 'UNKNOWN');
    assert.equal(missingTs.sourceFreshness, 'UNKNOWN');
    assert.equal(missingTs.retrievalFreshness, 'RECENT');
    assert.equal(missingTs.sourceUpdatedAt, null);

    // Invalid upstream timestamp + far-future skewed timestamp -> UNKNOWN
    const invalidTs = classifyDataFreshness({
      fetchedAt: '2026-12-25T11:55:00Z',
      sourceUpdatedAt: 'garbage',
      nowMs: fixedNowMs
    });
    assert.equal(invalidTs.state, 'UNKNOWN');
    assert.equal(parseValidIsoTimestamp('garbage'), null);
    assert.equal(formatUtcTimestamp(null), 'Unavailable');

    const futureSkew = classifyDataFreshness({
      fetchedAt: '2026-12-25T11:55:00Z',
      sourceUpdatedAt: '2026-12-26T12:00:00Z',
      nowMs: fixedNowMs
    });
    assert.equal(futureSkew.state, 'UNKNOWN');
    assert.equal(futureSkew.sourceUpdatedAt, null);

    // Recent retrieval of stale source data (retrieved 2 min ago, source updated 3 days ago) -> STALE
    const recentFetchStaleSource = classifyDataFreshness({
      fetchedAt: '2026-12-25T11:58:00Z',
      sourceUpdatedAt: '2026-12-22T12:00:00Z',
      medianTleAgeHours: 12,
      staleTleCount: 200,
      totalObjects: 10000,
      nowMs: fixedNowMs
    });
    assert.equal(recentFetchStaleSource.state, 'STALE');
    assert.equal(recentFetchStaleSource.retrievalFreshness, 'RECENT');
    assert.equal(recentFetchStaleSource.sourceFreshness, 'STALE');
    assert.ok(recentFetchStaleSource.reasons.some((r) => /retrieved recently/i.test(r)));

    // Unknown sourceUpdatedAt but predominantly stale orbital elements (>25% >14d) -> STALE
    const staleElements = classifyDataFreshness({
      fetchedAt: '2026-12-25T11:58:00Z',
      sourceUpdatedAt: null,
      medianTleAgeHours: 400,
      staleTleCount: 3000,
      totalObjects: 10000,
      nowMs: fixedNowMs
    });
    assert.equal(staleElements.state, 'STALE');
    assert.equal(staleElements.elementFreshness, 'STALE');

    // RECENT (source updated 12h ago, elements fresh)
    const recent = classifyDataFreshness({
      fetchedAt: '2026-12-25T11:50:00Z',
      sourceUpdatedAt: '2026-12-25T00:00:00Z',
      medianTleAgeHours: 18,
      staleTleCount: 200,
      totalObjects: 10000,
      nowMs: fixedNowMs
    });
    assert.equal(recent.state, 'RECENT');
    assert.equal(recent.sourceFreshness, 'RECENT');

    // Genuinely fresh LIVE data (source updated 1h ago, median element age 12h, low stale share)
    const fresh = classifyDataFreshness({
      fetchedAt: '2026-12-25T11:55:00Z',
      sourceUpdatedAt: '2026-12-25T11:00:00Z',
      medianTleAgeHours: 12,
      staleTleCount: 500,
      totalObjects: 35000,
      nowMs: fixedNowMs
    });
    assert.equal(fresh.state, 'LIVE');
    assert.equal(fresh.sourceFreshness, 'LIVE');
    assert.equal(fresh.elementFreshness, 'LIVE');
    assert.equal(FRESHNESS_THRESHOLDS.liveMaxAgeHours, 6);
    assert.ok(FRESHNESS_DEFINITIONS.STALE.length > 10);
  });

  test('resolveObservatoryStatus never labels recent fetch of stale data as LIVE SNAPSHOT AVAILABLE', () => {
    const staleRes = resolveObservatoryStatus({
      summary: {
        source: 'keeptrack',
        totalObjects: 35000,
        cacheHit: false,
        fetchedAt: '2026-12-25T11:58:00Z',
        sourceUpdatedAt: '2026-12-20T00:00:00Z',
        medianTleAgeHours: 16,
        staleTleCount: 800,
        objectTypes: { PAYLOAD: 10000 },
        statuses: { Operational: 8000 },
        sources: { celestrak: 35000 }
      },
      status: { source: 'keeptrack', totalObjects: 35000, cacheHit: false },
      socrates: { source: 'keeptrack-socrates', events: [] },
      summaryOk: true,
      statusOk: true,
      socratesOk: true,
      nowMs: fixedNowMs
    });
    assert.equal(staleRes.state, 'stale');
    assert.equal(staleRes.label, 'STALE SNAPSHOT');
    assert.equal(staleRes.freshness.state, 'STALE');
  });
});

describe('Stage 4.1 Task 3: Conjunction screening provenance', () => {
  test('buildSocratesProvenance handles missing fields honestly without inventing metadata', () => {
    const prov = buildSocratesProvenance({});
    assert.equal(prov.origin, 'provider-reported');
    assert.equal(prov.source, 'Unavailable');
    assert.equal(prov.retrievedLabel, 'Unavailable');
    assert.equal(prov.tocaLabel, 'Unavailable');
    assert.equal(prov.minRangeLabel, 'Unavailable');
    assert.equal(prov.relSpeedLabel, 'Unavailable');
    assert.equal(prov.dilutionLabel, 'Unavailable');
    assert.equal(prov.epochSummary, 'Unavailable');
    assert.equal(prov.screeningIntervalLabel, 'Unavailable (not specified in provider feed)');
    assert.match(prov.probabilityLabel, /Unavailable/i);
  });

  test('buildSocratesProvenance distinguishes unitless/uncalibrated MAX_PROB and preserves actual metadata', () => {
    const provUncal = buildSocratesProvenance(
      {
        TOCA: '2026-12-25T14:00:00Z',
        MIN_RNG: 0.425,
        REL_SPEED: 13.712,
        MAX_PROB: 1,
        DILUTION_THRESHOLD: 0,
        SAT1_AGE_OF_TLE: 2.3,
        SAT2_AGE_OF_TLE: 15.8
      },
      {
        socratesMeta: { source: 'keeptrack-socrates', fetchedAt: '2026-12-25T11:50:00Z' }
      }
    );
    assert.equal(provUncal.source, 'KeepTrack V4 SOCRATES (/v4/socrates/latest)');
    assert.equal(provUncal.retrievedLabel, '2026-12-25T11:50:00.000Z');
    assert.equal(provUncal.tocaLabel, '2026-12-25T14:00:00.000Z');
    assert.equal(provUncal.minRangeLabel, '0.425 km');
    assert.equal(provUncal.relSpeedLabel, '13.712 km/s');
    assert.equal(provUncal.uncalibrated, true);
    assert.match(provUncal.probabilityLabel, /unitless MAX_PROB; uncalibrated — not operational Pc/i);
    assert.match(provUncal.epochSummary, /Epoch timestamps unavailable.*2\.3d \/ 15\.8d/i);
    assert.match(provUncal.screeningIntervalLabel, /not specified in provider feed/i);

    assert.match(formatSocratesProbability({ MAX_PROB: 0.00042, DILUTION_THRESHOLD: 1.5 }, { compact: false }), /unitless screening metric — not operational CDM Pc/i);
    assert.match(formatSocratesProbability({ MAX_PROB: 0.00042, DILUTION_THRESHOLD: 1.5 }, { compact: true }), /unitless/i);
  });

  test('buildLocalScreeningProvenance labels geometric screening explicitly and handles missing fields', () => {
    const emptyLocal = buildLocalScreeningProvenance();
    assert.equal(emptyLocal.origin, 'locally-calculated');
    assert.equal(emptyLocal.epochSummary, 'A: Unavailable · B: Unavailable');
    assert.equal(emptyLocal.screeningIntervalLabel, 'Unavailable');
    assert.equal(emptyLocal.computedLabel, 'Unavailable');
    assert.match(emptyLocal.probabilityLabel, /Not computed.*covariance unavailable/i);

    const fullLocal = buildLocalScreeningProvenance({
      objA: { epoch: new Date('2026-12-25T06:00:00Z') },
      objB: { epoch: new Date('2026-12-25T08:00:00Z') },
      caResult: {
        closest: {
          separationKm: 2.134,
          relativeVelocityKmS: 10.456,
          date: new Date('2026-12-25T14:02:00Z')
        },
        searchMeta: { searchResolutionSeconds: 30, sampleCount: 721 }
      },
      windowStart: new Date('2026-12-25T11:00:00Z'),
      windowHours: 6,
      referenceFrame: 'TEME / GMST / UTC',
      computedAt: new Date('2026-12-25T12:00:00Z'),
      catalogSource: 'KeepTrack API V4'
    });
    assert.match(fullLocal.method, /Local SGP4\/SDP4 geometric screening \(KeepTrack API V4\)/);
    assert.equal(fullLocal.referenceFrame, 'TEME / GMST / UTC');
    assert.match(fullLocal.screeningIntervalLabel, /6h, ~30s step, 721 samples/);
    assert.match(fullLocal.epochSummary, /2026-12-25T06:00:00\.000Z.*2026-12-25T08:00:00\.000Z/);
    assert.match(CONJUNCTION_COMPARISON_NOTE, /different orbital element epochs/i);
    assert.match(CONJUNCTION_COMPARISON_NOTE, /operational collision probability \(Pc\)/i);
  });
});
