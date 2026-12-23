const { Pool, types } = require('pg');

// Keep DATE columns as 'YYYY-MM-DD' strings so they never shift with the server timezone.
types.setTypeParser(types.builtins.DATE, (value) => value);

let pool = null;

const getPool = () => {
  if (!pool) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is missing in environment variables.');
    }

    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    });

    // Neon closes idle connections when it scales to zero; the pool reconnects on the next query.
    pool.on('error', (error) => console.warn('Idle Postgres connection closed:', error.message));
  }

  return pool;
};

const query = (text, params) => getPool().query(text, params);

const connectDB = async () => {
  await query('select 1');
  console.log('Postgres connected.');
};

const closeDB = async () => {
  await pool?.end();
  pool = null;
};

module.exports = { query, connectDB, closeDB };
