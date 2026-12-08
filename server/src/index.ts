import express, { type ErrorRequestHandler, type Response } from 'express';
import { answerQuestion, cleanHistory, rewriteQuestion } from './answer.js';
import { toNodeHandler } from 'better-auth/node';
import { getAuth, getUser, requireUser } from './auth.js';
import { dbEnabled } from './db.js';
import { AppError, HttpError, toErrorResponse, UserError } from './errors.js';
import { extractTextFromFile } from './extract.js';
import { deleteHistory, getHistory, listHistory, saveHistory, saveIndex, saveTranslation } from './history.js';
import { parseLang } from './languages.js';
import { summarizeDocument } from './summarize.js';
import { translateText } from './translate.js';
import { getProvider } from './llm.js';
import { getVideoInfo, requireYouTubeId, transcribeWithGemini, videoHeader, videoProvider, watchUrl } from './youtube.js';
import { buildIndex, embedQuery, QA_NOT_CONFIGURED, ragEnabled, splitIntoPassages } from './rag.js';
import type {
  AskEvent,
  AskRequest,
  EmbedQueryRequest,
  EmbedQueryResponse,
  ErrorResponse,
  HealthResponse,
  HistoryListResponse,
  IndexRequest,
  IndexResponse,
  SaveIndexRequest,
  SaveTranslationRequest,
  SummarizeEvent,
  SourceKind,
  SummarizeResponse,
  TranslateRequest,
  TranslateResponse,
} from './types.js';

const app = express();
const PORT = Number(process.env.PORT) || 3001;

// Max size of the original file. The client sends it base64-encoded, which is ~4/3
// bigger, and Vercel caps request bodies at 4.5 MB: 3 MB * 4/3 = 4 MB fits.
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const FILE_TOO_LARGE = () => new UserError('File is too large. The maximum size is 3 MB.', 'fileTooLarge');
const QUESTION_TOO_LONG = () => new UserError('Question is too long (max 2,000 characters).', 'questionTooLong');

// Uploads arrive as JSON { fileName, data } with the file base64-encoded, not as a
// multipart/form-data binary upload. Why: on Vercel Services, raw binary request
// bodies over ~1 MB are rejected with 503 SERVICE_UNAVAILABLE before reaching this
// code, while text bodies up to the 4.5 MB limit get through. Base64 is plain text.
// Accounts (auth.ts): Better Auth answers everything under /api/auth (sign-up/email,
// sign-in/email, sign-out, get-session…). It reads the request body itself, so this
// route must come BEFORE express.json() below, which would consume the body first.
app.all('/api/auth/{*path}', (req, res) => {
  const auth = getAuth();
  if (!auth) {
    res.status(503).json({ error: 'Accounts are not configured on the server (DATABASE_URL is not set).' });
    return;
  }
  return toNodeHandler(auth)(req, res);
});

app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => {
  const body: HealthResponse = {
    ok: true,
    model: getProvider('default')?.model ?? null,
    largeModel: getProvider('large')?.model ?? null,
    accounts: dbEnabled(),
  };
  res.json(body);
});

// --- History (history.ts): only ever the logged-in user's own summaries ----------------
app.get('/api/history', async (req, res) => {
  const user = await requireUser(req);
  const body: HistoryListResponse = { items: await listHistory(user.id) };
  res.json(body);
});

app.get('/api/history/:id', async (req, res) => {
  const user = await requireUser(req);
  const body: SummarizeResponse = await getHistory(user.id, req.params.id);
  res.json(body);
});

app.delete('/api/history/:id', async (req, res) => {
  const user = await requireUser(req);
  await deleteHistory(user.id, req.params.id);
  res.status(204).end();
});

app.put('/api/history/:id/translations/:lang', async (req, res) => {
  const user = await requireUser(req);
  const { text } = (req.body ?? {}) as Partial<SaveTranslationRequest>;
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TRANSLATE_CHARS) {
    throw new UserError('Expected JSON { text }');
  }
  await saveTranslation(user.id, req.params.id, parseLang(req.params.lang), text);
  res.status(204).end();
});

