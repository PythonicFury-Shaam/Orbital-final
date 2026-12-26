import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../server/database.js');
const auth = require('../server/auth.js');
const app = require('../server.js');

const ORIG_DB_URL = process.env.DATABASE_URL;
const ORIG_DB_SSL = process.env.DATABASE_SSL;
const ORIG_DB_REJECT = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED;
const ORIG_JWT = process.env.JWT_SECRET;

function restoreEnv() {
  if (ORIG_DB_URL === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = ORIG_DB_URL;
  if (ORIG_DB_SSL === undefined) delete process.env.DATABASE_SSL; else process.env.DATABASE_SSL = ORIG_DB_SSL;
  if (ORIG_DB_REJECT === undefined) delete process.env.DATABASE_SSL_REJECT_UNAUTHORIZED; else process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = ORIG_DB_REJECT;
  if (ORIG_JWT === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = ORIG_JWT;
  db.getPool();
}

function makeMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; }
  };
  return res;
}

describe('server/database.js helpers', () => {
  afterEach(restoreEnv);

  it('returns null when DATABASE_URL is unset and parses PG_POOL_MAX safely', () => {
    delete process.env.DATABASE_URL;
    assert.equal(db.getPool(), null);
    assert.equal(db.parsePoolMax('invalid'), 5);
    assert.equal(db.parsePoolMax('0'), 5);
    assert.equal(db.parsePoolMax('12'), 12);
    assert.equal(db.parsePoolMax('99'), 20);
  });

  it('verifies TLS certificates by default and supports explicit opt-out', () => {
    delete process.env.DATABASE_SSL;
    delete process.env.DATABASE_SSL_REJECT_UNAUTHORIZED;
    assert.deepEqual(db.buildSslConfig(), { rejectUnauthorized: true });

    process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = 'false';
    assert.deepEqual(db.buildSslConfig(), { rejectUnauthorized: false });

    process.env.DATABASE_SSL = 'false';
    assert.equal(db.buildSslConfig(), false);
  });
});

describe('server/auth.js token verification, hashing & rate limiter', () => {
  afterEach(restoreEnv);

  it('hashes and verifies passwords cleanly with bcryptjs', async () => {
    const hash = await bcrypt.hash('CorrectHorseBattery99!', 10);
    assert.ok(hash.startsWith('$2'));
    assert.equal(await bcrypt.compare('CorrectHorseBattery99!', hash), true);
    assert.equal(await bcrypt.compare('WrongPassword123!', hash), false);
  });

  it('signs HS256 JWTs and enforces issuer, audience, secret, and numeric sub', () => {
    const secret = 'a-test-secret-that-is-well-over-32-characters-long';
    process.env.JWT_SECRET = secret;
    const token = auth.signToken({ id: 42, email: 'pilot@example.com' });

    const reqValid = { headers: { authorization: `Bearer ${token}` } };
    const resValid = makeMockRes();
    let passed = false;
    auth.authRequired(reqValid, resValid, () => { passed = true; });
    assert.equal(passed, true);
    assert.equal(reqValid.auth.sub, '42');

    // Missing token
    const resMissing = makeMockRes();
    auth.authRequired({ headers: {} }, resMissing, () => assert.fail('should not pass'));
    assert.equal(resMissing.statusCode, 401);

    // Non-numeric sub
    const badSubToken = jwt.sign({ sub: 'not-a-number' }, secret, { algorithm: 'HS256', issuer: 'orbital-api', audience: 'orbital-client' });
    const resBadSub = makeMockRes();
    auth.authRequired({ headers: { authorization: `Bearer ${badSubToken}` } }, resBadSub, () => assert.fail('should not pass'));
    assert.equal(resBadSub.statusCode, 401);

    // Wrong issuer
    const badIssToken = jwt.sign({ sub: '42' }, secret, { algorithm: 'HS256', issuer: 'other-api', audience: 'orbital-client' });
    const resBadIss = makeMockRes();
    auth.authRequired({ headers: { authorization: `Bearer ${badIssToken}` } }, resBadIss, () => assert.fail('should not pass'));
    assert.equal(resBadIss.statusCode, 401);

    // Short JWT_SECRET returns 503
    process.env.JWT_SECRET = 'short';
    const resShort = makeMockRes();
    auth.authRequired({ headers: { authorization: `Bearer ${token}` } }, resShort, () => assert.fail('should not pass'));
    assert.equal(resShort.statusCode, 503);
    assert.equal(resShort.body.code, 'JWT_NOT_CONFIGURED');
  });

  it('enforces sliding-window rate limits with Retry-After header', () => {
    const limiter = auth.createSlidingWindowLimiter({
      windowMs: 60000,
      max: 2,
      keyFn: (req) => req.ip,
      message: 'Rate limited'
    });
    let nextCount = 0;
    const req = { ip: '192.0.2.1' };
    limiter(req, makeMockRes(), () => { nextCount += 1; });
    limiter(req, makeMockRes(), () => { nextCount += 1; });
    assert.equal(nextCount, 2);

    const resBlocked = makeMockRes();
    limiter(req, resBlocked, () => assert.fail('should be rate limited'));
    assert.equal(resBlocked.statusCode, 429);
    assert.equal(resBlocked.body.code, 'RATE_LIMIT');
    assert.ok(Number(resBlocked.headers['retry-after']) >= 1);
  });
});

