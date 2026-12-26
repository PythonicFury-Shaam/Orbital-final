// Frontend askOrbitalAnalystStream: verifies how the browser client handles the
// streaming route and when (if ever) it issues a non-streaming fallback request.
// fetch is mocked; no network. Mirrors the satellite.js resolver setup used in ai-backend.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'node:module';

let askOrbitalAnalystStream;
const origFetch = globalThis.fetch;

before(async () => {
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
  ({ askOrbitalAnalystStream } = await import(
    pathToFileURL(path.resolve(process.cwd(), 'orbital-debris-site/assets/js/orbital-core.js')).href
  ));
});

after(() => {
  globalThis.fetch = origFetch;
});

const enc = new TextEncoder();
const sseBlock = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

function sseResponse(blocks, requestId = 'fe-test-req') {
  return new Response(
    new ReadableStream({
      start(ctrl) {
        for (const b of blocks) ctrl.enqueue(enc.encode(b));
        ctrl.close();
      }
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream', 'X-Request-Id': requestId } }
  );
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

// Installs a fetch mock that records every call. `handler(url, init, n)` returns a Response.
function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init, calls.length);
  };
  return calls;
}

const ask = (extra = {}) => askOrbitalAnalystStream({
  mode: 'general',
  question: 'Summarise the top risk.',
  ...extra
});

test('server error event before any meta -> one fetch, original code preserved, no fallback request', async () => {
  const calls = mockFetch(() => sseResponse([
    sseBlock('error', {
      error: 'AI rate limit reached upstream. Please wait briefly and retry.',
      code: 'RATE_LIMIT',
      retryable: true,
      requestId: 'fe-429-01'
    })
  ]));
  await assert.rejects(ask(), (err) => {
    assert.equal(err.code, 'RATE_LIMIT');
    assert.equal(err.requestId, 'fe-429-01');
    assert.equal(err.fromServerEvent, true);
    return true;
  });
  assert.equal(calls.length, 1, 'no second request after an explicit server error');
  assert.match(calls[0].url, /\/api\/ai\/stream$/);
});

test('meta then deltas then done -> streams the answer and reports the model that answered (fallback)', async () => {
  const calls = mockFetch(() => sseResponse([
    sseBlock('meta', { model: 'gemini-3.5-flash-lite', requestId: 'fe-ok-01' }),
    sseBlock('delta', { text: 'Prograde ' }),
    sseBlock('delta', { text: 'burn raises apoapsis.' }),
    sseBlock('done', { model: 'gemini-3.5-flash-lite', requestId: 'fe-ok-01', totalMs: 900 })
  ]));
  const metas = [];
  const deltas = [];
  const result = await ask({
    onMeta: (m) => metas.push(m),
    onDelta: (chunk, acc) => deltas.push(acc)
  });
  assert.equal(calls.length, 1);
  assert.equal(result.answer, 'Prograde burn raises apoapsis.');
  assert.equal(result.streamed, true);
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.equal(metas.length, 1);
  assert.equal(metas[0].model, 'gemini-3.5-flash-lite');
  assert.deepEqual(deltas, ['Prograde ', 'Prograde burn raises apoapsis.']);
});

test('stream error after a delta has arrived -> rejects with the server error, no fallback request', async () => {
  const calls = mockFetch(() => sseResponse([
    sseBlock('meta', { model: 'gemini-helium', requestId: 'fe-mid-01' }),
    sseBlock('delta', { text: 'Partial answer' }),
    sseBlock('error', { error: 'Upstream failed.', code: 'UPSTREAM_ERROR', retryable: true, requestId: 'fe-mid-01' })
  ]));
  await assert.rejects(ask(), (err) => {
    assert.equal(err.code, 'UPSTREAM_ERROR');
    return true;
  });
  assert.equal(calls.length, 1, 'partial stream is never replaced by a second request');
});

