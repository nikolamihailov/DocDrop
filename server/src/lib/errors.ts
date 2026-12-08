// Errors the user may see. Besides the English message, they carry a `code` and
// `params`, so the browser can show them in the user's language (client/src/i18n.tsx).
import type { ErrorCode, ErrorParams, ErrorResponse } from '../types/api.js';

export class AppError extends Error {
  constructor(
    message: string,
    readonly code?: ErrorCode,
    readonly params?: ErrorParams,
  ) {
    super(message);
  }
}

// Errors caused by the user's input (returned as HTTP 400 instead of 500).
export class UserError extends AppError {}

// A user error with its own HTTP status: 401 (not logged in), 404 (not found)…
export class HttpError extends UserError {
  constructor(
    readonly status: number,
    message: string,
    code?: ErrorCode,
  ) {
    super(message, code);
  }
}

/** Any thrown value -> the JSON the API sends. */
export function toErrorResponse(err: unknown): ErrorResponse {
  if (err instanceof AppError) return { error: err.message, code: err.code, params: err.params };
  return { error: err instanceof Error ? err.message : 'Unknown error' };
}
