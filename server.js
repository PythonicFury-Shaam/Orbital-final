const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const compression = require('compression');
const ommHandler = require('./orbital-debris-site/api/omm.js');
const tleHandler = require('./orbital-debris-site/api/tle.js');
const { ensureCatalogue, ensureSocrates, getStatus } = require('./server/keeptrack.js');
const { handleAnalyze } = require('./server/ai.js');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const STATIC_DIR = path.join(__dirname, 'orbital-debris-site');

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression({ threshold: 1024 }));

// Security headers + basic hardening
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Block access to server internals, config, and dotfiles
app.use((req, res, next) => {
  const lower = req.path.toLowerCase();
  if (
    lower === '/package.json' ||
    lower === '/package-lock.json' ||
    lower === '/bun.lock' ||
    lower === '/readme.md' ||
    lower === '/metadata.json' ||
    lower === '/server.js' ||
    lower.startsWith('/server/') ||
    lower.startsWith('/.env') ||
    /\/\.[^/]+/.test(lower)
  ) {
    res.status(404).end('Not found');
    return;
  }
  next();
});

// Throttle forced catalogue refreshes to respect KeepTrack API limits
let lastForcedRefreshMs = 0;
const FORCED_REFRESH_COOLDOWN_MS = 60 * 1000;

app.get('/api/catalogue/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getStatus());
});

app.get('/api/catalogue/summary', async (_req, res) => {
  try {
    const cache = await ensureCatalogue(false);
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.setHeader('X-Orbital-Cache', cache.lastCacheHit ? 'HIT' : 'MISS');
    res.setHeader('X-Orbital-Source', cache.source || 'unknown');
    res.json({ ...cache.summary, cacheHit: cache.lastCacheHit });
  } catch (error) {
    console.error('Catalogue summary error:', error);
    res.status(502).json({ error: 'Unable to load orbital catalogue summary.' });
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
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.setHeader('X-Orbital-Source', cache.source || 'unknown');
    res.setHeader('X-Orbital-Cache', cache.lastCacheHit ? 'HIT' : 'MISS');
    if (wantRefresh && !allowForce) {
      res.setHeader('X-Orbital-Refresh-Cooldown', String(Math.ceil((FORCED_REFRESH_COOLDOWN_MS - (now - lastForcedRefreshMs)) / 1000)));
    }

    if (reqIfNoneMatch && reqIfNoneMatch.replace(/^W\//, '') === etag.replace(/^W\//, '')) {
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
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
    res.status(429).json({ error: 'AI analyst rate limit reached. Please wait a few minutes and try again.' });
    return;
  }
  next();
}

app.use('/api/ai', express.json({ limit: '64kb' }));
app.post('/api/ai/analyze', checkAiRateLimit, (req, res) => {
  handleAnalyze(req, res);
});
app.all('/api/ai/analyze', (_req, res) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({ error: 'Method not allowed' });
});

app.all('/api/omm', (req, res) => ommHandler(req, res));
app.all('/api/tle', (req, res) => tleHandler(req, res));
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

for (const route of ['visualiser', 'traffic-analysis', 'trajectory-lab']) {
  app.get([`/${route}`, `/${route}/`], (_req, res) => {
    res.sendFile(path.join(STATIC_DIR, route, 'index.html'));
  });
}

for (const assetPrefix of ['/assets/frames', '/assets/textures', '/assets/vendor']) {
  app.use(assetPrefix, express.static(path.join(STATIC_DIR, assetPrefix), {
    dotfiles: 'deny',
    maxAge: '1d',
    immutable: true
  }));
}

app.use(express.static(STATIC_DIR, { dotfiles: 'deny', index: ['index.html'] }));

app.listen(PORT, HOST, () => {
  console.log(`ORBITAL server listening on http://${HOST}:${PORT}`);
});
