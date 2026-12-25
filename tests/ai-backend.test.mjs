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
  test('ALLOWED_MODES covers all 8 supported analysis modes', () => {
    const expected = ['visualiser', 'traffic', 'trajectory', 'object', 'conjunction', 'lab', 'sustainability', 'general'];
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

      // 6. Timeout ceilings remain unchanged
      const src = fs.readFileSync(path.resolve(process.cwd(), 'server/ai.js'), 'utf8');
      assert.match(src, /setTimeout\(\(\) => \{\s*abortController\.abort\(new Error\('Upstream AI stream timeout'\)\);\s*\}, 48000\);/);
      assert.match(src, /setTimeout\(\(\) => abortController\.abort\(new Error\('Upstream AI request timeout'\)\), 28000\);/);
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
