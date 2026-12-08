// GET /api/health: which models the server uses, and whether accounts are available.
import { useEffect, useState } from 'react';
import { shortModel } from '../features/summarize/ProgressCard';
import { readJson } from '../shared/http';
import type { HealthResponse } from '../types/api';

export async function getHealth(): Promise<HealthResponse> {
  return readJson<HealthResponse>(await fetch('/api/health'));
}

/** null = still checking, string[] = connected (model names), false = offline */
export type Backend = string[] | false | null;

/** Checks the server once when the page opens. */
export function useHealth() {
  const [backend, setBackend] = useState<Backend>(null);
  // Accounts exist only when the server has a database.
  const [accountsEnabled, setAccountsEnabled] = useState(false);

  useEffect(() => {
    getHealth()
      .then((h) => {
        setBackend([h.model, h.largeModel].filter((m): m is string => !!m).map(shortModel));
        setAccountsEnabled(h.accounts);
      })
      .catch(() => setBackend(false));
  }, []);

  return { backend, accountsEnabled };
}
