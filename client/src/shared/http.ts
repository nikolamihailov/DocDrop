// Talking to our Express backend: the shared plumbing under every feature's api.ts.
//   - sendJson / readJson: requests and answers as JSON, errors turned into Error objects
//   - readNdjson: streamed answers (one JSON event per line), for summaries and chat
// Errors with a code become CodedErrors, so they're shown in the user's language (i18n).
import { CodedError } from '../i18n';
import type { ErrorResponse } from '../types/api';

// Our own error codes for Vercel's error codes (sent as plain text, not JSON).
const VERCEL_ERRORS: Record<string, CodedError['code']> = {
  FUNCTION_PAYLOAD_TOO_LARGE: 'fileTooLarge',
  FUNCTION_INVOCATION_TIMEOUT: 'timeout',
};

/** Turn the server's error JSON into an Error: a CodedError when it has a code, to translate it. */
export function toError(body: ErrorResponse): Error {
  return body.code ? new CodedError(body.code, body.params, body.error) : new Error(body.error);
}

/** fetch() with a JSON body. (The login cookie goes along automatically: same site.) */
export function sendJson(url: string, method: 'POST' | 'PUT', body: unknown): Promise<Response> {
  return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

/** Read a JSON answer, or throw the error it carries. */
export async function readJson<T>(res: Response): Promise<T> {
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

/** For answers without a body (204): only errors need reading. */
export async function readOk(res: Response): Promise<void> {
  if (!res.ok) await readJson<unknown>(res);
}

/**
 * Read a streamed NDJSON response (one JSON event per line), calling `onEvent` for each
 * event as it arrives. Used by both /api/summarize and /api/ask.
 */
export async function readNdjson<Event>(res: Response, onEvent: (event: Event) => void): Promise<void> {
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
