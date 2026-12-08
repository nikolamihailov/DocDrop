// The whole pipeline, for any source:
//
//   source → text → summary (summarize.ts)            ┐ at the same time
//                 → passages → vectors (rag.ts)       ┘
//         → result (+ saved to the user's history when logged in)
import { AppError, toErrorResponse } from '../lib/errors.js';
import type { Lang, SummarizeEvent, SummarizeResponse } from '../types/api.js';
import type { CurrentUser } from './auth.js';
import { saveHistory } from './history.js';
import { buildIndex, QA_NOT_CONFIGURED, ragEnabled, splitIntoPassages } from './rag.js';
import type { Source } from './sources.js';
import { summarizeDocument } from './summarize.js';

export async function summarizeSource(
  source: Source,
  lang: Lang,
  user: CurrentUser | null,
  send: (event: SummarizeEvent) => void,
): Promise<SummarizeResponse> {
  const started = Date.now();
  const text = await source.getText(send);

  // Summary and Q&A index are independent, so build them AT THE SAME TIME (Promise.all).
  // The index must never break the summary: its errors become `indexError` instead.
  // The passages are sent either way: a short document can be chatted about without
  // vectors, and for a long one the browser can ask for the vectors again (/api/index).
  const passages = splitIntoPassages(text);
  const [{ summary, chunks, model, targetWords }, { index, indexError }] = await Promise.all([
    summarizeDocument(text, lang, source.kind, (progress) => send({ type: 'progress', ...progress })),
    ragEnabled()
      ? buildIndex(passages).then(
          (index) => ({ index, indexError: null }),
          (err: unknown) => {
            console.warn('[rag] indexing failed:', err);
            return { index: null, indexError: toErrorResponse(err) };
          },
        )
      : { index: null, indexError: toErrorResponse(new AppError(QA_NOT_CONFIGURED, 'qaNotConfigured')) },
  ]);

  const result: SummarizeResponse = {
    fileName: source.name,
    source: source.kind,
    sourceUrl: source.sourceUrl,
    summary,
    lang,
    passages,
    index,
    indexError,
    stats: {
      characters: text.length,
      approxTokens: Math.round(text.length / 4),
      chunks,
      model,
      targetWords,
      ms: Date.now() - started,
    },
  };

  // Saving must never cost the user their summary: if it fails, they still get it.
  if (user) {
    try {
      result.historyId = await saveHistory(user.id, result);
    } catch (err) {
      console.error('[history] could not save:', err);
    }
  }
  return result;
}