describe('Express /api/auth HTTP integration (unconfigured state)', () => {
  afterEach(restoreEnv);

  it('reports databaseConfigured=false on /api/health, returns 503 on all 7 auth routes, and blocks /database/schema.sql', async () => {
    delete process.env.DATABASE_URL;
    delete process.env.JWT_SECRET;

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${base}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.databaseConfigured, false);
      assert.equal(health.authConfigured, false);

      const endpoints = [
        ['POST', '/api/auth/register', { name: 'Test User', email: 'test@example.com', password: 'LongPassword123!' }],
        ['POST', '/api/auth/login', { email: 'test@example.com', password: 'LongPassword123!' }],
        ['GET', '/api/auth/me', null],
        ['GET', '/api/auth/scenarios', null],
        ['POST', '/api/auth/scenarios', { title: 'Test', scenario_data: { a: 7000 } }],
        ['DELETE', '/api/auth/scenarios/1', null],
        ['DELETE', '/api/auth/account', null]
      ];

      for (const [method, path, body] of endpoints) {
        const res = await fetch(`${base}${path}`, {
          method,
          headers: body ? { 'Content-Type': 'application/json' } : {},
          body: body ? JSON.stringify(body) : undefined
        });
        assert.equal(res.status, 503, `${method} ${path} should return 503 without DATABASE_URL`);
        const json = await res.json();
        assert.equal(json.code, 'DATABASE_NOT_CONFIGURED');
        assert.equal(res.headers.get('cache-control'), 'no-store');
      }

      // With DATABASE_URL set but JWT_SECRET missing, routes return 503 JWT_NOT_CONFIGURED (no DB connection attempted)
      process.env.DATABASE_URL = 'postgresql://user:pass@127.0.0.1:59999/nonexistent';
      delete process.env.JWT_SECRET;
      const jwtGateRes = await fetch(`${base}/api/auth/me`);
      assert.equal(jwtGateRes.status, 503);
      const jwtGateJson = await jwtGateRes.json();
      assert.equal(jwtGateJson.code, 'JWT_NOT_CONFIGURED');

      const healthWithDbOnly = await (await fetch(`${base}/api/health`)).json();
      assert.equal(healthWithDbOnly.databaseConfigured, true);
      assert.equal(healthWithDbOnly.authConfigured, false);

      // Static exposure check for /database/schema.sql
      const schemaRes = await fetch(`${base}/database/schema.sql`);
      assert.equal(schemaRes.status, 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
