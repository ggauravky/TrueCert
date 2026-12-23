require('dotenv').config({ quiet: true });

const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'db', 'migrations');
const LOCK_KEY = 7283645;

const migrate = async (connectionString) => {
  if (!connectionString) {
    throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL is required to run migrations.');
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    // Session-level lock, so this needs the direct (unpooled) connection.
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(
      `create table if not exists schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )`,
    );

    const { rows } = await client.query('select name from schema_migrations');
    const applied = new Set(rows.map((row) => row.name));
    const pending = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((name) => name.endsWith('.sql') && !applied.has(name))
      .sort();

    for (const name of pending) {
      await client.query('begin');
      try {
        await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'));
        await client.query('insert into schema_migrations (name) values ($1)', [name]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw new Error(`Migration ${name} failed: ${error.message}`, { cause: error });
      }
    }

    return pending;
  } finally {
    await client.end();
  }
};

if (require.main === module) {
  migrate(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL)
    .then((pending) => console.log(pending.length ? `Applied: ${pending.join(', ')}` : 'Database is up to date.'))
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}

module.exports = migrate;
