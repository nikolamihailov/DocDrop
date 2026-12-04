// Errors the user may see. Besides the English message, they carry a `code` and
// `params`, so the browser can show them in the user's language (client/src/i18n.tsx).
import type { ErrorCode, ErrorParams, ErrorResponse } from './types.js';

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

/** Any thrown value -> the JSON the API sends. */
export function toErrorResponse(err: unknown): ErrorResponse {
  if (err instanceof AppError) return { error: err.message, code: err.code, params: err.params };
  return { error: err instanceof Error ? err.message : 'Unknown error' };
}
