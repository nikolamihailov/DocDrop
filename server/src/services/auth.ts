// Accounts: register, log in, log out, "who is this request from?".
//
// Done by Better Auth (https://better-auth.com), a library, because getting the details
// right is hard: password hashing (scrypt), session tokens, secure cookies, CSRF checks,
// rate limits against password guessing. It stores everything in our Postgres (db/pool.ts):
//   user (id, name, email…) · account (the password hash) · session (token → user, expiry)
//   verification (for later: email verification, password reset) · rateLimit
//
// How a login works: the browser POSTs email + password to /api/auth/sign-in/email. Better
// Auth checks the hash, creates a session row, and answers with a Set-Cookie header
// holding the session token. The cookie is httpOnly (page JavaScript can't read it, so a
// script injected into the page can't steal it): the browser just sends it along with
// every request, and getUser() below looks the session up.
import type { Request } from 'express';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import { getPool } from '../db/pool.js';
import { HttpError } from '../lib/errors.js';

/**
 * The site's public address, e.g. https://docdrop-ashy.vercel.app. Better Auth needs it
 * for cookies and to check that requests really come from our own pages.
 * Locally the browser talks to Vite (5173), which forwards /api to Express (3001).
 */
function publicUrl(): string {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return 'http://localhost:5173';
}

/** The settings, shared by the server and the migration script (scripts/migrate.ts). */
export function authOptions(): BetterAuthOptions | null {
  const database = getPool();
  if (!database) return null;
  return {
    database,
    baseURL: publicUrl(),
    // Signs the session cookies. Must be long and random, and stay the same between
    // deploys (changing it logs everyone out). Generate one with:
    //   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
    secret: process.env.BETTER_AUTH_SECRET,
    // Pages allowed to call /api/auth: the site itself, plus Vercel's preview deploys.
    trustedOrigins: [publicUrl(), ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : [])],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true, // registering also logs you in
    },
    // Limits requests per IP (e.g. password guessing). Stored in the database: on Vercel
    // each function instance has its own memory, so in-memory counters wouldn't add up.
    rateLimit: { enabled: true, storage: 'database' },
  };
}

let auth: ReturnType<typeof betterAuth> | null = null;

/** The Better Auth instance, or null when there's no database (accounts are off). */
export function getAuth() {
  if (!auth) {
    const options = authOptions();
    if (options) auth = betterAuth(options);
  }
  return auth;
}

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
}

/** Who sent this request: the logged-in user, or null (guest, or accounts off). */
export async function getUser(req: Request): Promise<CurrentUser | null> {
  const auth = getAuth();
  if (!auth) return null;
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return null;
  const { id, email, name } = session.user;
  return { id, email, name };
}

/** Like getUser(), but a guest gets a 401 error: for routes that need an account. */
export async function requireUser(req: Request): Promise<CurrentUser> {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, 'Please log in first.', 'unauthorized');
  return user;
}
