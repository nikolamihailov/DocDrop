// The database: Postgres on Neon (added to the Vercel project from its Marketplace,
// which puts DATABASE_URL in the project's environment variables).
//
// It holds the accounts (Better Auth's tables, see services/auth.ts) and the summary history
// (services/history.ts). Everything else works without it: when DATABASE_URL isn't set,
// accounts and history are simply switched off.
import pg from 'pg';

let pool: pg.Pool | null = null;

/** Whether a database is configured. */
export function dbEnabled(): boolean {
  return !!process.env.DATABASE_URL;
}

/**
 * The shared connection pool, created on first use. A "pool" keeps a few connections
 * open and lends them out, instead of connecting (slow: TLS handshake, login) for
 * every query. On Vercel, use Neon's POOLED connection string (host ends in "-pooler"):
 * many function instances can then share Neon's own pool of connections.
 */
export function getPool(): pg.Pool | null {
  if (!dbEnabled()) return null;
  pool ??= new pg.Pool({ connectionString: withVerifiedTls(process.env.DATABASE_URL!), max: 5 });
  return pool;
}

/**
 * Neon's connection strings say `sslmode=require`: encrypt, without saying how strictly to
 * check the server's certificate (and the pg driver warns that this will change meaning).
 * `verify-full` also checks that the certificate really belongs to that host, so nobody in
 * between can pretend to be the database. Neon's certificates are publicly trusted, so it
 * just works. Done here because Vercel manages the URL itself.
 */
function withVerifiedTls(url: string): string {
  return url.replace(/([?&]sslmode=)require\b/, '$1verify-full');
}

/** Run a query with $1, $2… placeholders. Never build SQL by gluing user input into the string. */
export async function query<Row extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<Row[]> {
  const db = getPool();
  if (!db) throw new Error('DATABASE_URL is not set.');
  const result = await db.query<Row>(sql, params);
  return result.rows;
}
