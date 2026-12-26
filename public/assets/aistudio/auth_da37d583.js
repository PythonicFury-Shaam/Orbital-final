const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getPool } = require('./database');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_TTL = process.env.JWT_EXPIRES_IN || '7d';

function requireDatabase(_req, res, next) {
  if (!getPool()) return res.status(503).json({ error: 'Account services are not configured. DATABASE_URL is required.' });
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    return res.status(503).json({ error: 'Account services are not configured. JWT_SECRET must contain at least 32 characters.' });
  }
  next();
}
function signToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters.');
  return jwt.sign({ sub: String(user.id), email: user.email }, secret, { expiresIn: TOKEN_TTL, issuer: 'orbital-api', audience: 'orbital-client' });
}
function authRequired(req, res, next) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Authentication required.' });
  try {
    req.auth = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'orbital-api', audience: 'orbital-client' });
    next();
  } catch {
    return res.status(401).json({ error: 'Session is invalid or expired. Please sign in again.' });
  }
}
router.use(requireDatabase);
router.use(express.json({ limit: '32kb' }));

router.post('/register', async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    if (!EMAIL_RE.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 10 || Buffer.byteLength(password, 'utf8') > 72) return res.status(400).json({ error: 'Password must be at least 10 characters and no more than 72 UTF-8 bytes.' });
    const hash = await bcrypt.hash(password, 12);
    const { rows } = await getPool().query(
      'INSERT INTO orbital_users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, created_at',
      [name, email, hash]
    );
    const user = rows[0];
    return res.status(201).json({ user, token: signToken(user) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'An account with this email already exists.' });
    console.error('Registration error:', err.message);
    return res.status(500).json({ error: 'Unable to create account.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!EMAIL_RE.test(email) || !password) return res.status(400).json({ error: 'Email and password are required.' });
    const { rows } = await getPool().query('SELECT id, name, email, password_hash, created_at FROM orbital_users WHERE email = $1', [email]);
    const user = rows[0];
    const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!valid) return res.status(401).json({ error: 'Email or password is incorrect.' });
    const safeUser = { id: user.id, name: user.name, email: user.email, created_at: user.created_at };
    return res.json({ user: safeUser, token: signToken(safeUser) });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Unable to sign in.' });
  }
});

router.get('/me', authRequired, async (req, res) => {
  try {
    const { rows } = await getPool().query('SELECT id, name, email, created_at FROM orbital_users WHERE id = $1', [req.auth.sub]);
    if (!rows[0]) return res.status(404).json({ error: 'Account not found.' });
    res.json({ user: rows[0] });
  } catch (err) { console.error('Profile error:', err.message); res.status(500).json({ error: 'Unable to load profile.' }); }
});

router.get('/scenarios', authRequired, async (req, res) => {
  try {
    const { rows } = await getPool().query(
      'SELECT id, title, description, scenario_data, created_at, updated_at FROM orbital_scenarios WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100',
      [req.auth.sub]
    );
    res.json({ scenarios: rows });
  } catch (err) { console.error('Scenario list error:', err.message); res.status(500).json({ error: 'Unable to load saved scenarios.' }); }
});
router.post('/scenarios', authRequired, async (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const data = req.body?.scenario_data;
  if (!title || title.length > 120) return res.status(400).json({ error: 'Title is required and must be under 120 characters.' });
  if (description.length > 1000) return res.status(400).json({ error: 'Description must be under 1000 characters.' });
  if (!data || typeof data !== 'object' || Array.isArray(data) || Buffer.byteLength(JSON.stringify(data)) > 200000) return res.status(400).json({ error: 'Scenario data must be a JSON object under 200 KB.' });
  try {
    const { rows } = await getPool().query(
      'INSERT INTO orbital_scenarios (user_id, title, description, scenario_data) VALUES ($1, $2, $3, $4::jsonb) RETURNING id, title, description, scenario_data, created_at, updated_at',
      [req.auth.sub, title, description, JSON.stringify(data)]
    );
    res.status(201).json({ scenario: rows[0] });
  } catch (err) { console.error('Scenario save error:', err.message); res.status(500).json({ error: 'Unable to save scenario.' }); }
});
router.delete('/scenarios/:id', authRequired, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid scenario ID.' });
  try {
    const result = await getPool().query('DELETE FROM orbital_scenarios WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.sub]);
    if (!result.rowCount) return res.status(404).json({ error: 'Scenario not found.' });
    res.status(204).end();
  } catch (err) { console.error('Scenario delete error:', err.message); res.status(500).json({ error: 'Unable to delete scenario.' }); }
});
router.delete('/account', authRequired, async (req, res) => {
  try {
    const result = await getPool().query('DELETE FROM orbital_users WHERE id = $1', [req.auth.sub]);
    if (!result.rowCount) return res.status(404).json({ error: 'Account not found.' });
    res.status(204).end();
  } catch (err) { console.error('Account deletion error:', err.message); res.status(500).json({ error: 'Unable to delete account.' }); }
});

module.exports = { router, authRequired };
