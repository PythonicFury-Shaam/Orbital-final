import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire, register } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const vendorSatUrl = pathToFileURL(path.join(rootDir, 'orbital-debris-site/assets/vendor/satellite.es.js')).href;
register(`data:text/javascript;base64,${Buffer.from(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === 'satellite.js') {
      return { url: ${JSON.stringify(vendorSatUrl)}, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
`).toString('base64')}`);

const aiPath = require.resolve('../server/ai.js');
const genaiPath = require.resolve('@google/genai');
const ai = require('../server/ai.js');
const app = require('../server.js');

function makeError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function makeMockRes() {
  const chunks = [];
  const headers = {};
  return {
    statusCode: 200,
    writableEnded: false,
    destroyed: false,
    jsonBody: null,
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    getHeader(k) { return headers[k.toLowerCase()]; },
    flushHeaders() {},
    on() {},
    off() {},
    write(chunk) { chunks.push(String(chunk)); },
    end(chunk) { if (chunk) chunks.push(String(chunk)); this.writableEnded = true; },
    json(obj) { this.jsonBody = obj; this.writableEnded = true; },
    text() { return chunks.join(''); }
  };
}

function okStream(text) {
  return (async function* () {
    yield { event_type: 'interaction.created' };
    yield { event_type: 'step.delta', delta: { type: 'text', text } };
    yield { event_type: 'interaction.completed' };
  })();
}

function loadAiWithFallback(script, fallbackModel = 'gemini-3.5-flash-lite') {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevFb = process.env.GEMINI_FALLBACK_MODEL;
  const prevAi = require.cache[aiPath];
  const prevGenai = require.cache[genaiPath];
  process.env.GEMINI_API_KEY = 'test-key-not-real';
  process.env.GEMINI_FALLBACK_MODEL = fallbackModel;

  const calls = [];
  class FakeGoogleGenAI {
    constructor() {
      this.interactions = {
        create: async (params) => {
          calls.push(params.model);
          return script(params.model, params);
        }
      };
    }
  }
  require.cache[genaiPath] = { id: genaiPath, filename: genaiPath, loaded: true, exports: { GoogleGenAI: FakeGoogleGenAI } };
  delete require.cache[aiPath];
  const freshAi = require('../server/ai.js');

  const cleanup = () => {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevKey;
    if (prevFb === undefined) delete process.env.GEMINI_FALLBACK_MODEL; else process.env.GEMINI_FALLBACK_MODEL = prevFb;
    if (prevAi) require.cache[aiPath] = prevAi; else delete require.cache[aiPath];
    if (prevGenai) require.cache[genaiPath] = prevGenai; else delete require.cache[genaiPath];
  };
  return { freshAi, calls, cleanup };
}

describe('Final Audit Corrections — AI Analyst (NEW-01..07)', () => {
  test('NEW-01: classifyUpstreamError reports the failing fallback model name on HTTP 404', () => {
    const err404 = makeError(404, 'Model not found');
    const infoFallback = ai.classifyUpstreamError(err404, 'gemini-3.5-flash-lite');
    assert.equal(infoFallback.statusCode, 404);
    assert.equal(infoFallback.code, 'MODEL_UNAVAILABLE');
    assert.match(infoFallback.message, /gemini-3\.5-flash-lite/);
    assert.doesNotMatch(infoFallback.message, /gemini-helium/);

    const infoDefault = ai.classifyUpstreamError(err404);
    assert.match(infoDefault.message, /gemini-helium/);
  });

  test('NEW-02: buildProvenanceFlags includes activePairScreening object IDs in requested IDs', () => {
    const nowIso = new Date().toISOString();
    const flags = ai.buildProvenanceFlags(
      'conjunction',
      {
        source: 'keeptrack',
        sourceUpdatedAt: nowIso,
        fetchedAt: nowIso,
        totalObjects: 100,
        medianTleAgeHours: 12,
        staleTleCount: 0
      },
      { source: 'keeptrack', cacheHit: false },
      {
        activePairScreening: {
          objectA: { id: '99901', name: 'OBJ A' },
          objectB: { id: '99902', name: 'OBJ B' }
        }
      },
      []
    );
    assert.ok(flags.warnings.some((w) => w.includes('99901')));
    assert.ok(flags.warnings.some((w) => w.includes('99902')));
  });

  test('NEW-03: switching to fallback model after HTTP 429 logs sanitised ai_analyst_fallback (stream & non-stream)', async () => {
    const logs = [];
    const origWarn = console.warn;
    console.warn = (...args) => logs.push(args.join(' '));
    const { freshAi, calls, cleanup } = loadAiWithFallback((model, params) => {
      if (model === 'gemini-helium') throw makeError(429, 'RESOURCE_EXHAUSTED secret=AIzaSyFAKE1234567890');
      return params.stream
        ? okStream('**Conclusion**\nFallback stream OK.')
        : { output_text: '**Conclusion**\nFallback JSON OK.' };
    });
    try {
      const reqStream = {
        method: 'POST',
        headers: { 'x-request-id': 'req-new03-stream-001' },
        body: { question: 'Explain orbit', mode: 'trajectory', stream: true }
      };
      const resStream = makeMockRes();
      await freshAi.handleAnalyze(reqStream, resStream);
      assert.deepEqual(calls, ['gemini-helium', 'gemini-3.5-flash-lite']);
      assert.match(resStream.text(), /Fallback stream OK/);

      calls.length = 0;
      const reqJson = {
        method: 'POST',
        headers: { 'x-request-id': 'req-new03-json-002' },
        body: { question: 'Explain orbit', mode: 'trajectory', stream: false }
      };
      const resJson = makeMockRes();
      await freshAi.handleAnalyze(reqJson, resJson);
      assert.deepEqual(calls, ['gemini-helium', 'gemini-3.5-flash-lite']);
      assert.equal(resJson.statusCode, 200);

      const fallbackLogs = logs
        .map((line) => { try { return JSON.parse(line); } catch { return null; } })
        .filter((e) => e?.event === 'ai_analyst_fallback');
      assert.equal(fallbackLogs.length, 2);
      assert.equal(fallbackLogs[0].requestId, 'req-new03-stream-001');
      assert.equal(fallbackLogs[0].fromModel, 'gemini-helium');
      assert.equal(fallbackLogs[0].toModel, 'gemini-3.5-flash-lite');
      assert.equal(fallbackLogs[0].upstreamStatus, 429);
      assert.equal(fallbackLogs[1].requestId, 'req-new03-json-002');
      assert.doesNotMatch(JSON.stringify(fallbackLogs), /AIzaSy|Explain orbit/);
    } finally {
      console.warn = origWarn;
      cleanup();
    }
  });

  test('NEW-04: resolveAiDataState, buildProvenanceFlags & buildScopedSummary never claim live without verified freshness', () => {
    const now = Date.parse('2026-12-26T10:00:00.000Z');
    const freshIso = new Date(now - 60 * 60 * 1000).toISOString();
    const staleIso = new Date(now - 20 * 24 * 60 * 60 * 1000).toISOString();

    assert.equal(ai.resolveAiDataState({
      source: 'keeptrack',
      sourceUpdatedAt: freshIso,
      totalObjects: 1000,
      medianTleAgeHours: 12,
      staleTleCount: 10
    }, { source: 'keeptrack', cacheHit: false }, now).dataState, 'live');

    assert.equal(ai.resolveAiDataState({
      source: 'keeptrack',
      sourceUpdatedAt: null,
      totalObjects: 1000,
      medianTleAgeHours: 12,
      staleTleCount: 10
    }, { source: 'keeptrack', cacheHit: false }, now).dataState, 'unverified');

    assert.equal(ai.resolveAiDataState({
      source: 'keeptrack',
      sourceUpdatedAt: staleIso,
      totalObjects: 1000,
      medianTleAgeHours: 12,
      staleTleCount: 10
    }, { source: 'keeptrack', cacheHit: false }, now).dataState, 'stale');

    assert.equal(ai.resolveAiDataState({
      source: 'keeptrack',
      sourceUpdatedAt: freshIso,
      totalObjects: 1000,
      medianTleAgeHours: 400,
      staleTleCount: 600
    }, { source: 'keeptrack', cacheHit: false }, now).dataState, 'stale');

    const unverifiedSummary = ai.buildScopedSummary({
      source: 'keeptrack',
      fetchedAt: freshIso,
      sourceUpdatedAt: null,
      totalObjects: 1000,
      medianTleAgeHours: 12,
      staleTleCount: 10
    }, { source: 'keeptrack', cacheHit: false });
    assert.notEqual(unverifiedSummary.dataState, 'live');

    const unverifiedFlags = ai.buildProvenanceFlags(
      'traffic',
      {
        source: 'keeptrack',
        fetchedAt: freshIso,
        sourceUpdatedAt: null,
        totalObjects: 1000,
        medianTleAgeHours: 12,
        staleTleCount: 10
      },
      { source: 'keeptrack', cacheHit: false },
      {},
      [],
      now
    );
    assert.notEqual(unverifiedFlags.dataState, 'live');
    assert.ok(unverifiedFlags.warnings.length > 0);
  });

  test('NEW-05: app-level checkAiRateLimit includes X-Request-Id header and requestId in 429 JSON body', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      let lastRes = null;
      let lastBody = null;
      for (let i = 0; i < 21; i += 1) {
        const res = await fetch(`http://127.0.0.1:${port}/api/ai/analyze`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Request-Id': `rate-limit-req-${i}`
          },
          body: JSON.stringify({ question: 'test', mode: 'trajectory' })
        });
        lastRes = res;
        lastBody = await res.json();
      }
      assert.equal(lastRes.status, 429);
      assert.equal(lastBody.code, 'RATE_LIMIT');
      assert.equal(lastRes.headers.get('x-request-id'), 'rate-limit-req-20');
      assert.equal(lastBody.requestId, 'rate-limit-req-20');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('NEW-07: fallback model is skipped when remaining wall-clock budget is below MIN_FALLBACK_BUDGET_MS', async () => {
    assert.equal(ai.MIN_FALLBACK_BUDGET_MS, 3000);
    const origDateNow = Date.now;
    let fakeNow = 1_000_000;
    Date.now = () => fakeNow;
    const { freshAi, calls, cleanup } = loadAiWithFallback((model) => {
      if (model === 'gemini-helium') {
        // Consume 26s of the 28s non-stream budget so only 2s (< MIN_FALLBACK_BUDGET_MS) remain
        fakeNow += 26_000;
        throw makeError(429, 'RESOURCE_EXHAUSTED');
      }
      return { outputs: [{ type: 'text', text: 'should not run' }] };
    });
    try {
      const req = {
        method: 'POST',
        headers: { 'x-request-id': 'req-new07-budget-001' },
        body: { question: 'Explain orbit', mode: 'trajectory', stream: false }
      };
      const res = makeMockRes();
      await freshAi.handleAnalyze(req, res);
      assert.deepEqual(calls, ['gemini-helium']);
      assert.equal(res.statusCode, 429);
      assert.equal(res.jsonBody.code, 'RATE_LIMIT');
    } finally {
      Date.now = origDateNow;
      cleanup();
    }
  });
});

