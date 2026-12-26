import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const classify = require('../server/classify.js');
const ai = require('../server/ai.js');
const app = require('../server.js');

describe('server/classify.js helpers', () => {
  test('classifyRegime distinguishes LEO, MEO, GEO, and HEO', () => {
    assert.equal(classify.classifyRegime({ meanMotionRevDay: 15.5, ecc: 0.001, meanAltKm: 410, perigeeAltKm: 405, apogeeAltKm: 415 }), 'LEO');
    assert.equal(classify.classifyRegime({ meanMotionRevDay: 2.0, ecc: 0.01, meanAltKm: 20200, perigeeAltKm: 20000, apogeeAltKm: 20400 }), 'MEO');
    assert.equal(classify.classifyRegime({ meanMotionRevDay: 1.0027, ecc: 0.0002, meanAltKm: 35786, perigeeAltKm: 35780, apogeeAltKm: 35792 }), 'GEO');
    assert.equal(classify.classifyRegime({ meanMotionRevDay: 2.0, ecc: 0.72, meanAltKm: 20200, perigeeAltKm: 600, apogeeAltKm: 39800 }), 'HEO');
  });

  test('normalizeCountry and classifyObjectType handle canonical codes and debris names', () => {
    assert.equal(classify.normalizeCountry('USA'), 'US');
    assert.equal(classify.normalizeCountry('CIS'), 'RU/SU');
    assert.equal(classify.normalizeCountry('PRC'), 'CN');
    assert.equal(classify.normalizeCountry('TBD'), 'UNKNOWN');
    assert.equal(classify.classifyObjectType(undefined, 'COSMOS 1408 DEB', 'spacetrack'), 'DEBRIS');
    assert.equal(classify.classifyObjectType(undefined, 'SL-16 R/B', 'spacetrack'), 'ROCKET BODY');
    assert.equal(classify.classifyObjectType(1, 'STARLINK-1234', 'spacetrack'), 'PAYLOAD');
  });
});

describe('server/ai.js validation & error classification', () => {
  test('ALLOWED_MODES covers all 9 supported analysis modes', () => {
    const expected = ['visualiser', 'traffic', 'trajectory', 'object', 'conjunction', 'lab', 'sustainability', 'observatory', 'general'];
    assert.equal(ai.ALLOWED_MODES.size, expected.length);
    for (const mode of expected) {
      assert.ok(ai.ALLOWED_MODES.has(mode), `missing mode: ${mode}`);
      const lvl = ai.getThinkingLevel(mode);
      assert.ok(lvl === 'minimal' || lvl === 'low');
    }
  });

  test('sanitizeContext drops unknown keys, control chars, non-finite numbers, and prototype keys', () => {
    const raw = {
      source: 'KeepTrack\x00\n API V4',
      totalObjects: 35951,
      badNumber: NaN,
      evilUnknownKey: 'ignore me',
      selectedObject: {
        id: '25544',
        name: 'ISS (ZARYA)',
        nestedDeep: { a: { b: { c: 'too deep' } } }
      }
    };
    raw.__proto__ = Object.prototype;
    const clean = ai.sanitizeContext(raw);
    assert.ok(clean);
    assert.equal(clean.evilUnknownKey, undefined);
    assert.equal(clean.badNumber, undefined);
    assert.equal(clean.source, 'KeepTrack API V4');
    assert.equal(clean.totalObjects, 35951);
    assert.equal(clean.selectedObject.id, '25544');
    assert.equal(ai.sanitizeContext('not-an-object'), null);
    assert.equal(ai.sanitizeContext(['array']), null);
  });

  test('classifyUpstreamError maps status codes cleanly without leaking raw errors', () => {
    assert.equal(ai.classifyUpstreamError({ status: 429, message: 'quota' }).code, 'RATE_LIMIT');
    assert.equal(ai.classifyUpstreamError({ status: 403, message: 'secret key xyz' }).code, 'AUTH_ERROR');
    assert.equal(ai.classifyUpstreamError({ status: 400, message: 'INVALID_ARGUMENT: bad' }).code, 'INVALID_REQUEST');
    assert.equal(ai.classifyUpstreamError({ status: 404, message: 'model missing' }).code, 'MODEL_UNAVAILABLE');
    assert.equal(ai.classifyUpstreamError({ name: 'AbortError', message: 'aborted' }).code, 'TIMEOUT');
    const authMsg = ai.classifyUpstreamError({ status: 403, message: 'AIzaSecret123' }).message;
    assert.ok(!authMsg.includes('AIzaSecret123'));
  });

  test('buildScopedSummary handles null summary gracefully', () => {
    const s = ai.buildScopedSummary('visualiser', null, { source: 'pending-keeptrack' });
    assert.equal(s.dataState, 'unavailable');
    assert.equal(s.totalObjects, null);
  });
});