test('stream closes early with no text and no done (before 10s) -> one JSON fallback to /api/ai/analyze, answer returned', async () => {
  const calls = mockFetch((url) => {
    if (/\/api\/ai\/stream$/.test(url)) {
      return sseResponse([sseBlock('meta', { model: 'gemini-helium', requestId: 'fe-eof-01' })]);
    }
    return jsonResponse(200, { answer: 'Fallback answer.', model: 'gemini-3.5-flash-lite', requestId: 'fe-eof-01' });
  });
  const result = await ask();
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/api\/ai\/stream$/);
  assert.match(calls[1].url, /\/api\/ai\/analyze$/);
  assert.equal(result.answer, 'Fallback answer.');
  assert.equal(result.streamed, false);
  assert.equal(result.model, 'gemini-3.5-flash-lite');
});

test('JSON 429 from the streaming route -> rejects with RATE_LIMIT, no fallback request', async () => {
  const calls = mockFetch(() => jsonResponse(429, {
    error: 'AI rate limit reached upstream. Please wait briefly and retry.',
    code: 'RATE_LIMIT',
    retryable: true,
    requestId: 'fe-429-json'
  }));
  await assert.rejects(ask(), (err) => {
    assert.equal(err.code, 'RATE_LIMIT');
    assert.equal(err.retryable, true);
    assert.equal(err.requestId, 'fe-429-json');
    return true;
  });
  assert.equal(calls.length, 1);
});

test('user abort mid-stream -> rejects with AbortError and issues no fallback request', async () => {
  const calls = mockFetch((url, init) => {
    const signal = init.signal;
    let ctrl;
    const body = new ReadableStream({
      start(c) {
        ctrl = c;
        c.enqueue(enc.encode(sseBlock('meta', { model: 'gemini-helium' })));
        c.enqueue(enc.encode(sseBlock('delta', { text: 'Start' })));
        signal.addEventListener('abort', () => c.error(signal.reason ?? new DOMException('Aborted', 'AbortError')));
      }
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  });
  const controller = new AbortController();
  await assert.rejects(
    ask({
      signal: controller.signal,
      onDelta: () => controller.abort(new DOMException('User cancelled', 'AbortError'))
    }),
    (err) => err.name === 'AbortError'
  );
  assert.equal(calls.length, 1, 'no fallback after the user cancels');
});

test('server RATE_LIMIT error carries explicit retryAfterSeconds to the caller', async () => {
  const calls = mockFetch(() => sseResponse([
    sseBlock('error', {
      error: 'AI rate limit reached upstream. Please wait briefly and retry.',
      code: 'RATE_LIMIT',
      retryable: true,
      retryAfterSeconds: 30,
      requestId: 'fe-429-ra'
    })
  ]));
  await assert.rejects(ask(), (err) => {
    assert.equal(err.code, 'RATE_LIMIT');
    assert.equal(err.retryAfterSeconds, 30);
    return true;
  });
  assert.equal(calls.length, 1, 'explicit server error never triggers a hidden fallback');
});

test('client-side stream timeout rejects with TIMEOUT (not a user cancel) and issues no fallback request', async () => {
  const origSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...args) => {
    if (ms === 52000) return origSetTimeout(fn, 10, ...args);
    return origSetTimeout(fn, ms, ...args);
  };
  const calls = mockFetch((_url, init) => new Promise((_resolve, reject) => {
    const onAbort = () => {
      const err = new DOMException('Aborted', 'AbortError');
      reject(err);
    };
    if (init.signal.aborted) onAbort();
    else init.signal.addEventListener('abort', onAbort, { once: true });
  }));
  try {
    await assert.rejects(ask(), (err) => {
      assert.equal(err.code, 'TIMEOUT');
      assert.equal(err.retryable, true);
      assert.notEqual(err.name, 'AbortError');
      assert.match(err.message, /timed out/i);
      return true;
    });
    assert.equal(calls.length, 1, 'timeout is not retried with a second backend request');
  } finally {
    globalThis.setTimeout = origSetTimeout;
  }
});
