const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const compression = require('compression');
const ommHandler = require('./orbital-debris-site/api/omm.js');
const tleHandler = require('./orbital-debris-site/api/tle.js');
const { ensureCatalogue, ensureSocrates, getStatus } = require('./server/keeptrack.js');
const { handleAnalyze, resolveRequestId } = require('./server/ai.js');
const { router: authRouter, isJwtSecretConfigured } = require('./server/auth.js');
const { getPool } = require('./server/database.js');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const STATIC_DIR = path.join(__dirname, 'orbital-debris-site');

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    const accept = String(req.headers.accept || '');
    const ct = String(res.getHeader('Content-Type') || '');
    const urlPath = String(req.originalUrl || req.path || '');
    if (req.path === '/api/ai/stream' || /\/api\/ai\/stream\b/.test(urlPath) || /text\/event-stream/i.test(accept) || /text\/event-stream/i.test(ct)) {
      return false;
    }
    return compression.filter(req, res);
  }
}));

// Security headers + basic hardening
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Configurable CORS allowlist (only emits ACAO for explicitly allowed cross-origins; never wildcard on POST)
function getAllowedOrigins() {
  const raw = process.env.ALLOWED_ORIGINS || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
}

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin ? String(req.headers.origin).replace(/\/+$/, '') : '';
  if (origin) {
    const allowed = getAllowedOrigins();
    const isSameOrigin = (() => {
      try {
        const host = req.headers['x-forwarded-host'] || req.headers.host || '';
        return Boolean(host && new URL(origin).host === String(host).split(',')[0].trim());
      } catch {
        return false;
      }
    })();
    if (isSameOrigin || allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-None-Match');
      res.setHeader('Access-Control-Expose-Headers', 'ETag, X-Orbital-Source, X-Orbital-Cache, X-Orbital-Refresh-Cooldown, X-Orbital-Partial, X-Orbital-Total, X-Orbital-Fetch-Ms');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    } else if (req.method === 'OPTIONS') {
      res.status(403).end();
      return;
    }
  }
  next();
});

// Block access to server internals, config, archives, dev artifacts, and dotfiles
app.use((req, res, next) => {
  const lower = req.path.toLowerCase();
  if (
    lower === '/package.json' ||
    lower === '/package-lock.json' ||
    lower === '/bun.lock' ||
    lower === '/readme.md' ||
    lower === '/deployment.md' ||
    lower === '/vercel.json' ||
    lower === '/metadata.json' ||
    lower === '/server.js' ||
    lower.startsWith('/server/') ||
    lower.startsWith('/database/') ||
    lower.startsWith('/tests/') ||
    lower.startsWith('/.env') ||
    /\/\.[^/]+/.test(lower) ||
    /\.(?:zip|tar|tgz|tar\.gz|gz|7z|rar|sql|bak|orig|old|patch|log|db|sqlite|sqlite3)$/.test(lower)
  ) {
    res.status(404).end('Not found');
    return;
  }
  next();
});

// Throttle forced catalogue refreshes to respect KeepTrack API limits
let lastForcedRefreshMs = 0;
const FORCED_REFRESH_COOLDOWN_MS = 60 * 1000;

app.get('/api/health', (_req, res) => {
  const st = getStatus();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    keepTrackConfigured: st.keepTrackConfigured,
    geminiConfigured: st.geminiConfigured,
    databaseConfigured: Boolean(getPool()),
    authConfigured: Boolean(getPool() && isJwtSecretConfigured()),
    source: st.source,
    totalObjects: st.totalObjects,
    cacheAgeSeconds: st.cacheAgeSeconds,
    payloadBytesRaw: st.payloadBytesRaw,
    payloadBytesGzip: st.payloadBytesGzip
  });
});

app.get('/api/catalogue/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getStatus());
});

