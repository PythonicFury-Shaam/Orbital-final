// P1 audit remediation regression tests: shared category classification, wheel
// drill-down consistency, Starlink debris discrepancy, and AI failure handling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import {
  CATEGORY_DEFS,
  CATEGORY_KEYS,
  getCategoryKey,
  WHEEL_GROUP_DEFS,
  getWheelGroupKeyForCategory,
  resolveCategoryFilter
} from '../orbital-debris-site/assets/js/catalogue-categories.js';
import { computeComposition } from '../orbital-debris-site/assets/js/traffic-composition.js';
import classify from '../server/classify.js';

const require = createRequire(import.meta.url);
const aiPath = require.resolve('../server/ai.js');
const genaiPath = require.resolve('@google/genai');

// ---------------------------------------------------------------------------
// Category / wheel / drill-down consistency
// ---------------------------------------------------------------------------

test('Shared catalogue categories: debris/rocket bodies take precedence over constellation tags; missing data is safe', () => {
  assert.deepEqual(CATEGORY_KEYS, CATEGORY_DEFS.map((d) => d.key));
  assert.equal(getCategoryKey({ objectType: 'DEBRIS', constellation: 'Starlink' }), 'Debris');
  assert.equal(getCategoryKey({ objectType: 'ROCKET BODY', constellation: 'GLONASS' }), 'RocketBody');
  assert.equal(getCategoryKey({ objectType: 'PAYLOAD', constellation: 'Starlink' }), 'Starlink');
  assert.equal(getCategoryKey({ objectType: 'PAYLOAD', constellation: 'GPS' }), 'GPS');
  assert.equal(getCategoryKey({ objectType: 'PAYLOAD', constellation: 'Space Stations' }), 'Stations');
  assert.equal(getCategoryKey({ objectType: 'PAYLOAD', status: 'Defunct', constellation: 'Other' }), 'Defunct');
  assert.equal(getCategoryKey({ objectType: 'PAYLOAD', constellation: 'Other' }), 'Other');
  assert.equal(getCategoryKey(null), 'Other');
  assert.equal(getCategoryKey({}), 'Other');
  assert.equal(getCategoryKey({ objectType: undefined, constellation: undefined }), 'Other');
});

test('Composition wheel: mutually exclusive groups cover every Visualiser category exactly once', () => {
  const seen = new Set();
  for (const group of WHEEL_GROUP_DEFS) {
    for (const key of group.categoryKeys) {
      assert.equal(seen.has(key), false, `category ${key} must belong to exactly one wheel group`);
      seen.add(key);
      assert.equal(getWheelGroupKeyForCategory(key), group.key);
    }
  }
  assert.deepEqual([...seen].sort(), [...CATEGORY_KEYS].sort());
});

function drilldownFixture() {
  return [
    // Starlink payloads
    { id: '1', name: 'STARLINK-1', constellation: 'Starlink', objectType: 'PAYLOAD', status: 'Operational' },
    { id: '2', name: 'STARLINK-2', constellation: 'Starlink', objectType: 'PAYLOAD', status: 'Operational' },
    // Five Starlink-launch debris records (the audited discrepancy)
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `4860${i}`, name: 'FALCON 9 DEB', altName: 'Starlink deployment rail',
      constellation: 'Starlink', objectType: 'DEBRIS', status: 'Unknown'
    })),
    // GNSS payloads across all four constellations
    { id: 'g1', name: 'GPS-1', constellation: 'GPS', objectType: 'PAYLOAD', status: 'Operational' },
    { id: 'g2', name: 'GALILEO-1', constellation: 'Galileo', objectType: 'PAYLOAD', status: 'Operational' },
    { id: 'g3', name: 'GLONASS-1', constellation: 'GLONASS', objectType: 'PAYLOAD', status: 'Operational' },
    { id: 'g4', name: 'BEIDOU-1', constellation: 'BeiDou', objectType: 'PAYLOAD', status: 'Operational' },
    // A GLONASS-launch rocket body must only be counted in Debris & R/B
    { id: 'rb1', name: 'URAGAN R/B', constellation: 'GLONASS', objectType: 'ROCKET BODY', status: 'Unknown' },
    // OneWeb, station, defunct payload, other payload
    { id: 'o1', name: 'ONEWEB-1', constellation: 'OneWeb', objectType: 'PAYLOAD', status: 'Operational' },
    { id: 's1', name: 'ISS (ZARYA)', constellation: 'Space Stations', objectType: 'PAYLOAD', status: 'Operational' },
    { id: 'd1', name: 'OLD SAT', constellation: 'Other', objectType: 'PAYLOAD', status: 'Defunct' },
    { id: 'x1', name: 'UNKNOWN SAT', constellation: 'Other', objectType: 'PAYLOAD', status: 'Operational' }
  ];
}

