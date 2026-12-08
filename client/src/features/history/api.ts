// History (logged-in users): the server calls this feature makes (server: routes/history.ts).
// The login cookie goes along automatically, so the server knows whose history it is.
import { readJson, readOk, sendJson } from '../../shared/http';
import type {
  DocumentIndex,
  HistoryListItem,
  HistoryListResponse,
  Lang,
  SaveIndexRequest,
  SaveTranslationRequest,
  SummarizeResponse,
} from '../../types/api';

const itemUrl = (id: string) => `/api/history/${encodeURIComponent(id)}`;

export async function listHistory(): Promise<HistoryListItem[]> {
  return (await readJson<HistoryListResponse>(await fetch('/api/history'))).items;
}

/** A saved summary, in the same shape as a fresh one. */
export async function getHistoryItem(id: string): Promise<SummarizeResponse> {
  return readJson<SummarizeResponse>(await fetch(itemUrl(id)));
}

export async function deleteHistoryItem(id: string): Promise<void> {
  await readOk(await fetch(itemUrl(id), { method: 'DELETE' }));
}

/** Remember a translation, so reopening the summary in that language costs nothing. */
export async function saveTranslation(id: string, lang: Lang, text: string): Promise<void> {
  const body: SaveTranslationRequest = { text };
  await readOk(await sendJson(`${itemUrl(id)}/translations/${lang}`, 'PUT', body));
}

/** Remember vectors made later ("Try again" on the Q&A index). */
export async function saveIndex(id: string, index: DocumentIndex): Promise<void> {
  const body: SaveIndexRequest = { index };
  await readOk(await sendJson(`${itemUrl(id)}/index`, 'PUT', body));
}
