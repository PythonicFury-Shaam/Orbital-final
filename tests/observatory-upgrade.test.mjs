import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ai = require('../server/ai.js');
const app = require('../server.js');

test('AI backend supports observatory mode and new epistemic/sustainability context keys', () => {
  assert.ok(ai.ALLOWED_MODES.has('observatory'));
  assert.ok(ai.ALLOWED_MODES.has('sustainability'));
  assert.ok(ai.ALLOWED_MODES.has('traffic'));

  const raw = {
    dataObservatory: { rawReturned: 50907, usableElements: 35820, missingIdCount: 15087 },
    sustainabilityComparison: { modelType: 'illustrative-qualitative-index', isForecast: false },
    knownSummary: { celestrak: 33303 },
    unknownGaps: ['Untracked sub-catalogue debris count'],
    socratesQuality: { totalEvents: 100, pastTocaCount: 10 },
    disallowedExtra: 'drop-me'
  };
  const clean = ai.sanitizeContext(raw);
  assert.equal(clean.dataObservatory.rawReturned, 50907);
  assert.equal(clean.sustainabilityComparison.isForecast, false);
  assert.equal(clean.knownSummary.celestrak, 33303);
  assert.deepEqual(clean.unknownGaps, ['Untracked sub-catalogue debris count']);
  assert.equal(clean.socratesQuality.pastTocaCount, 10);
  assert.equal(clean.disallowedExtra, undefined);

  const flags = ai.buildProvenanceFlags(
    'observatory',
    { source: 'keeptrack', fetchedAt: '2026-12-24T12:00:00Z', totalObjects: 35820 },
    { source: 'keeptrack', cacheHit: true },
    clean,
    []
  );
  assert.equal(flags.environment, 'observed');
  assert.equal(flags.covarianceAvailable, false);
});

