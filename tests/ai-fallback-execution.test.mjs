// Executes the opt-in GEMINI_FALLBACK_MODEL 429 path in server/ai.js against a mocked
// @google/genai client. No network, no API key: every model call is scripted here.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const aiPath = require.resolve('../server/ai.js');
const genaiPath = require.resolve('@google/genai');

const PRIMARY = 'gemini-helium';
const FALLBACK = 'gemini-3.5-flash-lite';
const MODE = 'trajectory'; // not catalogue-scoped, so no keeptrack warm-up

function makeError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}
const rateLimited = () => makeError(429, 'RESOURCE_EXHAUSTED');

function okStream(text) {
  return (async function* () {
    yield { event_type: 'interaction.created' };
    yield { event_type: 'step.delta', delta: { type: 'text', text } };
    yield { event_type: 'interaction.completed' };
  })();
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

// Parse SSE text into [{ event, data }] so assertions read the real payloads.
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

// Loads a fresh server/ai.js with GEMINI_FALLBACK_MODEL set (it is read at module load)
// and a scripted SDK. `script(model, params)` returns the model's result or throws.
async function withFallbackAi({ fallback, script }, fn) {
  const calls = [];
  class MockGoogleGenAI {
    constructor() {
      this.interactions = {
        create: async (params, options) => {
          calls.push({ model: params.model, stream: Boolean(params.stream), retries: options?.retries });
          return script(params.model, params, calls.length);
        }
      };
    }
  }
  const prev = {
    key: process.env.GEMINI_API_KEY,
    fb: process.env.GEMINI_FALLBACK_MODEL,
    genai: require.cache[genaiPath],
    ai: require.cache[aiPath]
  };
  process.env.GEMINI_API_KEY = 'test-only-key';
  if (fallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL;
  else process.env.GEMINI_FALLBACK_MODEL = fallback;
  require.cache[genaiPath] = { id: genaiPath, filename: genaiPath, loaded: true, exports: { GoogleGenAI: MockGoogleGenAI } };
  delete require.cache[aiPath];
  const ai = require(aiPath);

  // Capture structured log lines emitted by logAiEvent (console.error / console.warn).
  const logs = [];
  const origErr = console.error;
  const origWarn = console.warn;
  console.error = (s) => logs.push({ level: 'error', ...JSON.parse(s) });
  console.warn = (s) => logs.push({ level: 'warn', ...JSON.parse(s) });
  try {
    return await fn({ ai, calls, logs });
  } finally {
    console.error = origErr;
    console.warn = origWarn;
    if (prev.key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prev.key;
    if (prev.fb === undefined) delete process.env.GEMINI_FALLBACK_MODEL; else process.env.GEMINI_FALLBACK_MODEL = prev.fb;
    if (prev.genai) require.cache[genaiPath] = prev.genai; else delete require.cache[genaiPath];
    if (prev.ai) require.cache[aiPath] = prev.ai; else delete require.cache[aiPath];
  }
}

const streamReq = (requestId) => ({
  body: { mode: MODE, question: 'Effect of prograde burn?', stream: true },
  headers: { accept: 'text/event-stream', 'x-request-id': requestId }
});
const jsonReq = (requestId) => ({
  body: { mode: MODE, question: 'Effect of prograde burn?' },
  headers: { 'x-request-id': requestId }
});

describe('429 fallback execution: streaming route (/api/ai/stream)', () => {
  test('primary 429 -> fallback is called once and its response is streamed with the fallback model reported', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: (model) => (model === PRIMARY ? (() => { throw rateLimited(); })() : okStream('Fallback answer.'))
    }, async ({ ai, calls, logs }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('fb-stream-req-1'), res);

      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, FALLBACK]);
      assert.ok(calls.every((c) => c.stream === true), 'both attempts are streaming requests');
      assert.ok(calls.every((c) => c.retries?.strategy === 'none'), 'SDK-level retries stay disabled on both attempts');

      const events = parseSse(res.text());
      const names = events.map((e) => e.event);
      assert.deepEqual(names, ['meta', 'delta', 'done'], 'meta once, then one delta, then done; no error event');
      const meta = events.find((e) => e.event === 'meta').data;
      assert.equal(meta.model, FALLBACK, 'meta reports the model that actually answered');
      assert.equal(meta.requestId, 'fb-stream-req-1');
      const text = events.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
      assert.equal(text, 'Fallback answer.');
      const done = events.find((e) => e.event === 'done').data;
      assert.equal(done.model, FALLBACK);
      assert.equal(done.requestId, 'fb-stream-req-1');
      assert.equal(logs.filter((l) => l.level === 'error').length, 0, 'successful fallback logs no error');
    });
  });

  test('primary success -> fallback is never called (streaming)', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: () => okStream('Primary answer.')
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('primary-ok-stream-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY]);
      const events = parseSse(res.text());
      assert.equal(events.find((e) => e.event === 'meta').data.model, PRIMARY);
      assert.equal(events.find((e) => e.event === 'done').data.model, PRIMARY);
    });
  });

  test('primary non-429 error (400) -> fallback is never called and the error is surfaced as SSE', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: () => { throw makeError(400, 'INVALID_ARGUMENT: bad request'); }
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('bad-req-stream-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY], 'exactly one primary attempt, no fallback');
      const events = parseSse(res.text());
      assert.equal(events.some((e) => e.event === 'meta'), false, 'no meta before a failed upstream open');
      const err = events.find((e) => e.event === 'error').data;
      assert.notEqual(err.code, 'RATE_LIMIT');
      assert.equal(err.requestId, 'bad-req-stream-1');
    });
  });

  test('primary 503 (transient) -> retried on the PRIMARY model only, never the fallback', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: (model, _p, n) => (n === 1 ? (() => { throw makeError(503, 'UNAVAILABLE'); })() : okStream('Retried.'))
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('retry-503-stream-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, PRIMARY]);
      const events = parseSse(res.text());
      assert.equal(events.find((e) => e.event === 'meta').data.model, PRIMARY);
    });
  });

  test('primary 503 then 429 -> the 429 still triggers the fallback (streaming), which is streamed and reported', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: (model, _p, n) => {
        if (n === 1) throw makeError(503, 'UNAVAILABLE');
        if (n === 2) throw rateLimited();
        return okStream('Fallback after retry.');
      }
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('503-then-429-stream-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, PRIMARY, FALLBACK]);
      const events = parseSse(res.text());
      assert.equal(events.find((e) => e.event === 'meta').data.model, FALLBACK);
      assert.equal(events.some((e) => e.event === 'error'), false);
    });
  });

  test('primary 429 and fallback 429 -> exactly two attempts, no further retries, error reports fallback model', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: () => { throw rateLimited(); }
    }, async ({ ai, calls, logs }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('both-429-stream-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, FALLBACK], 'bounded: no third request');
      const events = parseSse(res.text());
      assert.equal(events.some((e) => e.event === 'meta'), false, 'no meta, since no model ever opened a stream');
      const err = events.find((e) => e.event === 'error').data;
      assert.equal(err.code, 'RATE_LIMIT');
      assert.equal(err.requestId, 'both-429-stream-1');
      assert.equal(res.writableEnded, true);
      const logged = logs.find((l) => l.event === 'ai_analyst_error');
      assert.ok(logged, 'final failure is logged');
      assert.equal(logged.model, FALLBACK, 'log names the model that failed last');
      assert.equal(logged.errorCode, 'RATE_LIMIT');
      assert.equal(logged.httpStatus, 429);
      assert.equal(logged.requestId, 'both-429-stream-1');
      assert.equal(logged.route, '/api/ai/stream');
    });
  });

  test('primary 429 and fallback 503 -> fallback is not retried a third time', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: (model) => (model === PRIMARY ? (() => { throw rateLimited(); })() : (() => { throw makeError(503, 'UNAVAILABLE'); })())
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('fb-503-stream-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, FALLBACK]);
      assert.equal(parseSse(res.text()).find((e) => e.event === 'error').data.requestId, 'fb-503-stream-1');
    });
  });
});