app.get('/api/catalogue/summary', async (_req, res) => {
  try {
    const cache = await ensureCatalogue(false);
    if (!cache?.summary) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).json({
        error: 'Catalogue summary is currently unavailable.',
        catalogueState: 'failed',
        isReady: false,
        isPending: false
      });
      return;
    }
    const total = Number(cache.summary.totalObjects);
    const catalogueState = Number.isFinite(total) && total > 0 ? 'ready' : 'empty';
    const retrievedAt = cache.retrievedAt || cache.fetchedAt || cache.summary.retrievedAt || cache.summary.fetchedAt || null;
    const revalidatedAt = cache.revalidatedAt ?? cache.summary.revalidatedAt ?? null;
    const sourceUpdatedAt = cache.sourceUpdatedAt ?? cache.summary.sourceUpdatedAt ?? null;
    const sourceUpdatedAtSource = cache.sourceUpdatedAtSource ?? cache.summary.sourceUpdatedAtSource ?? (sourceUpdatedAt ? 'unknown' : 'unavailable');
    const snapshotId = cache.snapshotId ?? cache.summary.snapshotId ?? null;
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.setHeader('X-Orbital-Cache', cache.lastCacheHit ? 'HIT' : 'MISS');
    res.setHeader('X-Orbital-Source', cache.source || 'unknown');
    res.json({
      ...cache.summary,
      catalogueState,
      isReady: catalogueState === 'ready',
      isPending: false,
      snapshotId,
      retrievedAt,
      fetchedAt: retrievedAt,
      revalidatedAt,
      sourceUpdatedAt,
      sourceUpdatedAtSource,
      cacheHit: cache.lastCacheHit
    });
  } catch (error) {
    console.error('Catalogue summary error:', error);
    res.status(502).json({
      error: 'Unable to load orbital catalogue summary.',
      catalogueState: 'failed',
      isReady: false,
      isPending: false
    });
  }
});

app.get('/api/catalogue/preview', async (req, res) => {
  try {
    const cache = await ensureCatalogue(false);
    const payload = cache.previewPayload || cache.cataloguePayload;
    if (!payload) {
      res.status(502).json({ error: 'Catalogue preview is currently unavailable.' });
      return;
    }
    const baseEtag = cache.etag || `"${crypto.createHash('sha1').update(`${cache.source}:${cache.fetchedAt}`).digest('hex').slice(0, 16)}"`;
    const etag = baseEtag.replace(/^W\//i, '').replace(/^"|"$/g, '');
    const previewEtag = `"p-${etag}"`;
    const reqIfNoneMatch = req.headers['if-none-match'];
    const totalCount = cache.summary?.totalObjects ?? cache.previewCount ?? 0;
    const isPartial = Boolean(cache.previewCount && totalCount > cache.previewCount);

    res.setHeader('ETag', previewEtag);
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.setHeader('X-Orbital-Source', cache.source || 'unknown');
    res.setHeader('X-Orbital-Cache', cache.lastCacheHit ? 'HIT' : 'MISS');
    res.setHeader('X-Orbital-Partial', isPartial ? 'true' : 'false');
    res.setHeader('X-Orbital-Total', String(totalCount));
    if (cache.lastFetchDurationMs !== null) {
      res.setHeader('X-Orbital-Fetch-Ms', String(cache.lastFetchDurationMs));
    }

    if (reqIfNoneMatch && reqIfNoneMatch.replace(/^W\//i, '') === previewEtag) {
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Vary', 'Accept-Encoding');
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const gz = cache.previewGzip || cache.catalogueGzip;
    if (gz && /\bgzip\b/i.test(acceptEncoding)) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(gz.length));
      res.end(gz);
      return;
    }
    res.send(payload);
  } catch (error) {
    console.error('Catalogue preview error:', error);
    res.status(502).json({ error: 'Unable to load orbital catalogue preview.' });
  }
});

app.get('/api/catalogue', async (req, res) => {
  try {
    const wantRefresh = req.query.refresh === '1';
    const now = Date.now();
    const allowForce = wantRefresh && (now - lastForcedRefreshMs >= FORCED_REFRESH_COOLDOWN_MS);
    if (allowForce) lastForcedRefreshMs = now;

    const cache = await ensureCatalogue(allowForce);
    const payload = cache.cataloguePayload;
    if (!payload) {
      res.status(502).json({ error: 'Catalogue dataset is currently unavailable.' });
      return;
    }

    const etag = cache.etag || `"${crypto.createHash('sha1').update(`${cache.source}:${cache.fetchedAt}`).digest('hex').slice(0, 16)}"`;
    const reqIfNoneMatch = req.headers['if-none-match'];
    const totalCount = cache.summary?.totalObjects ?? 0;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.setHeader('X-Orbital-Source', cache.source || 'unknown');
    res.setHeader('X-Orbital-Cache', cache.lastCacheHit ? 'HIT' : 'MISS');
    res.setHeader('X-Orbital-Partial', 'false');
    res.setHeader('X-Orbital-Total', String(totalCount));
    if (cache.lastFetchDurationMs !== null) {
      res.setHeader('X-Orbital-Fetch-Ms', String(cache.lastFetchDurationMs));
    }
    if (wantRefresh && !allowForce) {
      res.setHeader('X-Orbital-Refresh-Cooldown', String(Math.ceil((FORCED_REFRESH_COOLDOWN_MS - (now - lastForcedRefreshMs)) / 1000)));
    }

    if (reqIfNoneMatch && reqIfNoneMatch.replace(/^W\//, '') === etag.replace(/^W\//, '')) {
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Vary', 'Accept-Encoding');
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (cache.catalogueGzip && /\bgzip\b/i.test(acceptEncoding)) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(cache.catalogueGzip.length));
      // Bypass compression middleware double-encoding
      res.end(cache.catalogueGzip);
      return;
    }
    res.send(payload);
  } catch (error) {
    console.error('Catalogue fetch error:', error);
    res.status(502).json({ error: 'Unable to load orbital catalogue.' });
  }
});

app.get('/api/socrates', async (_req, res) => {
  try {
    const data = await ensureSocrates();
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
    res.json(data);
  } catch (error) {
    console.error('SOCRATES route error:', error);
    res.status(502).json({ error: 'Unable to load SOCRATES conjunction data.' });
  }
});

// Account, profile and saved-scenario API (PostgreSQL-backed, optional).
app.use('/api/auth', authRouter);

// Simple sliding-window rate limiter for AI endpoint (20 req / 10 min per IP)
const aiRateBuckets = new Map();
const AI_WINDOW_MS = 10 * 60 * 1000;
const AI_MAX_PER_WINDOW = 20;

function checkAiRateLimit(req, res, next) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = aiRateBuckets.get(key);
  if (!entry || now - entry.start > AI_WINDOW_MS) {
    aiRateBuckets.set(key, { start: now, count: 1 });
    if (aiRateBuckets.size > 500) {
      for (const [k, v] of aiRateBuckets.entries()) {
        if (now - v.start > AI_WINDOW_MS) aiRateBuckets.delete(k);
      }
    }
    next();
    return;
  }
  entry.count += 1;
  if (entry.count > AI_MAX_PER_WINDOW) {
    const requestId = resolveRequestId(req);
    const retryAfterSec = Math.max(1, Math.ceil((entry.start + AI_WINDOW_MS - now) / 1000));
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: 'AI analyst rate limit reached. Please wait a few minutes and try again.',
      code: 'RATE_LIMIT',
      retryable: true,
      retryAfterSeconds: retryAfterSec,
      requestId
    });
    return;
  }
  next();
}