test('Composition wheel: GNSS and Debris & R/B counts equal their drill-down populations', () => {
  const objects = drilldownFixture();
  const comp = computeComposition(objects);
  const byKey = Object.fromEntries(comp.groups.map((g) => [g.key, g]));

  assert.equal(comp.total, objects.length);
  assert.equal(comp.groups.reduce((sum, g) => sum + g.count, 0), comp.total, 'groups sum to the whole catalogue');
  assert.equal(comp.assigned + comp.other, comp.total, 'assigned + remainder is exact');
  assert.equal(byKey.starlink.count, 2, 'the five Starlink debris records are not counted as Starlink satellites');
  assert.equal(byKey['debris-rb'].count, 6, '5 debris + 1 rocket body, each counted once');
  assert.equal(byKey.gnss.count, 4, 'GNSS aggregates GPS + Galileo + GLONASS + BeiDou payloads only');
  assert.equal(byKey.oneweb.count, 1);
  assert.equal(byKey.other.count, 3, 'station + defunct + other payload');

  // Drill-down contract: the category keys sent to the Visualiser select exactly the
  // same object population that produced each displayed count.
  for (const group of comp.groups) {
    const filterKeys = resolveCategoryFilter({ group: group.key });
    assert.deepEqual(filterKeys, group.categoryKeys, `${group.key} drill-down keys match the group definition`);
    const population = objects.filter((o) => filterKeys.includes(getCategoryKey(o))).length;
    assert.equal(population, group.count, `${group.key} count equals its drill-down population`);
  }
  assert.deepEqual(resolveCategoryFilter({ group: 'gnss' }), ['GPS', 'Galileo', 'GLONASS', 'BeiDou']);
  assert.deepEqual(resolveCategoryFilter({ group: 'debris-rb' }), ['Debris', 'RocketBody']);
  assert.deepEqual(resolveCategoryFilter({ group: 'other' }), ['Stations', 'Defunct', 'Other']);
  // Legacy single-category query parameters still work.
  assert.deepEqual(resolveCategoryFilter({ constellation: 'Starlink' }), ['Starlink']);
  assert.deepEqual(resolveCategoryFilter({ constellation: 'GPS' }), ['GPS']);
  assert.equal(resolveCategoryFilter({ group: 'not-a-group' }), null);
  assert.equal(resolveCategoryFilter({}), null);
});

test('Composition wheel: empty/malformed catalogues stay honest and never fabricate slices', () => {
  for (const bad of [[], null, undefined]) {
    const empty = computeComposition(bad);
    assert.equal(empty.total, 0);
    assert.equal(empty.assigned, 0);
    assert.equal(empty.other, 0);
    assert.ok(empty.groups.every((g) => g.count === 0 && g.share === 0));
  }
  const missing = computeComposition([{}, { constellation: 'Starlink', objectType: 'DEBRIS' }]);
  assert.equal(missing.groups.find((g) => g.key === 'other').count, 1, 'missing classification falls to Other');
  assert.equal(missing.groups.find((g) => g.key === 'starlink').count, 0);
  assert.equal(missing.groups.find((g) => g.key === 'debris-rb').count, 1);
});

test('Starlink discrepancy root cause: debris with a Starlink deployment altName is not a Starlink satellite', () => {
  assert.equal(classify.classifyConstellation('FALCON 9 DEB', 'Starlink deployment rail', 'DEBRIS'), 'Other');
  assert.equal(classify.classifyConstellation('FALCON 9 DEB', 'Starlink rideshare adapter', 'DEBRIS'), 'Other');
  assert.equal(classify.classifyConstellation('STARLINK-1007', '', 'PAYLOAD'), 'Starlink');
  // Backwards-compatible two-argument calls keep their prior classification.
  assert.equal(classify.classifyConstellation('STARLINK-1007', ''), 'Starlink');
  const objects = drilldownFixture();
  const starlinkVisualiser = objects.filter((o) => getCategoryKey(o) === 'Starlink').length;
  const wheelStarlink = computeComposition(objects).groups.find((g) => g.key === 'starlink').count;
  assert.equal(wheelStarlink, starlinkVisualiser, 'wheel and Visualiser Starlink counts agree');
  assert.equal(objects.filter((o) => o.objectType === 'DEBRIS').length, 5, 'no records are discarded');
});

