// The last middleware: turns any thrown error into a JSON answer the browser understands.
// Express 5 forwards errors thrown in async route handlers here automatically.
import type { ErrorRequestHandler } from 'express';
import { HttpError, toErrorResponse, UserError } from './errors.js';
import { fileTooLarge } from './limits.js';
import type { ErrorResponse } from '../types/api.js';

/** User mistakes → 4xx (with their own status for HttpError), everything else → 500. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // express.json() errors carry their own type: body too large (413) or bad JSON (400).
  if (err?.type === 'entity.too.large') {
    res.status(413).json(toErrorResponse(fileTooLarge()) satisfies ErrorResponse);
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json(toErrorResponse(err));
    return;
  }
  const isUserError = err instanceof UserError || err?.type === 'entity.parse.failed';
  if (!isUserError) console.error(err);
  res.status(isUserError ? 400 : 500).json(toErrorResponse(err));
};
