const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getPool } = require('./database');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NUMERIC_ID_RE = /^\d{1,19}$/;
const BCRYPT_ROUNDS = 12;
const MAX_SCENARIO_BYTES = 200000;
const JWT_ISSUER = 'orbital-api';
const JWT_AUDIENCE = 'orbital-client';
const JWT_ALGORITHM = 'HS256';

// Precomputed valid bcrypt hash used to balance password verification timing when an email is not found.
let dummyPasswordHashPromise = null;
function getDummyPasswordHash() {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = bcrypt.hash('orbital-dummy-timing-equalizer-value', BCRYPT_ROUNDS);
  }
  return dummyPasswordHashPromise;
}

function getTokenTtl() {
  const raw = typeof process.env.JWT_EXPIRES_IN === 'string' ? process.env.JWT_EXPIRES_IN.trim() : '';
  return raw || '7d';
}

function isJwtSecretConfigured() {
  return typeof process.env.JWT_SECRET === 'string' && process.env.JWT_SECRET.length >= 32;
}

function requireDatabase(_req, res, next) {
  if (!getPool()) {
    return res.status(503).json({
      error: 'Account services are not configured. DATABASE_URL is required.',
      code: 'DATABASE_NOT_CONFIGURED'
    });
  }
  if (!isJwtSecretConfigured()) {
    return res.status(503).json({
      error: 'Account services are not configured. JWT_SECRET must contain at least 32 characters.',
      code: 'JWT_NOT_CONFIGURED'
    });
  }
  next();
}

function signToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!isJwtSecretConfigured()) {
    throw new Error('JWT_SECRET must contain at least 32 characters.');
  }
  return jwt.sign(
    { sub: String(user.id), email: user.email },
    secret,
    {
      algorithm: JWT_ALGORITHM,
      expiresIn: getTokenTtl(),
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    }
  );
}

function authRequired(req, res, next) {
  if (!isJwtSecretConfigured()) {
    return res.status(503).json({
      error: 'Account services are not configured. JWT_SECRET must contain at least 32 characters.',
      code: 'JWT_NOT_CONFIGURED'
    });
  }
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    });
    if (!payload || typeof payload !== 'object' || typeof payload.sub !== 'string' || !NUMERIC_ID_RE.test(payload.sub)) {
      return res.status(401).json({ error: 'Session is invalid or expired. Please sign in again.' });
    }
    req.auth = payload;
    next();
  } catch {
    return res.status(401).json({ error: 'Session is invalid or expired. Please sign in again.' });
  }
}

// Per-instance sliding-window rate limiter (note: on serverless platforms, pair with edge/Redis limits for global enforcement).
function createSlidingWindowLimiter({ windowMs, max, keyFn, message }) {
  const buckets = new Map();
  return function rateLimit(req, res, next) {
    const key = keyFn(req);
    if (!key) { next(); return; }
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || now - entry.start > windowMs) {
      buckets.set(key, { start: now, count: 1 });
      if (buckets.size > 1000) {
        for (const [k, v] of buckets.entries()) {
          if (now - v.start > windowMs) buckets.delete(k);
        }
      }
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: message,
        code: 'RATE_LIMIT',
        retryAfterSeconds: retryAfterSec
      });
      return;
    }
    next();
  };
}

const registerIpLimiter = createSlidingWindowLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyFn: (req) => `reg:${req.ip || 'unknown'}`,
  message: 'Too many registration attempts. Please wait a few minutes and try again.'
});

const loginIpLimiter = createSlidingWindowLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyFn: (req) => `login-ip:${req.ip || 'unknown'}`,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.'
});

const loginEmailLimiter = createSlidingWindowLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyFn: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email ? `login-email:${email}` : '';
  },
  message: 'Too many sign-in attempts for this account. Please wait a few minutes and try again.'
});

function jsonErrorHandler(maxLabel) {
  return (err, _req, res, next) => {
    if (!err) { next(); return; }
    if (err.type === 'entity.too.large' || err.status === 413) {
      res.status(413).json({ error: `Request payload is too large (max ${maxLabel}).`, code: 'PAYLOAD_TOO_LARGE' });
      return;
    }
    if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON request body.', code: 'INVALID_JSON' });
      return;
    }
    res.status(400).json({ error: 'Invalid request body.', code: 'INVALID_BODY' });
  };
}

const parseAuthJson = [express.json({ limit: '32kb' }), jsonErrorHandler('32 KB')];
const parseScenarioJson = [express.json({ limit: '256kb' }), jsonErrorHandler('256 KB')];

router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
router.use(requireDatabase);