test('Drill-down routing uses the shared group filter (not a narrowed single subtype)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = process.cwd();
  const trafficJs = fs.readFileSync(path.join(root, 'orbital-debris-site/assets/js/traffic-analysis.js'), 'utf8');
  const visualiserJs = fs.readFileSync(path.join(root, 'orbital-debris-site/assets/js/visualiser.js'), 'utf8');
  assert.ok(trafficJs.includes('/visualiser?group=${encodeURIComponent(group.drilldownGroup || group.key)}'));
  assert.ok(visualiserJs.includes("from './catalogue-categories.js'"));
  assert.ok(visualiserJs.includes('resolveCategoryFilter({ group: initialGroupParam, constellation: initialConstParam })'));
});

// ---------------------------------------------------------------------------
// AI Analyst backend: model config, rate-limit detection, timeout, no fabrication
// ---------------------------------------------------------------------------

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

function parseSse(text) {
  return text.split(/\r?\n\r?\n/).filter(Boolean).map((block) => {
    let event = 'message';
    let data = '';
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    return { event, data: data ? JSON.parse(data) : null };
  });
}

async function withMockAi({ env = {}, script }, fn) {
  const calls = [];
  class MockGoogleGenAI {
    constructor() {
      this.interactions = {
        create: async (params, options) => {
          calls.push({ model: params.model, stream: Boolean(params.stream), retries: options?.retries });
          return script(params.model, params, calls.length, options);
        }
      };
    }
  }
  const envKeys = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_FALLBACK_MODEL', ...Object.keys(env)];
  const prevEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
  const prevGenai = require.cache[genaiPath];
  const prevAi = require.cache[aiPath];
  process.env.GEMINI_API_KEY = 'test-only-key';
  delete process.env.GEMINI_MODEL;
  delete process.env.GEMINI_FALLBACK_MODEL;
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  require.cache[genaiPath] = { id: genaiPath, filename: genaiPath, loaded: true, exports: { GoogleGenAI: MockGoogleGenAI } };
  delete require.cache[aiPath];
  const ai = require(aiPath);
  const logs = [];
  const origErr = console.error;
  const origWarn = console.warn;
  const capture = (level) => (s) => {
    try { logs.push({ level, ...JSON.parse(s) }); } catch { /* non-JSON console output from other modules */ }
  };
  console.error = capture('error');
  console.warn = capture('warn');
  try {
    return await fn({ ai, calls, logs });
  } finally {
    console.error = origErr;
    console.warn = origWarn;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (prevGenai) require.cache[genaiPath] = prevGenai; else delete require.cache[genaiPath];
    if (prevAi) require.cache[aiPath] = prevAi; else delete require.cache[aiPath];
  }
}

const streamReq = (requestId) => ({
  body: { mode: 'trajectory', question: 'Effect of prograde burn?', stream: true },
  headers: { accept: 'text/event-stream', 'x-request-id': requestId }
});
const jsonReq = (requestId) => ({
  body: { mode: 'trajectory', question: 'Effect of prograde burn?' },
  headers: { 'x-request-id': requestId }
});

function makeError(status, message) {
  const err = new Error(message);
  if (status !== undefined) err.status = status;
  return err;
}

test('AI backend: primary model is configurable via GEMINI_MODEL (default preserved) and fallback applies to message-only 429 errors', async () => {
  await withMockAi({ env: {} }, async ({ ai }) => {
    assert.equal(ai.DEFAULT_MODEL, 'gemini-helium');
  });
  await withMockAi({ env: { GEMINI_MODEL: '  gemini-2.5-flash  ' } }, async ({ ai }) => {
    assert.equal(ai.DEFAULT_MODEL, 'gemini-2.5-flash');
  });
  // Error shape without numeric status but with RESOURCE_EXHAUSTED text must still trigger the opt-in fallback.
  await withMockAi({
    env: { GEMINI_FALLBACK_MODEL: 'gemini-3.5-flash-lite' },
    script: (model) => {
      if (model === 'gemini-helium') throw makeError(undefined, 'RESOURCE_EXHAUSTED: quota exceeded');
      return { output_text: 'Fallback answer.' };
    }
  }, async ({ ai, calls }) => {
    const res = makeMockRes();
    await ai.handleAnalyze(jsonReq('msg-429-1'), res);
    assert.deepEqual(calls.map((c) => c.model), ['gemini-helium', 'gemini-3.5-flash-lite']);
    assert.equal(res.statusCode, 200);
    assert.equal(res.jsonBody.answer, 'Fallback answer.');
  });
});