describe('Express AI route validation (HTTP integration)', () => {
  test('validates malformed JSON, oversized body, invalid mode, empty question, method 405, and unset key 503', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      // GET -> 405 JSON
      const getRes = await fetch(`${baseUrl}/api/ai/stream`);
      assert.equal(getRes.status, 405);
      const getJson = await getRes.json();
      assert.equal(getJson.code, 'METHOD_NOT_ALLOWED');

      // Malformed JSON -> 400 JSON (not HTML stack trace)
      const badJsonRes = await fetch(`${baseUrl}/api/ai/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json'
      });
      assert.equal(badJsonRes.status, 400);
      assert.equal((await badJsonRes.json()).code, 'INVALID_JSON');

      // Oversized body (>64kb) -> 413 JSON
      const bigRes = await fetch(`${baseUrl}/api/ai/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'general', question: 'x'.repeat(70000) })
      });
      assert.equal(bigRes.status, 413);
      assert.equal((await bigRes.json()).code, 'PAYLOAD_TOO_LARGE');

      // Invalid mode -> 400 JSON
      const badModeRes = await fetch(`${baseUrl}/api/ai/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'bogus_mode', question: 'Hello' })
      });
      assert.equal(badModeRes.status, 400);
      assert.equal((await badModeRes.json()).code, 'INVALID_MODE');

      // Empty question -> 400 JSON
      const emptyQRes = await fetch(`${baseUrl}/api/ai/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'visualiser', question: '   ' })
      });
      assert.equal(emptyQRes.status, 400);
      assert.equal((await emptyQRes.json()).code, 'EMPTY_QUESTION');

      // Valid request without GEMINI_API_KEY -> 503 KEY_MISSING across all 8 modes
      for (const mode of ai.ALLOWED_MODES) {
        const res = await fetch(`${baseUrl}/api/ai/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, question: 'Summarise orbital context.' })
        });
        assert.equal(res.status, 503, `mode ${mode} expected 503 when key unset`);
        const json = await res.json();
        assert.equal(json.code, 'KEY_MISSING');
        assert.equal(json.mode, mode);
        assert.equal(json.retryable, false);
      }
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('Node/Express POST SSE disconnect regression check', () => {
  test('res.on("close") does not fire prematurely before writableEnded on POST body completion', async () => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        let prematureClose = false;
        res.on('close', () => {
          if (!res.writableEnded) prematureClose = true;
        });
        setTimeout(() => {
          res.write(`event: done\ndata: ${JSON.stringify({ prematureClose, bytes: body.length })}\n\n`);
          res.end();
        }, 30);
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const r = await fetch(`http://127.0.0.1:${server.address().port}/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'general', question: 'test' })
      });
      const text = await r.text();
      assert.match(text, /"prematureClose":false/);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('AI SDK retry & stream timeout regression checks', () => {
  test('real @google/genai SDK honors retries: { strategy: "none" } with exactly 1 attempt on 429 for both stream and non-stream', async () => {
    const { GoogleGenAI } = require('@google/genai');
    let hitCount = 0;
    const mockUpstream = http.createServer((_req, res) => {
      hitCount += 1;
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 429, message: 'RESOURCE_EXHAUSTED test', status: 'RESOURCE_EXHAUSTED' } }));
    });
    await new Promise((resolve) => mockUpstream.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${mockUpstream.address().port}`;
    try {
      const client = new GoogleGenAI({ apiKey: 'test-only', httpOptions: { baseUrl } });
      await assert.rejects(
        () => client.interactions.create({ model: 'gemini-helium', input: 'hi', store: false }, { retries: { strategy: 'none' } }),
        (err) => err?.status === 429
      );
      assert.equal(hitCount, 1, 'non-streaming 429 must not trigger hidden SDK retries');

      hitCount = 0;
      await assert.rejects(
        () => client.interactions.create({ model: 'gemini-helium', input: 'hi', stream: true, store: false }, { retries: { strategy: 'none' } }),
        (err) => err?.status === 429
      );
      assert.equal(hitCount, 1, 'streaming 429 must not trigger hidden SDK retries');
    } finally {
      await new Promise((resolve) => mockUpstream.close(resolve));
    }
  });

  test('handleAnalyze passes retries: { strategy: "none" }, classifies abort as TIMEOUT, empty stream as EMPTY_RESPONSE, and preserves happy paths', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const aiModulePath = require.resolve('../server/ai.js');
    const genaiPath = require.resolve('@google/genai');
    const origAiEntry = require.cache[aiModulePath];
    const origGenaiEntry = require.cache[genaiPath];
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-only-key';

    const recordedCalls = [];
    let mockBehavior = 'ok-nonstream';

    function makeMockRes() {
      const chunks = [];
      const headers = {};
      const listeners = new Map();
      return {
        statusCode: 200,
        writableEnded: false,
        destroyed: false,
        jsonBody: null,
        status(code) { this.statusCode = code; return this; },
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        flushHeaders() {},
        on(ev, fn) { listeners.set(ev, fn); },
        off(ev) { listeners.delete(ev); },
        write(chunk) { chunks.push(String(chunk)); },
        end(chunk) {
          if (chunk) chunks.push(String(chunk));
          this.writableEnded = true;
        },
        json(obj) {
          this.jsonBody = obj;
          this.writableEnded = true;
        },
        text() { return chunks.join(''); }
      };
    }

    class MockGoogleGenAI {
      constructor() {
        this.interactions = {
          create: async (params, options) => {
            recordedCalls.push({ params, options });
            if (mockBehavior === '429') {
              const err = new Error('RESOURCE_EXHAUSTED');
              err.status = 429;
              throw err;
            }
            if (mockBehavior === 'ok-nonstream') {
              return { output_text: 'Prograde raises apoapsis.' };
            }
            if (mockBehavior === 'ok-stream') {
              return (async function* () {
                yield { event_type: 'interaction.created' };
                yield { event_type: 'step.delta', delta: { type: 'text', text: 'Hello ' } };
                yield { event_type: 'step.delta', delta: { type: 'text', text: 'orbit.' } };
                yield { event_type: 'interaction.completed' };
              })();
            }
            if (mockBehavior === 'empty-stream') {
              return (async function* () {
                yield { event_type: 'interaction.created' };
                yield { event_type: 'interaction.completed' };
              })();
            }
            if (mockBehavior === 'abort-silent-stream') {
              return (async function* () {
                // Simulate an iterator that exits cleanly after AbortSignal fires without throwing
                await new Promise((resolve) => setTimeout(resolve, 25));
                yield { event_type: 'interaction.created' };
              })();
            }
            throw new Error(`unknown mock behavior: ${mockBehavior}`);
          }
        };
      }
    }

    try {
      require.cache[genaiPath] = { id: genaiPath, filename: genaiPath, loaded: true, exports: { GoogleGenAI: MockGoogleGenAI } };
      delete require.cache[aiModulePath];
      const mockedAi = require('../server/ai.js');

      // 1. Non-streaming happy path
      mockBehavior = 'ok-nonstream';
      const r1 = makeMockRes();
      await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Effect of prograde?' }, headers: {} }, r1);
      assert.equal(r1.statusCode, 200);
      assert.equal(r1.jsonBody.answer, 'Prograde raises apoapsis.');
      assert.deepEqual(recordedCalls.at(-1).options.retries, { strategy: 'none' });

      // 2. Non-streaming 429 surfaces immediately as 429 RATE_LIMIT with 1 call
      const before429 = recordedCalls.length;
      mockBehavior = '429';
      const r2 = makeMockRes();
      await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Rate limit?' }, headers: {} }, r2);
      assert.equal(r2.statusCode, 429);
      assert.equal(r2.jsonBody.code, 'RATE_LIMIT');
      assert.equal(recordedCalls.length - before429, 1);
      assert.deepEqual(recordedCalls.at(-1).options.retries, { strategy: 'none' });

      // 3. Streaming happy path emits meta -> delta -> done with retries disabled
      mockBehavior = 'ok-stream';
      const r3 = makeMockRes();
      await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Hi', stream: true }, headers: { accept: 'text/event-stream' } }, r3);
      assert.match(r3.text(), /event: meta/);
      assert.match(r3.text(), /event: delta[\s\S]*Hello /);
      assert.match(r3.text(), /event: done/);
      assert.deepEqual(recordedCalls.at(-1).options.retries, { strategy: 'none' });

      // 4. Genuine empty stream still reports EMPTY_RESPONSE
      mockBehavior = 'empty-stream';
      const r4 = makeMockRes();
      await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Empty?', stream: true }, headers: { accept: 'text/event-stream' } }, r4);
      assert.match(r4.text(), /"code":"EMPTY_RESPONSE"/);

      // 5. Stream aborted before any delta reports TIMEOUT (not EMPTY_RESPONSE)
      const origSetTimeout = globalThis.setTimeout;
      globalThis.setTimeout = (fn, ms, ...args) => {
        if (ms === 48000) return origSetTimeout(fn, 10, ...args);
        return origSetTimeout(fn, ms, ...args);
      };
      try {
        mockBehavior = 'abort-silent-stream';
        const r5 = makeMockRes();
        await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Slow?', stream: true }, headers: { accept: 'text/event-stream' } }, r5);
        assert.match(r5.text(), /"code":"TIMEOUT"/);
        assert.doesNotMatch(r5.text(), /"code":"EMPTY_RESPONSE"/);
      } finally {
        globalThis.setTimeout = origSetTimeout;
      }

      // 6. Timeout ceilings remain bounded via the shared timeout constants (defaults 48s / 28s)
      const src = fs.readFileSync(path.resolve(process.cwd(), 'server/ai.js'), 'utf8');
      assert.match(src, /const STREAM_TIMEOUT_MS = readTimeoutMs\('GEMINI_STREAM_TIMEOUT_MS', 48000, 5000, 50000\);/);
      assert.match(src, /const ANALYZE_TIMEOUT_MS = readTimeoutMs\('GEMINI_ANALYZE_TIMEOUT_MS', 28000, 5000, 38000\);/);
      assert.match(src, /setTimeout\(\(\) => \{\s*abortController\.abort\(new Error\('Upstream AI stream timeout'\)\);\s*\}, STREAM_TIMEOUT_MS\);/);
      assert.match(src, /setTimeout\(\(\) => abortController\.abort\(new Error\('Upstream AI request timeout'\)\), ANALYZE_TIMEOUT_MS\);/);
    } finally {
      if (origGenaiEntry) require.cache[genaiPath] = origGenaiEntry;
      else delete require.cache[genaiPath];
      if (origAiEntry) require.cache[aiModulePath] = origAiEntry;
      else delete require.cache[aiModulePath];
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      else delete process.env.GEMINI_API_KEY;
    }
  });
});

describe('Stage 3.6 observability, status extraction, classification & correlation', () => {
  test('extractUpstreamStatus reads valid integer statuses across error shapes and rejects invalid values', () => {
    assert.equal(ai.extractUpstreamStatus({ status: 503 }), 503);
    assert.equal(ai.extractUpstreamStatus({ statusCode: 500 }), 500);
    assert.equal(ai.extractUpstreamStatus({ httpStatus: 429 }), 429);
    assert.equal(ai.extractUpstreamStatus({ response: { status: 408 } }), 408);
    assert.equal(ai.extractUpstreamStatus({ response: { statusCode: 502 } }), 502);
    assert.equal(ai.extractUpstreamStatus({ rawResponse: { status: 504 } }), 504);
    assert.equal(ai.extractUpstreamStatus({ cause: { status: 503 } }), 503);
    assert.equal(ai.extractUpstreamStatus({ cause: { response: { status: 400 } } }), 400);
    assert.equal(ai.extractUpstreamStatus({ status: 0, statusCode: 503 }), 503);
    assert.equal(ai.extractUpstreamStatus({ status: '500' }), null);
    assert.equal(ai.extractUpstreamStatus({ status: NaN }), null);
    assert.equal(ai.extractUpstreamStatus({ status: 99 }), null);
    assert.equal(ai.extractUpstreamStatus({ status: 600 }), null);
    assert.equal(ai.extractUpstreamStatus(null), null);
  });

  test('isTransientError explicitly treats numeric 500/503 as transient and excludes non-transient 4xx', () => {
    assert.equal(ai.isTransientError({ status: 503, message: 'Overloaded upstream' }), true);
    assert.equal(ai.isTransientError({ statusCode: 500, message: 'Oops' }), true);
    assert.equal(ai.isTransientError({ cause: { statusCode: 503 }, message: 'Gateway problem' }), true);
    assert.equal(ai.isTransientError({ status: 400, message: '503 mentioned in payload' }), false);
    assert.equal(ai.isTransientError({ status: 401, message: 'UNAVAILABLE' }), false);
    assert.equal(ai.isTransientError({ status: 403, message: '500 error' }), false);
    assert.equal(ai.isTransientError({ status: 404, message: 'UNAVAILABLE' }), false);
    assert.equal(ai.isTransientError({ status: 429, message: '503 retry' }), false);
    assert.equal(ai.isTransientError({ message: 'fetch failed' }), true);
  });

  test('classifyUpstreamError distinguishes 503, 500, 408, DEADLINE_EXCEEDED, connection errors, and any 400 without leaking secrets', () => {
    const s503 = ai.classifyUpstreamError({ status: 503, message: 'Secret AIzaSyTestSecretKey12345' });
    assert.equal(s503.code, 'SERVICE_UNAVAILABLE');
    assert.equal(s503.statusCode, 503);
    assert.equal(s503.upstreamStatus, 503);
    assert.equal(s503.retryable, true);
    assert.ok(!s503.message.includes('AIzaSyTestSecretKey12345'));

    assert.equal(ai.classifyUpstreamError({ message: 'UNAVAILABLE right now' }).code, 'SERVICE_UNAVAILABLE');

    const s500 = ai.classifyUpstreamError({ statusCode: 500, message: 'Internal failure Bearer topsecret' });
    assert.equal(s500.code, 'UPSTREAM_INTERNAL');
    assert.equal(s500.statusCode, 502);
    assert.equal(s500.upstreamStatus, 500);
    assert.equal(s500.retryable, true);
    assert.ok(!s500.message.includes('topsecret'));

    assert.equal(ai.classifyUpstreamError({ message: 'INTERNAL server fault' }).code, 'UPSTREAM_INTERNAL');

    const s400 = ai.classifyUpstreamError({ status: 400, message: 'Unsupported option x' });
    assert.equal(s400.code, 'INVALID_REQUEST');
    assert.equal(s400.statusCode, 400);
    assert.equal(s400.retryable, false);

    assert.equal(ai.classifyUpstreamError({ status: 408, message: 'Request expired' }).code, 'TIMEOUT');
    assert.equal(ai.classifyUpstreamError({ name: 'APIConnectionTimeoutError', message: 'slow' }).code, 'TIMEOUT');
    assert.equal(ai.classifyUpstreamError({ message: 'DEADLINE_EXCEEDED' }).code, 'TIMEOUT');

    const conn1 = ai.classifyUpstreamError({ name: 'APIConnectionError', message: 'socket closed' });
    assert.equal(conn1.code, 'CONNECTION_ERROR');
    assert.equal(conn1.statusCode, 502);
    assert.equal(conn1.retryable, true);
    assert.equal(ai.classifyUpstreamError({ code: 'ECONNRESET', message: 'reset' }).code, 'CONNECTION_ERROR');
    assert.equal(ai.classifyUpstreamError({ message: 'TypeError: fetch failed' }).code, 'CONNECTION_ERROR');

    assert.equal(ai.classifyUpstreamError({ status: 502, message: 'bad gateway' }).code, 'UPSTREAM_ERROR');
  });

  test('sanitizeLogMessage redacts secrets, strips control characters, and truncates safely', () => {
    const dirty = 'fail\r\ninjected key=mysecret AIzaSyAbCdEfGhIjKlMnOp Bearer eyJhbGciOiJIUzI1NiJ9.abc.def api_key="hidden" ' + 'x'.repeat(300);
    const clean = ai.sanitizeLogMessage(dirty, 200);
    assert.ok(!clean.includes('\n') && !clean.includes('\r'));
    assert.ok(!clean.includes('mysecret'));
    assert.ok(!clean.includes('AIzaSyAbCdEfGhIjKlMnOp'));
    assert.ok(!clean.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!clean.includes('hidden'));
    assert.match(clean, /\[REDACTED_KEY\]/);
    assert.match(clean, /Bearer \[REDACTED\]/);
    assert.ok(clean.length <= 201);
  });

  test('resolveRequestId accepts safe IDs and replaces invalid/injectable headers', () => {
    assert.equal(ai.resolveRequestId({ headers: { 'x-request-id': 'req_abc-123.45' } }), 'req_abc-123.45');
    const generated1 = ai.resolveRequestId({ headers: { 'x-request-id': 'bad\nforged' } });
    const generated2 = ai.resolveRequestId({ headers: { 'x-request-id': 'short' } });
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    assert.match(generated1, uuidRe);
    assert.match(generated2, uuidRe);
  });

  test('handleAnalyze correlates X-Request-Id and emits structured sanitised logs while preserving 1-retry policy', async () => {
    const aiModulePath = require.resolve('../server/ai.js');
    const genaiPath = require.resolve('@google/genai');
    const origAiEntry = require.cache[aiModulePath];
    const origGenaiEntry = require.cache[genaiPath];
    const prevKey = process.env.GEMINI_API_KEY;
    const origWarn = console.warn;
    const origError = console.error;
    process.env.GEMINI_API_KEY = 'test-only-key';

    const warnLogs = [];
    const errorLogs = [];
    console.warn = (line) => { warnLogs.push(JSON.parse(String(line))); };
    console.error = (line) => { errorLogs.push(JSON.parse(String(line))); };

    let calls = 0;
    let plan = 'always-503';

    function makeMockRes() {
      const chunks = [];
      const headers = {};
      return {
        statusCode: 200,
        writableEnded: false,
        destroyed: false,
        jsonBody: null,
        headers,
        status(code) { this.statusCode = code; return this; },
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        flushHeaders() {},
        on() {},
        off() {},
        write(chunk) { chunks.push(String(chunk)); },
        end(chunk) { if (chunk) chunks.push(String(chunk)); this.writableEnded = true; },
        json(obj) { this.jsonBody = obj; this.writableEnded = true; },
        text() { return chunks.join(''); }
      };
    }

    class MockGoogleGenAI {
      constructor() {
        this.interactions = {
          create: async () => {
            calls += 1;
            if (plan === 'always-503') {
              const err = new Error('Overloaded AIzaSyFakeKey999999\nline2');
              err.status = 503;
              err.name = 'APIError';
              throw err;
            }
            if (plan === '400-no-keyword') {
              const err = new Error('Unsupported parameter foo');
              err.statusCode = 400;
              err.name = 'BadRequestError';
              throw err;
            }
            if (plan === '503-then-stream-ok') {
              if (calls === 1) {
                const err = new Error('Temporarily overloaded');
                err.status = 503;
                throw err;
              }
              return (async function* () {
                yield { event_type: 'step.delta', delta: { type: 'text', text: 'Recovered.' } };
                yield { event_type: 'interaction.completed' };
              })();
            }
            throw new Error(`unexpected plan: ${plan}`);
          }
        };
      }
    }

    try {
      require.cache[genaiPath] = { id: genaiPath, filename: genaiPath, loaded: true, exports: { GoogleGenAI: MockGoogleGenAI } };
      delete require.cache[aiModulePath];
      const mockedAi = require('../server/ai.js');

      // 1. Numeric 503 (without "503" in message) retries once (2 total calls), returns 503 SERVICE_UNAVAILABLE, and logs sanitised structured JSON with matching requestId
      calls = 0; warnLogs.length = 0; errorLogs.length = 0; plan = 'always-503';
      const reqId = 'orbital-stage36-test-01';
      const r1 = makeMockRes();
      await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Test 503?' }, headers: { 'x-request-id': reqId } }, r1);
      assert.equal(calls, 2, 'numeric 503 must preserve exactly 1 app retry (2 total calls)');
      assert.equal(r1.statusCode, 503);
      assert.equal(r1.jsonBody.code, 'SERVICE_UNAVAILABLE');
      assert.equal(r1.jsonBody.requestId, reqId);
      assert.equal(r1.headers['x-request-id'], reqId);
      assert.ok(!r1.jsonBody.error.includes('AIzaSyFakeKey999999'));

      assert.equal(warnLogs.length, 1);
      assert.equal(warnLogs[0].event, 'ai_analyst_retry');
      assert.equal(warnLogs[0].requestId, reqId);
      assert.equal(warnLogs[0].attempt, 1);
      assert.equal(warnLogs[0].upstreamStatus, 503);
      assert.equal(warnLogs[0].errorCode, 'SERVICE_UNAVAILABLE');
      assert.ok(!warnLogs[0].errorMessage.includes('AIzaSyFakeKey999999'));
      assert.match(warnLogs[0].errorMessage, /\[REDACTED_KEY\]/);

      assert.equal(errorLogs.length, 1);
      assert.equal(errorLogs[0].event, 'ai_analyst_error');
      assert.equal(errorLogs[0].requestId, reqId);
      assert.equal(errorLogs[0].attempt, 2);
      assert.equal(errorLogs[0].upstreamStatus, 503);
      assert.equal(errorLogs[0].httpStatus, 503);
      assert.equal(errorLogs[0].errorCode, 'SERVICE_UNAVAILABLE');
      assert.equal(errorLogs[0].mode, 'trajectory');
      assert.equal(errorLogs[0].thinkingLevel, 'low');
      assert.equal(typeof errorLogs[0].warmMs, 'number');
      assert.equal(typeof errorLogs[0].upstreamMs, 'number');
      assert.equal(typeof errorLogs[0].totalMs, 'number');
      assert.equal(errorLogs[0].aborted, false);
      assert.ok(!errorLogs[0].errorMessage.includes('AIzaSyFakeKey999999'));

      // 2. Non-transient 400 (without INVALID_ARGUMENT text) makes 1 call and replaces injectable X-Request-Id
      calls = 0; warnLogs.length = 0; errorLogs.length = 0; plan = '400-no-keyword';
      const r2 = makeMockRes();
      await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Test 400?' }, headers: { 'x-request-id': 'bad\r\nheader' } }, r2);
      assert.equal(calls, 1);
      assert.equal(r2.statusCode, 400);
      assert.equal(r2.jsonBody.code, 'INVALID_REQUEST');
      assert.equal(r2.headers['x-request-id'], r2.jsonBody.requestId);
      assert.notEqual(r2.jsonBody.requestId, 'bad\r\nheader');
      assert.equal(warnLogs.length, 0);
      assert.equal(errorLogs.length, 1);
      assert.equal(errorLogs[0].requestId, r2.jsonBody.requestId);
      assert.equal(errorLogs[0].upstreamStatus, 400);

      // 3. Stream transient 503 -> retry succeeds -> meta & done carry matching requestId and emit 1 retry warn
      calls = 0; warnLogs.length = 0; errorLogs.length = 0; plan = '503-then-stream-ok';
      const streamReqId = 'orbital-stream-36-02';
      const r3 = makeMockRes();
      await mockedAi.handleAnalyze({ body: { mode: 'trajectory', question: 'Recover?', stream: true }, headers: { accept: 'text/event-stream', 'x-request-id': streamReqId } }, r3);
      assert.equal(calls, 2);
      assert.equal(warnLogs.length, 1);
      assert.equal(warnLogs[0].route, '/api/ai/stream');
      assert.equal(warnLogs[0].stream, true);
      assert.equal(warnLogs[0].requestId, streamReqId);
      assert.equal(errorLogs.length, 0);
      assert.equal(r3.headers['x-request-id'], streamReqId);
      assert.match(r3.text(), new RegExp(`event: meta[\\s\\S]*"requestId":"${streamReqId}"`));
      assert.match(r3.text(), /event: delta[\s\S]*Recovered\./);
      assert.match(r3.text(), new RegExp(`event: done[\\s\\S]*"requestId":"${streamReqId}"`));
    } finally {
      console.warn = origWarn;
      console.error = origError;
      if (origGenaiEntry) require.cache[genaiPath] = origGenaiEntry;
      else delete require.cache[genaiPath];
      if (origAiEntry) require.cache[aiModulePath] = origAiEntry;
      else delete require.cache[aiModulePath];
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      else delete process.env.GEMINI_API_KEY;
    }
  });
});

describe('Stage 3.9 streaming event handling & frontend fallback regression checks', () => {
  test('server/ai.js handles in-stream errors, terminal statuses, thought-only streams, empty completed streams, and happy streams', async () => {
    const aiModulePath = require.resolve('../server/ai.js');
    const genaiPath = require.resolve('@google/genai');
    const origAiEntry = require.cache[aiModulePath];
    const origGenaiEntry = require.cache[genaiPath];
    const prevKey = process.env.GEMINI_API_KEY;
    const origWarn = console.warn;
    const origError = console.error;
    process.env.GEMINI_API_KEY = 'test-only-key';

    const warnLogs = [];
    const errorLogs = [];
    console.warn = (line) => { warnLogs.push(JSON.parse(String(line))); };
    console.error = (line) => { errorLogs.push(JSON.parse(String(line))); };

    let streamEvents = [];
    function makeMockRes() {
      const chunks = [];
      const headers = {};
      return {
        statusCode: 200,
        writableEnded: false,
        destroyed: false,
        headers,
        status(code) { this.statusCode = code; return this; },
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        flushHeaders() {},
        on() {},
        off() {},
        write(chunk) { chunks.push(String(chunk)); },
        end(chunk) { if (chunk) chunks.push(String(chunk)); this.writableEnded = true; },
        text() { return chunks.join(''); }
      };
    }

    function parseSse(raw) {
      return raw.split('\n\n').filter(Boolean).map((block) => {
        const ev = (block.match(/^event: (\S+)/m) || [])[1];
        const dataStr = (block.match(/^data: (.+)$/m) || [])[1];
        return { ev, data: dataStr ? JSON.parse(dataStr) : null };
      });
    }

    class MockGoogleGenAI {
      constructor() {
        this.interactions = {
          create: async () => (async function* () {
            for (const ev of streamEvents) yield ev;
          })()
        };
      }
    }

    try {
      require.cache[genaiPath] = { id: genaiPath, filename: genaiPath, loaded: true, exports: { GoogleGenAI: MockGoogleGenAI } };
      delete require.cache[aiModulePath];
      const mockedAi = require('../server/ai.js');

      const runCase = async (reqId, events) => {
        streamEvents = events;
        warnLogs.length = 0;
        errorLogs.length = 0;
        const res = makeMockRes();
        await mockedAi.handleAnalyze(
          { body: { mode: 'trajectory', question: 'Test stream case', stream: true }, headers: { accept: 'text/event-stream', 'x-request-id': reqId } },
          res
        );
        return { res, sse: parseSse(res.text()), errors: [...errorLogs], warns: [...warnLogs] };
      };

      // 1. In-stream 503 error event
      const c1 = await runCase('st39-err-503-01', [
        { event_type: 'interaction.created' },
        { event_type: 'error', error: { code: '503', message: 'Overloaded AIzaSySecretStreamKey1234' } },
        { event_type: 'step.delta', delta: { type: 'text', text: 'Should not emit' } }
      ]);
      const e1 = c1.sse.find((x) => x.ev === 'error');
      assert.equal(c1.sse.filter((x) => x.ev === 'delta').length, 0);
      assert.equal(e1.data.code, 'SERVICE_UNAVAILABLE');
      assert.equal(e1.data.requestId, 'st39-err-503-01');
      assert.equal(c1.errors.length, 1);
      assert.equal(c1.errors[0].upstreamStatus, 503);
      assert.equal(c1.errors[0].streamDiagnostics.eventCounts.error, 1);
      assert.ok(!c1.errors[0].errorMessage.includes('AIzaSySecretStreamKey1234'));
      assert.match(c1.errors[0].errorMessage, /\[REDACTED_KEY\]/);

      // 2. In-stream RESOURCE_EXHAUSTED error event
      const c2 = await runCase('st39-err-429-02', [
        { event_type: 'interaction.created' },
        { event_type: 'error', error: { code: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }
      ]);
      assert.equal(c2.sse.find((x) => x.ev === 'error').data.code, 'RATE_LIMIT');
      assert.equal(c2.errors[0].requestId, 'st39-err-429-02');
      assert.equal(c2.errors[0].errorCode, 'RATE_LIMIT');

      // 3. interaction.completed with failed status
      const c3 = await runCase('st39-failed-03', [
        { event_type: 'interaction.created' },
        { event_type: 'interaction.completed', interaction: { id: 'i1', status: 'failed' } }
      ]);
      assert.equal(c3.sse.find((x) => x.ev === 'error').data.code, 'UPSTREAM_ERROR');
      assert.equal(c3.errors[0].streamDiagnostics.lastStatus, 'failed');
      assert.equal(c3.errors[0].requestId, 'st39-failed-03');

      // 4. interaction.completed with incomplete status
      const c4 = await runCase('st39-incomplete-04', [
        { event_type: 'interaction.created' },
        { event_type: 'interaction.completed', interaction: { id: 'i2', status: 'incomplete' } }
      ]);
      assert.equal(c4.sse.find((x) => x.ev === 'error').data.code, 'INCOMPLETE_RESPONSE');
      assert.equal(c4.errors[0].streamDiagnostics.lastStatus, 'incomplete');
      assert.equal(c4.errors[0].requestId, 'st39-incomplete-04');

      // 5. interaction.completed with cancelled status
      const c5 = await runCase('st39-cancelled-05', [
        { event_type: 'interaction.created' },
        { event_type: 'interaction.completed', interaction: { id: 'i3', status: 'cancelled' } }
      ]);
      assert.equal(c5.sse.find((x) => x.ev === 'error').data.code, 'STREAM_CANCELLED');
      assert.equal(c5.errors[0].streamDiagnostics.lastStatus, 'cancelled');

      // 6. budget_exceeded terminal status (via status_update + usage)
      const c6 = await runCase('st39-budget-06', [
        { event_type: 'interaction.created' },
        { event_type: 'interaction.status_update', interaction_id: 'i4', status: 'budget_exceeded', usage: { total_input_tokens: 120, total_thought_tokens: 800 } },
        { event_type: 'interaction.completed', interaction: { id: 'i4', status: 'budget_exceeded' } }
      ]);
      const e6 = c6.sse.find((x) => x.ev === 'error');
      assert.equal(e6.data.code, 'BUDGET_EXCEEDED');
      assert.equal(e6.data.retryable, false);
      assert.equal(c6.errors[0].streamDiagnostics.usage.total_thought_tokens, 800);

      // 7. Thought-only / non-text stream
      const c7 = await runCase('st39-thought-only-07', [
        { event_type: 'interaction.created' },
        { event_type: 'step.delta', index: 0, delta: { type: 'thought_summary', content: { type: 'text', text: 'internal reasoning' } } },
        { event_type: 'step.delta', index: 0, delta: { type: 'thought_signature' } },
        { event_type: 'interaction.completed', interaction: { id: 'i5', status: 'completed' } }
      ]);
      assert.equal(c7.sse.find((x) => x.ev === 'error').data.code, 'EMPTY_RESPONSE');
      assert.equal(c7.errors[0].errorMessage, 'Stream completed with non-text events only');
      assert.equal(c7.errors[0].streamDiagnostics.thoughtSummaryCount, 1);
      assert.equal(c7.errors[0].streamDiagnostics.nonTextDeltaCount, 2);
      assert.equal(c7.errors[0].streamDiagnostics.hasText, false);
      assert.ok(!JSON.stringify(c7.errors[0]).includes('internal reasoning'));

      // 8. Genuinely empty completed stream
      const c8 = await runCase('st39-empty-done-08', [
        { event_type: 'interaction.created' },
        { event_type: 'interaction.completed', interaction: { id: 'i6', status: 'completed' } }
      ]);
      assert.equal(c8.sse.find((x) => x.ev === 'error').data.code, 'EMPTY_RESPONSE');
      assert.equal(c8.errors[0].errorMessage, 'Stream completed without text delta');
      assert.equal(c8.errors[0].streamDiagnostics.lastStatus, 'completed');
      assert.equal(c8.errors[0].streamDiagnostics.eventCounts['interaction.completed'], 1);

      // 9. Normal successful stream with text deltas + completed status
      const c9 = await runCase('st39-happy-ok-09', [
        { event_type: 'interaction.created' },
        { event_type: 'step.delta', index: 0, delta: { type: 'text', text: 'Raises ' } },
        { event_type: 'step.delta', index: 0, delta: { type: 'text', text: 'apoapsis.' } },
        { event_type: 'interaction.completed', interaction: { id: 'i7', status: 'completed' } }
      ]);
      assert.equal(c9.errors.length, 0);
      assert.equal(c9.sse.find((x) => x.ev === 'meta').data.requestId, 'st39-happy-ok-09');
      assert.equal(c9.sse.filter((x) => x.ev === 'delta').map((x) => x.data.text).join(''), 'Raises apoapsis.');
      assert.equal(c9.sse.find((x) => x.ev === 'done').data.requestId, 'st39-happy-ok-09');
    } finally {
      console.warn = origWarn;
      console.error = origError;
      if (origGenaiEntry) require.cache[genaiPath] = origGenaiEntry;
      else delete require.cache[genaiPath];
      if (origAiEntry) require.cache[aiModulePath] = origAiEntry;
      else delete require.cache[aiModulePath];
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      else delete process.env.GEMINI_API_KEY;
    }
  });

  test('frontend askOrbitalAnalystStream does not fire a second request after explicit server streaming error', async () => {
    const path = require('node:path');
    const { pathToFileURL } = await import('node:url');
    const { register } = await import('node:module');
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
    const { askOrbitalAnalystStream } = await import(
      pathToFileURL(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/orbital-core.js')).href
    );
    const origFetch = globalThis.fetch;

    const sseResponse = (chunks, requestId = 'fe-req-01') => new Response(
      new ReadableStream({
        start(ctrl) {
          const enc = new TextEncoder();
          for (const c of chunks) ctrl.enqueue(enc.encode(c));
          ctrl.close();
        }
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream', 'X-Request-Id': requestId } }
    );

    try {
      // 1. Explicit SSE EMPTY_RESPONSE -> exactly 1 fetch, original error preserved
      let urls = [];
      globalThis.fetch = async (url) => {
        urls.push(String(url));
        return sseResponse([
          'event: meta\ndata: {"requestId":"fe-empty-01"}\n\n',
          'event: error\ndata: {"error":"The AI model returned an empty response. Please retry.","code":"EMPTY_RESPONSE","retryable":true,"requestId":"fe-empty-01"}\n\n'
        ], 'fe-empty-01');
      };
      await assert.rejects(
        () => askOrbitalAnalystStream({ mode: 'trajectory', question: 'Q?' }),
        (err) => err.code === 'EMPTY_RESPONSE' && err.requestId === 'fe-empty-01'
      );
      assert.deepEqual(urls, ['/api/ai/stream']);

      // 2. Explicit SSE SERVICE_UNAVAILABLE -> exactly 1 fetch
      urls = [];
      globalThis.fetch = async (url) => {
        urls.push(String(url));
        return sseResponse([
          'event: error\ndata: {"error":"Unavailable","code":"SERVICE_UNAVAILABLE","retryable":true,"requestId":"fe-503-01"}\n\n'
        ], 'fe-503-01');
      };
      await assert.rejects(
        () => askOrbitalAnalystStream({ mode: 'trajectory', question: 'Q?' }),
        (err) => err.code === 'SERVICE_UNAVAILABLE'
      );
      assert.deepEqual(urls, ['/api/ai/stream']);

      // 3. Structured non-SSE 504 TIMEOUT -> exactly 1 fetch
      urls = [];
      globalThis.fetch = async (url) => {
        urls.push(String(url));
        return new Response(
          JSON.stringify({ error: 'Timed out', code: 'TIMEOUT', retryable: true, requestId: 'fe-504-01' }),
          { status: 504, headers: { 'Content-Type': 'application/json' } }
        );
      };
      await assert.rejects(
        () => askOrbitalAnalystStream({ mode: 'trajectory', question: 'Q?' }),
        (err) => err.code === 'TIMEOUT'
      );
      assert.deepEqual(urls, ['/api/ai/stream']);

      // 4. Early unexpected EOF (no error, no done) falls back once; fallback failure is surfaced (not swallowed)
      urls = [];
      globalThis.fetch = async (url) => {
        urls.push(String(url));
        if (String(url).includes('/api/ai/stream')) {
          return sseResponse(['event: meta\ndata: {"requestId":"fe-eof-01"}\n\n'], 'fe-eof-01');
        }
        return new Response(
          JSON.stringify({ error: 'Upstream unavailable', code: 'SERVICE_UNAVAILABLE', retryable: true }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      };
      await assert.rejects(
        () => askOrbitalAnalystStream({ mode: 'trajectory', question: 'Q?' }),
        (err) => err.code === 'SERVICE_UNAVAILABLE'
      );
      assert.deepEqual(urls, ['/api/ai/stream', '/api/ai/analyze']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('opt-in 429 fallback model (server/ai.js)', () => {
  const { execFileSync } = require('node:child_process');
  const path = require('node:path');
  const aiPath = path.resolve(import.meta.dirname, '../server/ai.js');
  const probe = (env) => {
    const out = execFileSync(process.execPath, ['-e',
      `console.log(JSON.stringify(require(${JSON.stringify(aiPath)}).FALLBACK_MODEL))`], {
      env: { PATH: process.env.PATH, ...env },
      encoding: 'utf8'
    });
    return JSON.parse(out.trim());
  };

  test('fallback is disabled by default when GEMINI_FALLBACK_MODEL is unset', () => {
    assert.equal(probe({}), null);
  });

  test('fallback is disabled when GEMINI_FALLBACK_MODEL is blank or whitespace', () => {
    assert.equal(probe({ GEMINI_FALLBACK_MODEL: '' }), null);
    assert.equal(probe({ GEMINI_FALLBACK_MODEL: '   ' }), null);
  });

  test('fallback model is read from GEMINI_FALLBACK_MODEL when explicitly set', () => {
    assert.equal(probe({ GEMINI_FALLBACK_MODEL: '  gemini-3.5-flash-lite ' }), 'gemini-3.5-flash-lite');
  });

  test('only HTTP 429 is eligible for fallback; other statuses are not', () => {
    assert.equal(ai.extractUpstreamStatus({ status: 429 }), 429);
    assert.notEqual(ai.extractUpstreamStatus({ status: 503 }), 429);
    assert.notEqual(ai.extractUpstreamStatus({ status: 400 }), 429);
  });
});
