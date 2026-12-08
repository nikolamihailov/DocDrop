// /api/auth/*: accounts, answered entirely by Better Auth (services/auth.ts):
// sign-up/email, sign-in/email, sign-out, get-session…
//
// Better Auth reads the request body itself, so app.ts mounts this BEFORE express.json(),
// which would otherwise consume the body first.
import type { RequestHandler } from 'express';
import { toNodeHandler } from 'better-auth/node';
import { getAuth } from '../services/auth.js';

export const authHandler: RequestHandler = (req, res) => {
  const auth = getAuth();
  if (!auth) {
    res.status(503).json({ error: 'Accounts are not configured on the server (DATABASE_URL is not set).' });
    return;
  }
  return toNodeHandler(auth)(req, res);
};
