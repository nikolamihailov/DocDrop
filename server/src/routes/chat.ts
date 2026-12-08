// The chat about a document (RAG). The SEARCH itself happens in the browser, which holds
// the passages and their vectors (client/src/features/chat/rag.ts).
//
// POST /api/embed-query  a question → its vector (follow-ups rewritten first)
// POST /api/ask          question + passages → answer (streamed, NDJSON)
// POST /api/index        passages → vectors again (when they failed with the summary)
import { Router } from 'express';
import { parseLang } from '../ai/languages.js';
import { toErrorResponse, UserError } from '../lib/errors.js';
import { MAX_INDEX_PASSAGES, MAX_PASSAGE_CHARS, MAX_PASSAGES, MAX_QUESTION_CHARS, questionTooLong } from '../lib/limits.js';
import { startNdjson } from '../lib/ndjson.js';
import { answerQuestion, cleanHistory, rewriteQuestion } from '../services/answer.js';
import { buildIndex, embedQuery } from '../services/rag.js';
import type {
  AskEvent,
  AskRequest,
  EmbedQueryRequest,
  EmbedQueryResponse,
  IndexRequest,
  IndexResponse,
} from '../types/api.js';

export const chatRouter = Router();

// RAG step 2: turn a question into a vector. Step 4: with chat history, a follow-up
// ("and the second one?") is first rewritten into a standalone question.
chatRouter.post('/embed-query', async (req, res) => {
  const { text, model, history } = (req.body ?? {}) as Partial<EmbedQueryRequest>;
  if (typeof text !== 'string' || !text.trim() || typeof model !== 'string') {
    throw new UserError('Expected JSON { text, model, history? }');
  }
  if (text.length > MAX_QUESTION_CHARS) throw questionTooLong();

  const searchQuery = await rewriteQuestion(text.trim(), cleanHistory(history));
  if (searchQuery !== text.trim()) console.log(`[rag] rewrote "${text.trim()}" -> "${searchQuery}"`);
  const body: EmbedQueryResponse = { vector: await embedQuery(searchQuery, model), searchQuery };
  res.json(body);
});

// RAG step 3: answer from the passages the browser's search picked. Streams the answer as
// it's generated: { type: 'token' } events, then 'done' or 'error'.
chatRouter.post('/ask', async (req, res) => {
  const { question, passages, history, lang, source } = (req.body ?? {}) as Partial<AskRequest>;
  if (typeof question !== 'string' || !question.trim() || !Array.isArray(passages) || passages.length === 0) {
    throw new UserError('Expected JSON { question, passages: [{ chunk, text }] }');
  }
  if (question.length > MAX_QUESTION_CHARS) throw questionTooLong();
  const valid = passages.every((p) => typeof p?.text === 'string' && Number.isInteger(p?.chunk));
  const totalChars = passages.reduce((sum, p) => sum + (p?.text?.length ?? 0), 0);
  if (!valid || passages.length > MAX_PASSAGES || totalChars > MAX_PASSAGE_CHARS) {
    throw new UserError(`Expected up to ${MAX_PASSAGES} passages of text (max ${MAX_PASSAGE_CHARS} characters in total).`);
  }

  const send = startNdjson<AskEvent>(res);
  try {
    const model = await answerQuestion(
      question.trim(),
      passages,
      cleanHistory(history),
      parseLang(lang),
      source === 'video' ? 'video' : 'file',
      (text) => send({ type: 'token', text }),
    );
    send({ type: 'done', model });
  } catch (err) {
    console.error('[ask]', err);
    send({ type: 'error', ...toErrorResponse(err) });
  } finally {
    res.end();
  }
});

// Make the vectors again, when they failed along with the summary (usually a temporary
// rate limit). The browser still has the passages, so nothing is re-read.
chatRouter.post('/index', async (req, res) => {
  const { passages } = (req.body ?? {}) as Partial<IndexRequest>;
  if (!Array.isArray(passages) || passages.length === 0 || !passages.every((p) => typeof p === 'string')) {
    throw new UserError('Expected JSON { passages: string[] }');
  }
  if (passages.length > MAX_INDEX_PASSAGES) {
    throw new UserError(`Too many passages (max ${MAX_INDEX_PASSAGES}).`, 'textTooLong');
  }
  const body: IndexResponse = { index: await buildIndex(passages) };
  res.json(body);
});
