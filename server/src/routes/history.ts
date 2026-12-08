// The logged-in user's saved summaries (services/history.ts). Every route starts with
// requireUser(): guests get 401, and a user only ever reaches their own rows.
//
// GET    /api/history                          the list
// GET    /api/history/:id                      one summary, to reopen it
// DELETE /api/history/:id
// PUT    /api/history/:id/translations/:lang   remember a translation
// PUT    /api/history/:id/index                remember vectors made later
import { Router } from 'express';
import { parseLang } from '../ai/languages.js';
import { UserError } from '../lib/errors.js';
import { MAX_TRANSLATE_CHARS } from '../lib/limits.js';
import { requireUser } from '../services/auth.js';
import { deleteHistory, getHistory, listHistory, saveIndex, saveTranslation } from '../services/history.js';
import type { HistoryListResponse, SaveIndexRequest, SaveTranslationRequest, SummarizeResponse } from '../types/api.js';

export const historyRouter = Router();

historyRouter.get('/history', async (req, res) => {
  const user = await requireUser(req);
  const body: HistoryListResponse = { items: await listHistory(user.id) };
  res.json(body);
});

historyRouter.get('/history/:id', async (req, res) => {
  const user = await requireUser(req);
  const body: SummarizeResponse = await getHistory(user.id, req.params.id);
  res.json(body);
});

historyRouter.delete('/history/:id', async (req, res) => {
  const user = await requireUser(req);
  await deleteHistory(user.id, req.params.id);
  res.status(204).end();
});

historyRouter.put('/history/:id/translations/:lang', async (req, res) => {
  const user = await requireUser(req);
  const { text } = (req.body ?? {}) as Partial<SaveTranslationRequest>;
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TRANSLATE_CHARS) {
    throw new UserError('Expected JSON { text }');
  }
  await saveTranslation(user.id, req.params.id, parseLang(req.params.lang), text);
  res.status(204).end();
});

historyRouter.put('/history/:id/index', async (req, res) => {
  const user = await requireUser(req);
  const { index } = (req.body ?? {}) as Partial<SaveIndexRequest>;
  if (!index || typeof index.model !== 'string' || !Number.isInteger(index.dimensions) || typeof index.vectors !== 'string') {
    throw new UserError('Expected JSON { index: { model, dimensions, vectors } }');
  }
  await saveIndex(user.id, req.params.id, index);
  res.status(204).end();
});