app.put('/api/history/:id/index', async (req, res) => {
  const user = await requireUser(req);
  const { index } = (req.body ?? {}) as Partial<SaveIndexRequest>;
  if (!index || typeof index.model !== 'string' || !Number.isInteger(index.dimensions) || typeof index.vectors !== 'string') {
    throw new UserError('Expected JSON { index: { model, dimensions, vectors } }');
  }
  await saveIndex(user.id, req.params.id, index);
  res.status(204).end();
});

// RAG step 2: turn a question into a vector. The SEARCH itself happens in the browser,
// which holds the document's passage vectors (see client/src/rag.ts).
// Step 4: with chat history, a follow-up is first rewritten into a standalone question.
app.post('/api/embed-query', async (req, res) => {
  const { text, model, history } = (req.body ?? {}) as Partial<EmbedQueryRequest>;
  if (typeof text !== 'string' || !text.trim() || typeof model !== 'string') {
    throw new UserError('Expected JSON { text, model, history? }');
  }
  if (text.length > 2000) throw QUESTION_TOO_LONG();

  const searchQuery = await rewriteQuestion(text.trim(), cleanHistory(history));
  if (searchQuery !== text.trim()) console.log(`[rag] rewrote "${text.trim()}" -> "${searchQuery}"`);
  const body: EmbedQueryResponse = { vector: await embedQuery(searchQuery, model), searchQuery };
  res.json(body);
});

/**
 * Start an NDJSON stream response (one JSON object per line) and return a function that
 * sends one event. After this, the status is 200: errors must be sent as events too.
 */
