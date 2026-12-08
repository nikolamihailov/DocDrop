// Accounts in the browser: Better Auth's client (server side: server/src/services/auth.ts).
//
// It talks to /api/auth on our own site (sign-up/email, sign-in/email, sign-out…). The
// login itself lives in an httpOnly cookie the browser sends automatically: this page
// never sees or stores a password or token. `useSession()` tells components who's
// logged in, and updates them when that changes.
import { createAuthClient } from 'better-auth/react';
import type { MessageKey } from '../../i18n';

export const authClient = createAuthClient();

// Better Auth's error codes we show in the user's language (locales: auth.errors.*).
// Anything else falls back to the server's English message.
const KNOWN_ERRORS = [
  'INVALID_EMAIL_OR_PASSWORD',
  'USER_ALREADY_EXISTS',
  'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
  'PASSWORD_TOO_SHORT',
  'PASSWORD_TOO_LONG',
  'INVALID_EMAIL',
  'VALIDATION_ERROR',
] as const;

/** The locale key for a Better Auth error, if we have a translation for it. */
export function authErrorKey(error: { code?: string; status?: number }): MessageKey | null {
  if (error.status === 429) return 'auth.errors.TOO_MANY_REQUESTS'; // rate limited: no code, just the status
  const code = KNOWN_ERRORS.find((c) => c === error.code);
  return code ? `auth.errors.${code}` : null;
}