test('AI backend: 429 extraction and retry-after helpers are explicit and bounded', async () => {
  await withMockAi({ env: {} }, async ({ ai }) => {
    assert.equal(ai.isUpstreamRateLimit({ status: 429 }), true);
    assert.equal(ai.isUpstreamRateLimit({ message: 'RESOURCE_EXHAUSTED: quota' }), true);
    assert.equal(ai.isUpstreamRateLimit({ status: 400, message: 'INVALID_ARGUMENT' }), false);
    assert.equal(ai.extractRetryAfterSeconds(new Error('Please retry in 12.5s')), 13);
    assert.equal(ai.extractRetryAfterSeconds({ headers: { 'retry-after': '45' } }), 45);
    assert.equal(ai.extractRetryAfterSeconds(new Error('no header')), null);
    for (const attempt of [1, 2, 3, 8]) {
      const delay = ai.computeRetryDelayMs(attempt);
      assert.ok(delay >= 450 && delay <= 2250, `retry delay ${delay} stays bounded`);
    }
    assert.ok(ai.computeRetryDelayMs(1) <= ai.computeRetryDelayMs(3), 'delay grows with attempt');
    assert.match(ai.classifyUpstreamError(new Error('Please retry in 20s RESOURCE_EXHAUSTED')).message, /rate limit/i);
    assert.equal(ai.classifyUpstreamError(new Error('Please retry in 20s RESOURCE_EXHAUSTED')).retryAfterSeconds, 20);
  });
});

test('AI backend: upstream timeout returns TIMEOUT with retryable truth and no fabricated answer (SSE and JSON)', async () => {
  await withMockAi({
    env: {},
    script: (_model, params, _n, options) => {
      if (params.stream) {
        return (async function* () {
          await new Promise((resolve) => setTimeout(resolve, 80));
          yield { event_type: 'step.delta', delta: { type: 'text', text: 'late partial' } };
        })();
      }
      return new Promise((resolve, reject) => {
        let settleTimer = null;
        const onAbort = () => {
          if (settleTimer) clearTimeout(settleTimer);
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        };
        if (options?.signal?.aborted) onAbort();
        else options?.signal?.addEventListener('abort', onAbort, { once: true });
        settleTimer = setTimeout(() => resolve({ output_text: 'too late' }), 200);
        if (settleTimer.unref) settleTimer.unref();
      });
    }
  }, async ({ ai }) => {
    const origSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => {
      if (ms === 48000 || ms === 28000) return origSetTimeout(fn, 10, ...args);
      return origSetTimeout(fn, ms, ...args);
    };
    try {
      const streamRes = makeMockRes();
      await ai.handleAnalyze(streamReq('timeout-stream-1'), streamRes);
      const events = parseSse(streamRes.text());
      assert.equal(events.some((e) => e.event === 'delta'), false, 'no fabricated delta emitted on timeout');
      assert.equal(events.some((e) => e.event === 'done'), false, 'no done event on timeout');
      const sErr = events.find((e) => e.event === 'error').data;
      assert.equal(sErr.code, 'TIMEOUT');
      assert.equal(sErr.retryable, true);

      const jsonRes = makeMockRes();
      await ai.handleAnalyze(jsonReq('timeout-json-1'), jsonRes);
      assert.equal(jsonRes.statusCode, 504);
      assert.equal(jsonRes.jsonBody.code, 'TIMEOUT');
      assert.equal(jsonRes.jsonBody.retryable, true);
      assert.equal(jsonRes.jsonBody.answer, undefined, 'no fabricated answer on timeout');
    } finally {
      globalThis.setTimeout = origSetTimeout;
    }
  });
});

test('AI backend: 429 surfaces RATE_LIMIT with no answer/delta/done and propagates explicit retry-after', async () => {
  await withMockAi({
    env: {},
    script: () => { throw makeError(429, 'RESOURCE_EXHAUSTED: Please retry in 30s'); }
  }, async ({ ai, calls }) => {
    const sseRes = makeMockRes();
    await ai.handleAnalyze(streamReq('rl-stream-1'), sseRes);
    const events = parseSse(sseRes.text());
    assert.equal(events.some((e) => e.event === 'delta' || e.event === 'done'), false);
    const sErr = events.find((e) => e.event === 'error').data;
    assert.equal(sErr.code, 'RATE_LIMIT');
    assert.equal(sErr.retryAfterSeconds, 30);
    assert.equal(sErr.retryable, true);

    const jsonRes = makeMockRes();
    await ai.handleAnalyze(jsonReq('rl-json-1'), jsonRes);
    assert.equal(jsonRes.statusCode, 429);
    assert.equal(jsonRes.jsonBody.code, 'RATE_LIMIT');
    assert.equal(jsonRes.jsonBody.answer, undefined);
    assert.equal(jsonRes.jsonBody.retryAfterSeconds, 30);
    assert.equal(calls.length, 2, 'no hidden retries on 429 when no fallback is configured');
  });
});