describe('Final Audit Corrections — ORB-01, ORB-03, ORB-04, ORB-05', () => {
  test('ORB-01: loadFullCatalogue retries once on transient 503, skips retry on 400, and labels fallback as limited subset', async () => {
    const core = await import('../orbital-debris-site/assets/js/orbital-core.js');
    const origFetch = globalThis.fetch;
    const sampleTle1 = '1 25544U 98067A   26359.50000000  .00016717  00000-0  29812-3 0  9990';
    const sampleTle2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537';
    try {
      // 1) Transient 503 followed by 200 succeeds on attempt 2
      let catCalls = 0;
      globalThis.fetch = async (url) => {
        if (String(url).startsWith('/api/catalogue')) {
          catCalls += 1;
          if (catCalls === 1) return new Response('unavailable', { status: 503 });
          return new Response(JSON.stringify({
            version: 3,
            source: 'keeptrack',
            fetchedAt: new Date().toISOString(),
            sourceUpdatedAt: new Date().toISOString(),
            objects: [['25544', 'ISS', sampleTle1, sampleTle2, 'PAYLOAD', 'Operational', 'None', 'Stations', 'LEO', 'US', '', '', 0, 'spacetrack']]
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        throw new Error(`Unexpected URL: ${url}`);
      };
      const okResult = await core.loadFullCatalogue({ useBrowserCache: false });
      assert.equal(catCalls, 2);
      assert.equal(okResult.source, 'keeptrack');
      assert.equal(okResult.attempts, 2);

      // 2) HTTP 400 does NOT retry /api/catalogue and falls back with clear limited-subset wording
      catCalls = 0;
      globalThis.fetch = async (url) => {
        if (String(url).startsWith('/api/catalogue')) {
          catCalls += 1;
          return new Response('bad request', { status: 400 });
        }
        return new Response('offline', { status: 503 });
      };
      const fbResult = await core.loadFullCatalogue({ useBrowserCache: false });
      assert.equal(catCalls, 1);
      assert.notEqual(fbResult.source, 'keeptrack');
      assert.equal(fbResult.attempts, 1);
      assert.match(fbResult.warning, /NOT live data|NOT the complete tracked catalogue/i);
    } finally {
      globalThis.fetch = origFetch;
    }

    const ktSrc = fs.readFileSync(path.join(rootDir, 'server/keeptrack.js'), 'utf8');
    assert.match(ktSrc, /AbortSignal\.timeout\(22000\)\s*\}\s*,\s*1\)/);
  });

  test('ORB-03: Visualiser, Traffic Analysis and Sustainability Observatory gate LIVE on classifyDataFreshness', () => {
    for (const relPath of [
      'orbital-debris-site/assets/js/visualiser.js',
      'orbital-debris-site/assets/js/traffic-analysis.js',
      'orbital-debris-site/assets/js/sustainability-observatory.js'
    ]) {
      const src = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      assert.match(src, /import\s*\{\s*classifyDataFreshness\s*\}\s*from\s*'\.\/observatory-status\.js'/, relPath);
      assert.match(src, /freshness\.state\s*===\s*'LIVE'/, relPath);
      assert.match(src, /UNVERIFIED|Unverified/, relPath);
    }
  });

  test('ORB-04: modules.css and trajectory-lab/index.html eliminate mobile overlay collisions and clipping', () => {
    const css = fs.readFileSync(path.join(rootDir, 'orbital-debris-site/modules.css'), 'utf8');
    assert.match(css, /\.lab-scene-toolbar\{position:static;order:1;flex-wrap:wrap/);
    assert.match(css, /\.lab-scene-legend\{position:static;order:3/);
    assert.match(css, /\.lab-scene-metrics\{position:static;order:4/);
    assert.match(css, /\.lab-tabs\{flex-wrap:wrap;overflow-x:visible\}/);
    assert.match(css, /#statusText\{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap\}/);
    assert.match(css, /\.obs-funnel-meta\{\s*display:flex;\s*flex-wrap:wrap;/);
    assert.match(css, /\.obs-dl div\{grid-template-columns:1fr;gap:2px\}/);

    const labHtml = fs.readFileSync(path.join(rootDir, 'orbital-debris-site/trajectory-lab/index.html'), 'utf8');
    assert.equal((labHtml.match(/style="display:flex;flex-wrap:wrap;gap:10px"/g) || []).length, 2);
  });

  test('ORB-05: SOCRATES modal displays reference-time basis and Status classification column', () => {
    const html = fs.readFileSync(path.join(rootDir, 'orbital-debris-site/traffic-analysis/index.html'), 'utf8');
    assert.match(html, /id="socModalRefTime"/);
    assert.match(html, /<th>Status<\/th>/);

    const js = fs.readFileSync(path.join(rootDir, 'orbital-debris-site/assets/js/traffic-analysis.js'), 'utf8');
    assert.match(js, /current wall-clock reference/);
    assert.match(js, /summary\.classified\.slice\(0, 50\)/);
    assert.match(js, /Invalid TCA/);
    assert.match(js, /modalRefTimeEl/);
  });
});