describe('429 fallback execution: non-streaming route (/api/ai/analyze)', () => {
  test('primary 429 -> fallback is called once and its answer is returned with the fallback model reported', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: (model) => (model === PRIMARY ? (() => { throw rateLimited(); })() : { output_text: 'Fallback JSON answer.' })
    }, async ({ ai, calls, logs }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(jsonReq('fb-json-req-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, FALLBACK]);
      assert.ok(calls.every((c) => c.stream === false));
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonBody.answer, 'Fallback JSON answer.');
      assert.equal(res.jsonBody.model, FALLBACK, 'response reports the model that answered');
      assert.equal(res.jsonBody.requestId, 'fb-json-req-1');
      assert.equal(logs.filter((l) => l.level === 'error').length, 0);
    });
  });

  test('primary success -> fallback is never called (non-streaming)', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: () => ({ output_text: 'Primary JSON answer.' })
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(jsonReq('primary-ok-json-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY]);
      assert.equal(res.jsonBody.model, PRIMARY);
      assert.equal(res.jsonBody.answer, 'Primary JSON answer.');
    });
  });

  test('primary non-429 error (400) -> fallback is never called', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: () => { throw makeError(400, 'INVALID_ARGUMENT: bad request'); }
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(jsonReq('bad-req-json-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY]);
      assert.notEqual(res.jsonBody.code, 'RATE_LIMIT');
      assert.equal(res.jsonBody.requestId, 'bad-req-json-1');
      assert.equal(res.jsonBody.answer, undefined);
    });
  });

  test('primary 503 then 429 -> the 429 still triggers the fallback (JSON), answered by fallback', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: (model, _p, n) => {
        if (n === 1) throw makeError(503, 'UNAVAILABLE');
        if (n === 2) throw rateLimited();
        return { output_text: 'Fallback after retry.' };
      }
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(jsonReq('503-then-429-json-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, PRIMARY, FALLBACK]);
      assert.equal(res.statusCode, 200);
      assert.equal(res.jsonBody.model, FALLBACK);
      assert.equal(res.jsonBody.answer, 'Fallback after retry.');
    });
  });

  test('primary 429 and fallback 429 -> exactly two attempts, 429 RATE_LIMIT returned, failure logged against fallback', async () => {
    await withFallbackAi({
      fallback: FALLBACK,
      script: () => { throw rateLimited(); }
    }, async ({ ai, calls, logs }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(jsonReq('both-429-json-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY, FALLBACK], 'bounded: no third request');
      assert.equal(res.statusCode, 429);
      assert.equal(res.jsonBody.code, 'RATE_LIMIT');
      assert.equal(res.jsonBody.requestId, 'both-429-json-1');
      assert.equal(res.jsonBody.answer, undefined);
      const logged = logs.find((l) => l.event === 'ai_analyst_error');
      assert.equal(logged.model, FALLBACK);
      assert.equal(logged.attempt, 2);
      assert.equal(logged.stream, false);
      assert.equal(logged.route, '/api/ai/analyze');
      assert.equal(logged.errorCode, 'RATE_LIMIT');
      assert.equal(logged.requestId, 'both-429-json-1');
    });
  });
});

describe('429 fallback execution: guard rails', () => {
  test('fallback disabled (GEMINI_FALLBACK_MODEL unset) -> a primary 429 makes exactly one call and is not retried elsewhere', async () => {
    await withFallbackAi({
      fallback: undefined,
      script: () => { throw rateLimited(); }
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(jsonReq('disabled-429-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY]);
      assert.equal(res.statusCode, 429);
      assert.equal(res.jsonBody.code, 'RATE_LIMIT');
    });
  });

  test('fallback set to the primary model itself -> no second request is made', async () => {
    await withFallbackAi({
      fallback: PRIMARY,
      script: () => { throw rateLimited(); }
    }, async ({ ai, calls }) => {
      const res = makeMockRes();
      await ai.handleAnalyze(streamReq('same-model-1'), res);
      assert.deepEqual(calls.map((c) => c.model), [PRIMARY]);
    });
  });
});
