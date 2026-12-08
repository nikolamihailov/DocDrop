// Create (or update) the database tables. Run once after creating the database, and again
// after changes:   npm run db:migrate
//
//   1. Better Auth's tables (user, account, session, verification, rateLimit): the library
//      compares what it needs with what exists, and adds what's missing.
//   2. Our own table (db/schema.ts). "if not exists" makes it safe to run again.
import { getMigrations } from 'better-auth/db/migration';
import { authOptions } from '../services/auth.js';
import { getPool } from '../db/pool.js';
import { HISTORY_SCHEMA } from '../db/schema.js';

async function main() {
  const options = authOptions();
  if (!options) {
    console.error('DATABASE_URL is not set. Add it to server/.env first (see .env.example).');
    process.exit(1);
  }

  const { runMigrations, toBeCreated, toBeAdded } = await getMigrations(options);
  console.log(`Better Auth: ${toBeCreated.length} table(s) to create, ${toBeAdded.length} to update`);
  await runMigrations();

  await getPool()!.query(HISTORY_SCHEMA);
  console.log('History table ready.');

  await getPool()!.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
