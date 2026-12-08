// All calls to our Express backend live here, so components never deal with fetch details.
import type {
  AskEvent,
  AskPassage,
  AskRequest,
  ChatTurn,
  EmbedQueryRequest,
  EmbedQueryResponse,
  ErrorResponse,
  DocumentIndex,
  HealthResponse,
  HistoryListItem,
  HistoryListResponse,
  IndexRequest,
  SaveIndexRequest,
  SaveTranslationRequest,
  IndexResponse,
  Lang,
  ProgressStage,
  SourceKind,
  SummarizeEvent,
  SummarizeRequest,
  SummarizeResponse,
  TranslateRequest,
  TranslateResponse,
} from './types';
import { CodedError } from './i18n';

// Our own error codes for Vercel's error codes (sent as plain text, not JSON).
const VERCEL_ERRORS: Record<string, CodedError['code']> = {
  FUNCTION_PAYLOAD_TOO_LARGE: 'fileTooLarge',
  FUNCTION_INVOCATION_TIMEOUT: 'timeout',
};

/** Turn the server's error JSON into an Error: a CodedError when it has a code, to translate it. */
export function toError(body: ErrorResponse): Error {
  return body.code ? new CodedError(body.code, body.params, body.error) : new Error(body.error);
}

async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    // Not JSON, so our Express code didn't answer. Either the backend isn't running
    // (locally, Vite's proxy returns an empty body) or the hosting platform answered,
    // e.g. Vercel's plain-text errors like "FUNCTION_INVOCATION_TIMEOUT".
    const code = text.match(/^[A-Z][A-Z_]{5,}$/m)?.[0];
    if (code && VERCEL_ERRORS[code]) throw new CodedError(VERCEL_ERRORS[code]);
    if (code) throw new Error(`Server error ${res.status}: ${code}`);
    if (import.meta.env.DEV && !text) throw new CodedError('backendDown');
    throw new CodedError('serverError', { status: res.status });
  }

  if (!res.ok) {
    const body = data as Partial<ErrorResponse>;
    throw body.error ? toError(body as ErrorResponse) : new CodedError('serverError', { status: res.status });
  }
  return data as T;
}

/** Read a file as base64 text (without the "data:...;base64," prefix). */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
    reader.onerror = () => reject(new CodedError('readFailed'));
    reader.readAsDataURL(file);
  });
}

/** What to summarize: an uploaded file, or a YouTube link. */
export type SummarySource = { kind: 'file'; file: File } | { kind: 'video'; url: string };

/**
 * Send a file or a video link and wait for its summary, calling `onProgress` as the
 * server reports what it's doing. The server streams NDJSON: one JSON event per line.
 */
export async function summarize(
  source: SummarySource,
  lang: Lang,
  onProgress: (progress: ProgressStage) => void,
): Promise<SummarizeResponse> {
  // We send a file as base64 inside JSON instead of a binary multipart upload:
  // Vercel rejects binary request bodies over ~1 MB, but lets text through.
  const body: SummarizeRequest =
    source.kind === 'file'
      ? { fileName: source.file.name, data: await readAsBase64(source.file), lang }
      : { youtubeUrl: source.url, lang };
  const res = await fetch('/api/summarize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  let result: SummarizeResponse | null = null;
  await readNdjson<SummarizeEvent>(res, (event) => {
    if (event.type === 'progress') {
      const { type: _type, ...progress } = event;
      onProgress(progress);
    } else if (event.type === 'result') {
      result = event.result;
    } else {
      throw toError(event);
    }
  });
  if (!result) throw new CodedError('connectionClosed');
  return result;
}

/**
 * Read a streamed NDJSON response (one JSON event per line), calling `onEvent` for each
 * event as it arrives. Used by both /api/summarize and /api/ask.
 */
async function readNdjson<Event>(res: Response, onEvent: (event: Event) => void): Promise<void> {
  // Errors found before streaming starts (bad request, file too large…) come back
  // as a normal JSON error, so let readJson turn them into an Error.
  if (!res.ok || !res.headers.get('content-type')?.includes('ndjson') || !res.body) {
    await readJson<unknown>(res);
    throw new CodedError('serverError', { status: res.status });
  }

  // Read the stream chunk by chunk. A chunk can end in the middle of a line, so we
  // keep the unfinished part in `buffer` until its newline arrives.
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim()) onEvent(JSON.parse(line) as Event);
    }
  }
}

/**
 * RAG step 3: ask a question about the passages that search found. The answer arrives
 * piece by piece: `onToken` is called with each new bit of text. Returns the model that answered.
 */
export async function askQuestion(
  question: string,
  passages: AskPassage[],
  history: ChatTurn[],
  lang: Lang,
  source: SourceKind,
  onToken: (text: string) => void,
): Promise<string> {
  const body: AskRequest = { question, passages, history, lang, source };
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  let model: string | null = null;
  await readNdjson<AskEvent>(res, (event) => {
    if (event.type === 'token') onToken(event.text);
    else if (event.type === 'done') model = event.model;
    else throw toError(event);
  });
  if (!model) throw new CodedError('connectionClosed');
  return model;
}

// --- History (logged-in users; the login cookie goes along automatically) ------------

export async function listHistory(): Promise<HistoryListItem[]> {
  return (await readJson<HistoryListResponse>(await fetch('/api/history'))).items;
}

/** A saved summary, in the same shape as a fresh one. */
export async function getHistoryItem(id: string): Promise<SummarizeResponse> {
  return readJson<SummarizeResponse>(await fetch(`/api/history/${encodeURIComponent(id)}`));
}

export async function deleteHistoryItem(id: string): Promise<void> {
  await readOk(await fetch(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' }));
}

/** Remember a translation, so reopening the summary in that language costs nothing. */
export async function saveTranslation(id: string, lang: Lang, text: string): Promise<void> {
  const body: SaveTranslationRequest = { text };
  await readOk(
    await fetch(`/api/history/${encodeURIComponent(id)}/translations/${lang}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

/** Remember vectors made later ("Try again" on the Q&A index). */
export async function saveIndex(id: string, index: DocumentIndex): Promise<void> {
  const body: SaveIndexRequest = { index };
  await readOk(
    await fetch(`/api/history/${encodeURIComponent(id)}/index`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

/** For answers without a body (204): only errors need reading. */
async function readOk(res: Response): Promise<void> {
  if (!res.ok) await readJson<unknown>(res);
}

/** Make the passage vectors again, when they failed along with the summary. */
export async function rebuildIndex(passages: string[]): Promise<IndexResponse> {
  const body: IndexRequest = { passages };
  const res = await fetch('/api/index', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readJson<IndexResponse>(res);
}

/** Translate a summary into another language (when the user switches language afterwards). */
export async function translateSummary(text: string, lang: Lang): Promise<TranslateResponse> {
  const body: TranslateRequest = { text, lang };
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readJson<TranslateResponse>(res);
}

/**
 * RAG: turn a question into a vector, with the same embedding model as the document index.
 * With `history`, the server first rewrites a follow-up into a standalone question;
 * `searchQuery` in the response is what was actually searched.
 */
export async function embedQuery(text: string, model: string, history: ChatTurn[] = []): Promise<EmbedQueryResponse> {
  const body: EmbedQueryRequest = { text, model, history };
  const res = await fetch('/api/embed-query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readJson<EmbedQueryResponse>(res);
}

export async function getHealth(): Promise<HealthResponse> {
  return readJson<HealthResponse>(await fetch('/api/health'));
}
