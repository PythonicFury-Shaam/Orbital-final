const { Pool } = require('pg');

let pool = null;
let poolConnectionString = '';

function parsePoolMax(raw) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n) || n < 1) return 5;
  return Math.min(20, n);
}

function buildSslConfig() {
  if (process.env.DATABASE_SSL === 'false') return false;
  // Default to verifying TLS certificates; allow opt-out only if a managed host uses a self-signed chain.
  const rejectUnauthorized = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'false' ? false : true;
  return { rejectUnauthorized };
}

function getPool() {
  const connStr = typeof process.env.DATABASE_URL === 'string' ? process.env.DATABASE_URL.trim() : '';
  if (!connStr) {
    if (pool) {
      const oldPool = pool;
      pool = null;
      poolConnectionString = '';
      oldPool.end().catch(() => {});
    }
    return null;
  }
  if (!pool || poolConnectionString !== connStr) {
    if (pool) {
      const oldPool = pool;
      oldPool.end().catch(() => {});
    }
    poolConnectionString = connStr;
    pool = new Pool({
      connectionString: connStr,
      ssl: buildSslConfig(),
      max: parsePoolMax(process.env.PG_POOL_MAX),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    });
    pool.on('error', (err) => console.error('PostgreSQL pool error:', err.message));
  }
  return pool;
}

async function databaseReady() {
  const db = getPool();
  if (!db) return false;
  await db.query('SELECT 1');
  return true;
}

module.exports = { getPool, databaseReady, parsePoolMax, buildSslConfig };