test('Express app serves /data-observatory and /sustainability-observatory HTML pages', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    for (const [route, marker] of [
      ['/data-observatory', 'Data Observatory'],
      ['/sustainability-observatory', 'Sustainability Observatory']
    ]) {
      const res = await fetch(`${base}${route}`);
      assert.equal(res.status, 200, `${route} should return 200`);
      const html = await res.text();
      assert.ok(html.includes(marker), `${route} should contain ${marker}`);
      assert.ok(html.includes('/data-observatory'));
      assert.ok(html.includes('/sustainability-observatory'));
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('New observatory frontend scripts avoid innerHTML and never reference DB/JWT secrets', () => {
  for (const rel of [
    'orbital-debris-site/assets/js/data-observatory.js',
    'orbital-debris-site/assets/js/sustainability-observatory.js'
  ]) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.ok(!/\.innerHTML\s*=/.test(content), `${rel} must not assign innerHTML`);
    assert.ok(!/DATABASE_URL|JWT_SECRET|PGPASSWORD|GEMINI_API_KEY/.test(content), `${rel} must not reference server secrets`);
  }
});

test('All module HTML pages resolve every direct and indirect bare ES module specifier via importmap', async () => {
  const siteRoot = path.resolve(process.cwd(), 'orbital-debris-site');
  const moduleRoutes = [
    '/visualiser',
    '/traffic-analysis',
    '/trajectory-lab',
    '/data-observatory',
    '/sustainability-observatory'
  ];
  const pages = [
    '/',
    ...moduleRoutes,
    ...moduleRoutes.map((r) => `${r}/`)
  ];

  function extractSpecifiers(jsSource) {
    const specs = [];
    const reStatic = /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    const reDynamic = /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g;
    let match;
    while ((match = reStatic.exec(jsSource)) !== null) {
      specs.push(match[1]);
    }
    while ((match = reDynamic.exec(jsSource)) !== null) {
      specs.push(match[1]);
    }
    return specs;
  }

  function isBareSpecifier(spec) {
    return !spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('/') && !/^[a-z]+:/i.test(spec);
  }

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const checkedVendorUrls = new Set();

    for (const route of pages) {
      const res = await fetch(`${base}${route}`);
      assert.equal(res.status, 200, `${route} must return 200`);
      const html = await res.text();

      const mapMatches = [...html.matchAll(/<script\s+type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi)];
      const entryMatches = [...html.matchAll(/<script\s+type=["']module["'][^>]*src=["']([^"']+)["']/gi)];
      const preloadMatches = [...html.matchAll(/<link\s+[^>]*rel=["']modulepreload["'][^>]*>/gi)];
      assert.ok(entryMatches.length > 0, `${route} must load at least one module script`);

      let importMap = null;
      if (route !== '/') {
        assert.equal(mapMatches.length, 1, `${route} must define exactly one <script type="importmap">`);
        const mapPos = mapMatches[0].index;
        for (const em of entryMatches) {
          assert.ok(mapPos < em.index, `${route}: importmap must appear before module script ${em[1]}`);
        }
        for (const pm of preloadMatches) {
          assert.ok(mapPos < pm.index, `${route}: importmap must appear before modulepreload link`);
        }
        importMap = JSON.parse(mapMatches[0][1]);
        assert.ok(importMap?.imports && typeof importMap.imports === 'object', `${route} importmap must contain imports`);
      }

      const visited = new Set();
      const baseDir = route.endsWith('/') ? route : path.posix.dirname(route === '/' ? '/index.html' : `${route}/index.html`);
      const queue = entryMatches.map((m) => (
        m[1].startsWith('/') ? m[1] : path.posix.normalize(path.posix.join(baseDir, m[1]))
      ));

      while (queue.length > 0) {
        const modUrl = queue.shift();
        if (visited.has(modUrl)) continue;
        visited.add(modUrl);

        const modFile = path.join(siteRoot, modUrl.replace(/^\/+/, ''));
        assert.ok(fs.existsSync(modFile), `${route}: module file missing on disk: ${modUrl}`);

        const modRes = await fetch(`${base}${modUrl}`);
        assert.equal(modRes.status, 200, `${route}: module failed to serve: ${modUrl}`);
        assert.match(modRes.headers.get('content-type') || '', /javascript/i, `${route}: ${modUrl} must have JS MIME type`);

        const src = fs.readFileSync(modFile, 'utf8');
        for (const spec of extractSpecifiers(src)) {
          if (isBareSpecifier(spec)) {
            assert.ok(importMap?.imports, `${route}: bare specifier "${spec}" imported by ${modUrl} with no importmap`);
            const mapped = importMap.imports[spec];
            assert.ok(mapped, `${route}: bare specifier "${spec}" imported by ${modUrl} is missing from importmap`);
            if (!checkedVendorUrls.has(mapped)) {
              checkedVendorUrls.add(mapped);
              const vendorRes = await fetch(`${base}${mapped}`);
              assert.equal(vendorRes.status, 200, `${route}: mapped module "${spec}" -> ${mapped} returned ${vendorRes.status}`);
              assert.match(vendorRes.headers.get('content-type') || '', /javascript/i, `${mapped} must serve JS MIME type`);
              const vendorSrc = fs.readFileSync(path.join(siteRoot, mapped.replace(/^\/+/, '')), 'utf8');
              const vendorBare = extractSpecifiers(vendorSrc).filter(isBareSpecifier);
              assert.deepEqual(vendorBare, [], `${mapped} must be self-contained with zero bare imports`);
            }
          } else if (spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/')) {
            const resolved = spec.startsWith('/')
              ? spec
              : path.posix.normalize(path.posix.join(path.posix.dirname(modUrl), spec));
            queue.push(resolved);
          }
        }
      }
    }

    assert.ok(checkedVendorUrls.has('/assets/vendor/satellite.es.js'), 'satellite.es.js must be verified');
    assert.ok(checkedVendorUrls.has('/assets/vendor/three.module.js'), 'three.module.js must be verified');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Data Observatory status resolver handles live, cached, cold-start race, partial, and unavailable states', async () => {
  const { resolveObservatoryStatus, fmtPctOf, computeSocratesQuality } = await import(
    '../orbital-debris-site/assets/js/observatory-status.js'
  );

  const fixedNowMs = Date.parse('2026-12-24T17:00:00Z');
  const baseSummary = {
    source: 'keeptrack',
    totalObjects: 35820,
    cacheHit: false,
    fetchedAt: '2026-12-24T16:55:00Z',
    sourceUpdatedAt: '2026-12-24T15:00:00Z',
    medianTleAgeHours: 12,
    staleTleCount: 1500,
    objectTypes: { DEBRIS: 12314, PAYLOAD: 19957 },
    statuses: { Operational: 16587 },
    sources: { celestrak: 33303 },
    warning: null
  };
  const validStatus = {
    source: 'keeptrack',
    totalObjects: 35820,
    cacheHit: false,
    fetchedAt: '2026-12-24T16:55:00Z',
    sourceUpdatedAt: '2026-12-24T15:00:00Z',
    medianTleAgeHours: 12,
    staleTleCount: 1500,
    warning: null
  };
  const validSocrates = { source: 'keeptrack-socrates', warning: null, events: [] };

  // 1. Live snapshot (genuinely fresh sourceUpdatedAt + non-stale elements, including cold-start race)
  const live = resolveObservatoryStatus({
    summary: baseSummary,
    status: { source: 'pending-keeptrack', totalObjects: null },
    socrates: validSocrates,
    summaryOk: true,
    statusOk: true,
    socratesOk: true,
    nowMs: fixedNowMs
  });
  assert.equal(live.state, 'live');
  assert.equal(live.label, 'LIVE SNAPSHOT AVAILABLE');
  assert.equal(live.source, 'keeptrack');
  assert.equal(live.totalObjects, 35820);
  assert.equal(live.freshness.state, 'LIVE');

  // 1b. Missing upstream sourceUpdatedAt must NEVER report LIVE SNAPSHOT AVAILABLE
  const unknownFreshness = resolveObservatoryStatus({
    summary: { ...baseSummary, sourceUpdatedAt: null },
    status: { ...validStatus, sourceUpdatedAt: null },
    socrates: validSocrates,
    summaryOk: true,
    statusOk: true,
    socratesOk: true,
    nowMs: fixedNowMs
  });
  assert.equal(unknownFreshness.state, 'unknown');
  assert.equal(unknownFreshness.label, 'FRESHNESS UNKNOWN');
  assert.equal(unknownFreshness.freshness.state, 'UNKNOWN');

  // 2. Cached snapshot (summary cacheHit: true even if status cacheHit was false)
  const cached = resolveObservatoryStatus({
    summary: { ...baseSummary, cacheHit: true },
    status: validStatus,
    socrates: validSocrates,
    summaryOk: true,
    statusOk: true,
    socratesOk: true,
    nowMs: fixedNowMs
  });
  assert.equal(cached.state, 'cached');
  assert.equal(cached.label, 'CACHED SNAPSHOT AVAILABLE');
  assert.equal(cached.cacheHit, true);

  // 3. Partial data: SOCRATES unavailable
  const partialSocrates = resolveObservatoryStatus({
    summary: baseSummary,
    status: validStatus,
    socrates: { source: 'unavailable', events: [] },
    summaryOk: true,
    statusOk: true,
    socratesOk: false
  });
  assert.equal(partialSocrates.state, 'partial');
  assert.equal(partialSocrates.label, 'PARTIAL DATA');
  assert.ok(partialSocrates.reasons.some((r) => /SOCRATES/i.test(r)));

  // 4. Partial data: fallback catalogue source
  const partialFallback = resolveObservatoryStatus({
    summary: { ...baseSummary, source: 'celestrak-fallback', warning: 'Using fallback' },
    status: validStatus,
    socrates: validSocrates,
    summaryOk: true,
    statusOk: true,
    socratesOk: true
  });
  assert.equal(partialFallback.state, 'partial');
  assert.equal(partialFallback.label, 'PARTIAL DATA');

  // 5. Unavailable: neither core catalogue endpoint provided a usable snapshot
  const unavailable = resolveObservatoryStatus({
    summary: null,
    status: { source: 'pending-keeptrack', totalObjects: null },
    socrates: validSocrates,
    summaryOk: false,
    statusOk: true,
    socratesOk: true
  });
  assert.equal(unavailable.state, 'unavailable');
  assert.equal(unavailable.label, 'DATA SOURCE UNAVAILABLE');
  assert.equal(unavailable.pillClass, 'warn');

  // Explicit denominator percentages
  assert.equal(fmtPctOf(15087, 50907, 'raw'), '29.6% of raw');
  assert.equal(fmtPctOf(2905, 35820, 'usable'), '8.1% of usable');
  assert.equal(fmtPctOf(10, 0, 'usable'), 'Unavailable');

  // SOCRATES temporal separation (historical vs upcoming)
  const nowMs = Date.parse('2026-12-24T17:00:00Z');
  const qHist = computeSocratesQuality({
    source: 'keeptrack-socrates',
    fetchedAt: '2026-12-24T16:56:00Z',
    events: [
      { TOCA: '2026-12-24T01:00:00Z', MAX_PROB: 1, DILUTION_THRESHOLD: 0, SAT1_AGE_OF_TLE: 20, SAT2_AGE_OF_TLE: 2 },
      { TOCA: '2026-12-24T07:00:00Z', MAX_PROB: 0.001, DILUTION_THRESHOLD: 1, SAT1_AGE_OF_TLE: 1, SAT2_AGE_OF_TLE: 2 }
    ]
  }, nowMs);
  assert.equal(qHist.totalEvents, 2);
  assert.equal(qHist.pastTocaCount, 2);
  assert.equal(qHist.upcomingTocaCount, 0);
  assert.equal(qHist.uncalibratedProbCount, 1);
  assert.equal(qHist.staleTleRefCount, 1);

  const qMix = computeSocratesQuality({
    source: 'keeptrack-socrates',
    fetchedAt: '2026-12-24T16:56:00Z',
    events: [
      { TOCA: '2026-12-24T10:00:00Z' },
      { TOCA: '2026-12-25T10:00:00Z' },
      { TOCA: 'not-a-date' }
    ]
  }, nowMs);
  assert.equal(qMix.pastTocaCount, 1);
  assert.equal(qMix.upcomingTocaCount, 1);
  assert.equal(qMix.missingTocaCount, 1);
});



