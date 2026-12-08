// Shapes of the JSON the API returns. The client has a copy in client/src/types/api.ts:
// keep the two in sync when you change the API.

/** What was summarized: an uploaded document, or a YouTube video (via its transcript). */
export type SourceKind = 'file' | 'video';

/** Languages the app speaks. The UI, the summary and chat answers follow the chosen one. */
export type Lang = 'en' | 'bg';
export const LANGS: Lang[] = ['en', 'bg'];

/**
 * Errors the user can see carry a `code` (+ `params`), so the browser can show them in
 * the user's language. `error` is the English text: for logs, and as a fallback.
 */
export type ErrorCode =
  | 'fileTooLarge' // params: none
  | 'unsupportedFile' // ext, supported
  | 'unreadableFile' // type
  | 'noText'
  | 'questionTooLong'
  | 'textTooLong'
  | 'limitReached' // model, minutes
  | 'rateLimited' // model
  | 'overloaded' // model
  | 'emptyAnswer' // model
  | 'requestFailed' // model, status
  | 'qaNotConfigured'
  | 'indexModelMismatch'
  | 'invalidYouTubeUrl'
  | 'videoUnavailable'
  | 'videoNotConfigured'
  | 'unauthorized'
  | 'notFound'
  // Only the browser produces these:
  | 'timeout'
  | 'backendDown'
  | 'serverError' // status
  | 'connectionClosed'
  | 'readFailed';

export type ErrorParams = Record<string, string | number>;

/**
 * Body of POST /api/summarize: a file, or a YouTube link. `lang`: language to write the summary in.
 * For a file, `data` is its bytes, base64-encoded.
 */
export type SummarizeRequest = { lang: Lang } & (
  | { fileName: string; data: string }
  | { youtubeUrl: string }
);

export interface SummaryStats {
  characters: number;
  approxTokens: number;
  chunks: number;
  model: string;
  ms: number;
  /** Word budget the summary was asked for (scales with the document). */
  targetWords: number;
}

/**
 * The vectors that make the document's passages searchable, for Q&A (RAG). The browser
 * keeps them. Passage i (SummarizeResponse.passages) belongs to vector i.
 */
export interface DocumentIndex {
  /** Embedding model that made the vectors; questions must use the same one. */
  model: string;
  /** Numbers per vector. */
  dimensions: number;
  /** All vectors, normalized, packed as base64-encoded float32 (passages.length × dimensions). */
  vectors: string;
}

/** Body of POST /api/index: make the vectors again (when they failed with the summary). */
export interface IndexRequest {
  passages: string[];
}

export interface IndexResponse {
  index: DocumentIndex;
}

export interface SummarizeResponse {
  /** The file's name, or the video's title. */
  fileName: string;
  source: SourceKind;
  /** For a video: its link. */
  sourceUrl?: string;
  summary: string;
  /** Language the summary is written in. */
  lang: Lang;
  stats: SummaryStats;
  /** The document split into small passages, for the chat. Always there. */
  passages: string[];
  /** null when the vectors couldn't be made; then indexError says why. */
  index: DocumentIndex | null;
  /** Set when the summary was saved to the user's history (logged in). */
  historyId?: string;
  /** From history: translations of the summary made earlier, by language. */
  translations?: Partial<Record<Lang, string>>;
  indexError: ErrorResponse | null;
}

/** What the server is doing right now, streamed to the client while it works. */
export type ProgressStage =
  | { stage: 'extracting' }
  | { stage: 'watching'; model: string } // a video: Gemini is watching it to write a transcript
  | { stage: 'summarizing'; part: number; total: number; model: string }
  | { stage: 'combining' }
  | { stage: 'fallback'; model: string } // the long-document model failed, using this one instead
  | { stage: 'waiting'; seconds: number }; // rate-limited by the LLM provider

/**
 * POST /api/summarize streams these as NDJSON: one JSON object per line.
 * Zero or more `progress` events, then exactly one `result` or `error`.
 */
export type SummarizeEvent =
  | ({ type: 'progress' } & ProgressStage)
  | { type: 'result'; result: SummarizeResponse }
  | ({ type: 'error' } & ErrorResponse);

/** One earlier exchange in the conversation. The LLM remembers nothing, so we resend these. */
export interface ChatTurn {
  question: string;
  answer: string;
}

/** Body of POST /api/embed-query: turn a question into a vector (RAG search). */
export interface EmbedQueryRequest {
  text: string;
  /** The index's embedding model: the question must be embedded with the same one. */
  model: string;
  /** Earlier turns: used to rewrite a follow-up ("and the second one?") into a standalone question. */
  history?: ChatTurn[];
}

export interface EmbedQueryResponse {
  /** Normalized (length 1), so a dot product with a passage vector is their cosine similarity. */
  vector: number[];
  /** The text that was actually embedded: the question itself, or its rewritten standalone version. */
  searchQuery: string;
}

/** A passage the browser's search picked, sent along with the question. */
export interface AskPassage {
  /** Position of the passage in the document (0 = first). */
  chunk: number;
  text: string;
}

/** Body of POST /api/ask: RAG step 3, answer a question from the given passages. */
export interface AskRequest {
  question: string;
  passages: AskPassage[];
  /** Earlier turns of the conversation, oldest first. */
  history?: ChatTurn[];
  /** The UI language: used when the question's own language is unclear. */
  lang: Lang;
  /** A video's passages come from its transcript: the answer then talks about "the video". */
  source?: SourceKind;
}

/**
 * POST /api/ask streams these as NDJSON: many `token` events (pieces of the answer as the
 * model writes it), then exactly one `done` or `error`.
 */
export type AskEvent =
  | { type: 'token'; text: string }
  | { type: 'done'; model: string }
  | ({ type: 'error' } & ErrorResponse);

/** Body of POST /api/translate: translate a (Markdown) summary into another language. */
export interface TranslateRequest {
  text: string;
  lang: Lang;
}

export interface TranslateResponse {
  text: string;
  model: string;
}

export interface HealthResponse {
  ok: boolean;
  model: string | null;
  /** Model used for long documents, if one is configured. */
  largeModel: string | null;
  /** Whether accounts + history are available (a database is configured). */
  accounts: boolean;
}

/** GET /api/history: the user's saved summaries, newest first. */
export interface HistoryListItem {
  id: string;
  title: string;
  source: SourceKind;
  sourceUrl: string | null;
  lang: Lang;
  /** ISO date-time. */
  createdAt: string;
}

export interface HistoryListResponse {
  items: HistoryListItem[];
}

/** PUT /api/history/:id/translations/:lang: remember a translation of the summary. */
export interface SaveTranslationRequest {
  text: string;
}

/** PUT /api/history/:id/index: remember vectors made later (the "Try again" button). */
export interface SaveIndexRequest {
  index: DocumentIndex;
}

export interface ErrorResponse {
  error: string;
  code?: ErrorCode;
  params?: ErrorParams;
}