router.post('/register', parseAuthJson, registerIpLimiter, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (name.length < 2 || name.length > 80 || /[\u0000-\u001F\u007F]/.test(name)) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 printable characters.' });
    }
    if (!EMAIL_RE.test(email) || email.length > 254 || /[\u0000-\u001F\u007F]/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 10 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Password must be at least 10 characters and no more than 72 UTF-8 bytes.' });
    }
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const { rows } = await getPool().query(
      'INSERT INTO orbital_users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, created_at',
      [name, email, hash]
    );
    const user = rows[0];
    return res.status(201).json({ user, token: signToken(user) });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    console.error('Registration error:', err.message);
    return res.status(500).json({ error: 'Unable to create account.' });
  }
});

router.post('/login', parseAuthJson, loginIpLimiter, loginEmailLimiter, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!EMAIL_RE.test(email) || email.length > 254 || !password || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const { rows } = await getPool().query(
      'SELECT id, name, email, password_hash, created_at FROM orbital_users WHERE email = $1',
      [email]
    );
    const user = rows[0];
    const hashToCompare = user ? user.password_hash : await getDummyPasswordHash();
    const match = await bcrypt.compare(password, hashToCompare);
    if (!user || !match) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const safeUser = { id: user.id, name: user.name, email: user.email, created_at: user.created_at };
    return res.json({ user: safeUser, token: signToken(safeUser) });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Unable to sign in.' });
  }
});

router.get('/me', authRequired, async (req, res) => {
  try {
    const { rows } = await getPool().query(
      'SELECT id, name, email, created_at FROM orbital_users WHERE id = $1',
      [req.auth.sub]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Account not found.' });
    return res.json({ user: rows[0] });
  } catch (err) {
    if (err.code === '22P02' || err.code === '22003') {
      return res.status(401).json({ error: 'Session is invalid or expired. Please sign in again.' });
    }
    console.error('Profile error:', err.message);
    return res.status(500).json({ error: 'Unable to load profile.' });
  }
});

router.get('/scenarios', authRequired, async (req, res) => {
  try {
    const { rows } = await getPool().query(
      'SELECT id, title, description, scenario_data, created_at, updated_at FROM orbital_scenarios WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100',
      [req.auth.sub]
    );
    return res.json({ scenarios: rows });
  } catch (err) {
    console.error('Scenario list error:', err.message);
    return res.status(500).json({ error: 'Unable to load saved scenarios.' });
  }
});

router.post('/scenarios', authRequired, parseScenarioJson, async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const data = body.scenario_data;
  if (!title || title.length > 120 || /[\u0000-\u001F\u007F]/.test(title)) {
    return res.status(400).json({ error: 'Title is required and must be 1–120 printable characters.' });
  }
  if (description.length > 1000) {
    return res.status(400).json({ error: 'Description must be under 1000 characters.' });
  }
  let serialized;
  try {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ error: 'Scenario data must be a JSON object under 200 KB.' });
    }
    serialized = JSON.stringify(data);
  } catch {
    return res.status(400).json({ error: 'Scenario data must be valid serialisable JSON.' });
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_SCENARIO_BYTES) {
    return res.status(400).json({ error: 'Scenario data must be a JSON object under 200 KB.' });
  }
  try {
    const { rows } = await getPool().query(
      'INSERT INTO orbital_scenarios (user_id, title, description, scenario_data) VALUES ($1, $2, $3, $4::jsonb) RETURNING id, title, description, scenario_data, created_at, updated_at',
      [req.auth.sub, title, description, serialized]
    );
    return res.status(201).json({ scenario: rows[0] });
  } catch (err) {
    console.error('Scenario save error:', err.message);
    return res.status(500).json({ error: 'Unable to save scenario.' });
  }
});

router.delete('/scenarios/:id', authRequired, async (req, res) => {
  if (!NUMERIC_ID_RE.test(req.params.id)) {
    return res.status(400).json({ error: 'Invalid scenario ID.' });
  }
  try {
    const result = await getPool().query(
      'DELETE FROM orbital_scenarios WHERE id = $1 AND user_id = $2',
      [req.params.id, req.auth.sub]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Scenario not found.' });
    return res.status(204).end();
  } catch (err) {
    if (err.code === '22P02' || err.code === '22003') {
      return res.status(400).json({ error: 'Invalid scenario ID.' });
    }
    console.error('Scenario delete error:', err.message);
    return res.status(500).json({ error: 'Unable to delete scenario.' });
  }
});

router.delete('/account', authRequired, async (req, res) => {
  try {
    const result = await getPool().query('DELETE FROM orbital_users WHERE id = $1', [req.auth.sub]);
    if (!result.rowCount) return res.status(404).json({ error: 'Account not found.' });
    return res.status(204).end();
  } catch (err) {
    console.error('Account deletion error:', err.message);
    return res.status(500).json({ error: 'Unable to delete account.' });
  }
});

module.exports = { router, authRequired, signToken, isJwtSecretConfigured, createSlidingWindowLimiter };