app.use('/api/ai', express.json({ limit: '64kb' }));
app.use('/api/ai', (err, _req, res, next) => {
  if (!err) { next(); return; }
  if (err.type === 'entity.too.large' || err.status === 413) {
    res.status(413).json({ error: 'Request payload is too large (max 64 KB).', code: 'PAYLOAD_TOO_LARGE', retryable: false });
    return;
  }
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    res.status(400).json({ error: 'Malformed JSON request body.', code: 'INVALID_JSON', retryable: false });
    return;
  }
  res.status(400).json({ error: 'Invalid request body.', code: 'INVALID_BODY', retryable: false });
});
app.post('/api/ai/analyze', checkAiRateLimit, (req, res) => {
  handleAnalyze(req, res);
});
app.post('/api/ai/stream', checkAiRateLimit, (req, res) => {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    req.body = { ...req.body, stream: true };
  }
  handleAnalyze(req, res);
});
app.all(['/api/ai/analyze', '/api/ai/stream'], (_req, res) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({ error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED', retryable: false });
});

app.all('/api/omm', (req, res) => ommHandler(req, res));
app.all('/api/tle', (req, res) => tleHandler(req, res));
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

for (const route of ['visualiser', 'traffic-analysis', 'trajectory-lab', 'data-observatory', 'sustainability-observatory']) {
  app.get([`/${route}`, `/${route}/`], (_req, res) => {
    res.sendFile(path.join(STATIC_DIR, route, 'index.html'));
  });
}

for (const assetPrefix of ['/assets/video', '/assets/textures', '/assets/vendor']) {
  app.use(assetPrefix, express.static(path.join(STATIC_DIR, assetPrefix), {
    dotfiles: 'deny',
    maxAge: '1d',
    immutable: true
  }));
}

app.use(express.static(STATIC_DIR, { dotfiles: 'deny', index: ['index.html'] }));

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`ORBITAL server listening on http://${HOST}:${PORT}`);
    // Pre-warm orbital catalogue in the background so first visitor gets instant cached response
    ensureCatalogue(false).catch((err) => {
      console.warn('Background catalogue pre-warm failed:', err?.message || err);
    });
  });
}

module.exports = app;
