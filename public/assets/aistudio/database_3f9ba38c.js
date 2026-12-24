const { Pool } = require('pg');

let pool;
function getPool() {
  if (!process.env.DATABASE_URL) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
      max: Number(process.env.PG_POOL_MAX || 5),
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
module.exports = { getPool, databaseReady };
