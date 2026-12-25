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
  test('disables hidden SDK retry backoff and reports aborted stream as TIMEOUT instead of EMPTY_RESPONSE', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.resolve(process.cwd(), 'server/ai.js'), 'utf8');
    const disableMatches = src.match(/retries:\s*\{\s*strategy:\s*'none'\s*\}/g) || [];
    assert.equal(disableMatches.length, 2, 'both streaming and non-streaming interactions.create calls must disable hidden SDK retries');
    assert.match(src, /if \(abortController\.signal\.aborted\)[\s\S]*?else if \(!emittedAny\)/, 'stream abort must be reported before EMPTY_RESPONSE');
    assert.match(src, /setTimeout\(\(\) => \{\s*abortController\.abort\(new Error\('Upstream AI stream timeout'\)\);\s*\}, 48000\);/);
    assert.match(src, /setTimeout\(\(\) => abortController\.abort\(new Error\('Upstream AI request timeout'\)\), 28000\);/);
  });
});