function startNdjson<Event>(res: Response): (event: Event) => void {
  res.status(200).set({
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform', // don't let proxies buffer or compress it
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  return (event) => res.write(JSON.stringify(event) + '\n');
}

// RAG step 3: answer a question from the passages the browser's search picked.
// Streams the answer as it's generated: { type: 'token' } events, then 'done' or 'error'.
// Big enough for a whole small document (client sends all passages up to ~12,000 chars)
const MAX_PASSAGES = 20;
const MAX_PASSAGE_CHARS = 20_000; // all passages together: keeps the prompt small and cheap

app.post('/api/ask', async (req, res) => {
  const { question, passages, history, lang, source } = (req.body ?? {}) as Partial<AskRequest>;
  if (typeof question !== 'string' || !question.trim() || !Array.isArray(passages) || passages.length === 0) {
    throw new UserError('Expected JSON { question, passages: [{ chunk, text }] }');
  }
  if (question.length > 2000) throw QUESTION_TOO_LONG();
  const valid = passages.every((p) => typeof p?.text === 'string' && Number.isInteger(p?.chunk));
  const totalChars = passages.reduce((sum, p) => sum + (p?.text?.length ?? 0), 0);
  if (!valid || passages.length > MAX_PASSAGES || totalChars > MAX_PASSAGE_CHARS) {
    throw new UserError(`Expected up to ${MAX_PASSAGES} passages of text (max ${MAX_PASSAGE_CHARS} characters in total).`);
  }

  const send = startNdjson<AskEvent>(res);
  try {
    const model = await answerQuestion(question.trim(), passages, cleanHistory(history), parseLang(lang), source === 'video' ? 'video' : 'file', (text) =>
      send({ type: 'token', text }),
    );
    send({ type: 'done', model });
  } catch (err) {
    console.error('[ask]', err);
    send({ type: 'error', ...toErrorResponse(err) });
  } finally {
    res.end();
  }
});

// The whole pipeline: file or video -> text -> chunk -> LLM -> summary.
//
// Instead of one JSON answer at the end, this route STREAMS its progress: it writes
// one JSON object per line (NDJSON) as it goes, and the browser reads them as they
// arrive. That's how the page can show "Summarizing part 3 of 5…" live.
// (Server-Sent Events is a similar format, but the browser's EventSource only
// supports GET requests, and we need to POST the file.)
app.post('/api/summarize', async (req, res) => {
  // Problems with the request itself are thrown BEFORE streaming starts, so they
  // still become normal JSON errors with a 4xx status (Express 5 forwards errors
  // thrown in async handlers to the error handler below).
  const body = (req.body ?? {}) as Partial<{ fileName: string; data: string; youtubeUrl: string; lang: string }>;
  // Logged in? Then the summary is saved to their history at the end.
  const user = await getUser(req);
  const lang = parseLang(body.lang);

  // Step 1 differs per source; it only has to produce TEXT. Everything after is shared.
  type Source = { kind: SourceKind; name: string; sourceUrl?: string; getText: (send: (e: SummarizeEvent) => void) => Promise<string> };
  let source: Source;

  if (typeof body.youtubeUrl === 'string') {
    const id = requireYouTubeId(body.youtubeUrl);
    const info = await getVideoInfo(id);
    source = {
      kind: 'video',
      name: info.title,
      sourceUrl: watchUrl(id),
      getText: async (send) => {
        send({ type: 'progress', stage: 'watching', model: videoProvider()?.model ?? 'gemini' });
        const { text } = await transcribeWithGemini(id, (ms) =>
          send({ type: 'progress', stage: 'waiting', seconds: Math.ceil(ms / 1000) }),
        );
        // Title + channel on top: the transcript alone doesn't say who's in the video.
        return `${videoHeader(info)}\n\n${text}`;
      },
    };
  } else {
    const { fileName, data } = body;
    if (typeof fileName !== 'string' || typeof data !== 'string' || !fileName || !data) {
      throw new UserError('Expected JSON { fileName, data, lang } (file base64-encoded) or { youtubeUrl, lang }');
    }
    const buffer = Buffer.from(data, 'base64');
    if (buffer.length > MAX_FILE_BYTES) throw FILE_TOO_LARGE();
    source = {
      kind: 'file',
      name: fileName,
      getText: async (send) => {
        send({ type: 'progress', stage: 'extracting' });
        return extractTextFromFile({ originalname: fileName, buffer });
      },
    };
  }

  // From here on, the status is 200 and everything (including errors) is an event.
  const send = startNdjson<SummarizeEvent>(res);

  try {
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
    send({ type: 'result', result });
  } catch (err) {
    if (!(err instanceof UserError)) console.error(err);
    send({ type: 'error', ...toErrorResponse(err) });
  } finally {
    res.end();
  }
});

// Make the passage vectors again, when they failed along with the summary (usually a
// temporary rate limit). The browser still has the passages, so nothing is re-read.
const MAX_INDEX_PASSAGES = 2000; // ~3 MB of text at 1,500 characters each

app.post('/api/index', async (req, res) => {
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

// Translate a finished summary, when the user switches language afterwards.
// A summary is at most ~900 words; the limit just keeps the request reasonable.
const MAX_TRANSLATE_CHARS = 20_000;

app.post('/api/translate', async (req, res) => {
  const { text, lang } = (req.body ?? {}) as Partial<TranslateRequest>;
  if (typeof text !== 'string' || !text.trim() || typeof lang !== 'string') {
    throw new UserError('Expected JSON { text, lang }');
  }
  if (text.length > MAX_TRANSLATE_CHARS) {
    throw new UserError(`Text is too long to translate (max ${MAX_TRANSLATE_CHARS} characters).`, 'textTooLong');
  }
  const body: TranslateResponse = await translateText(text, parseLang(lang));
  res.json(body);
});

// Central error handler: user mistakes -> 4xx, everything else -> 500.
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // express.json() errors carry their own status: 413 (body too large) or 400 (bad JSON).
  if (err?.type === 'entity.too.large') {
    res.status(413).json(toErrorResponse(FILE_TOO_LARGE()) satisfies ErrorResponse);
    return;
  }
  const isUserError = err instanceof UserError || err?.type === 'entity.parse.failed';
  if (err instanceof HttpError) {
    res.status(err.status).json(toErrorResponse(err));
    return;
  }
  if (!isUserError) console.error(err);
  const body: ErrorResponse = toErrorResponse(err);
  res.status(isUserError ? 400 : 500).json(body);
};
app.use(errorHandler);

// Locally we start a normal long-running server. On Vercel (which sets VERCEL=1)
// the app runs as a serverless function: Vercel imports the exported app and
// calls it once per request, so we must not listen on a port ourselves.
if (!process.env.VERCEL) {
  // Express 5 passes startup errors (e.g. "port already in use") to this callback:
  // without the check, it would print "server on…" and then quietly exit.
  app.listen(PORT, (err) => {
    if (err) {
      console.error(`Could not start on port ${PORT}: ${err.message}`);
      process.exit(1);
    }
    console.log(`DocDrop server on http://localhost:${PORT} (model: ${process.env.LLM_MODEL ?? 'NOT SET'})`);
  });
}

export default app;
