// GET /api/health: is the server up, which models does it use, are accounts available?
// The page shows the models under the title and hides the account menu without a database.
import { Router } from 'express';
import { getProvider } from '../ai/llm.js';
import { dbEnabled } from '../db/pool.js';
import type { HealthResponse } from '../types/api.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  const body: HealthResponse = {
    ok: true,
    model: getProvider('default')?.model ?? null,
    largeModel: getProvider('large')?.model ?? null,
    accounts: dbEnabled(),
  };
  res.json(body);
});
