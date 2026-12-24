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
