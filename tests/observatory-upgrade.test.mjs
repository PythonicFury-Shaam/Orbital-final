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
  const pages = [
    '/visualiser',
    '/traffic-analysis',
    '/trajectory-lab',
    '/data-observatory',
    '/sustainability-observatory'
  ];

  function extractSpecifiers(jsSource) {
    const specs = [];
    const re = /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    let match;
    while ((match = re.exec(jsSource)) !== null) {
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

      const mapMatch = html.match(/<script\s+type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/i);
      assert.ok(mapMatch, `${route} must define a <script type="importmap">`);
      const importMap = JSON.parse(mapMatch[1]);
      assert.ok(importMap?.imports && typeof importMap.imports === 'object', `${route} importmap must contain imports`);

      const entryMatches = [...html.matchAll(/<script\s+type=["']module["'][^>]*src=["']([^"']+)["']/gi)];
      assert.ok(entryMatches.length > 0, `${route} must load at least one module script`);

      const visited = new Set();
      const queue = entryMatches.map((m) => m[1]);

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
            const mapped = importMap.imports[spec];
            assert.ok(mapped, `${route}: bare specifier "${spec}" imported by ${modUrl} is missing from importmap`);
            if (!checkedVendorUrls.has(mapped)) {
              checkedVendorUrls.add(mapped);
              const vendorRes = await fetch(`${base}${mapped}`);
              assert.equal(vendorRes.status, 200, `${route}: mapped module "${spec}" -> ${mapped} returned ${vendorRes.status}`);
              assert.match(vendorRes.headers.get('content-type') || '', /javascript/i, `${mapped} must serve JS MIME type`);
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

