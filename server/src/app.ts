// The Express app: middleware, then one router per area, then the error handler.
//
//   routes/    HTTP only: read + check the request, call a service, send the answer
//   services/  what the app does: summarize, answer, translate, history, YouTube…
//   ai/        talking to AI providers (chat models, embeddings, which model per language)
//   documents/ reading files, splitting text
//   db/        the Postgres connection
//   lib/       small shared helpers: errors, limits, NDJSON streaming
import express from 'express';
import { errorHandler } from './lib/errorHandler.js';
import { authHandler } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { healthRouter } from './routes/health.js';
import { historyRouter } from './routes/history.js';
import { summariesRouter } from './routes/summaries.js';

export const app = express();

// Accounts first: Better Auth reads the raw body itself (see routes/auth.ts).
app.all('/api/auth/{*path}', authHandler);

// Everything else sends JSON. Files arrive base64-encoded inside it (up to 3 MB → ~4 MB).
app.use(express.json({ limit: '5mb' }));

app.use('/api', healthRouter, summariesRouter, chatRouter, historyRouter);

app.use(errorHandler);
