// Summaries: the server calls this feature makes (server: routes/summaries.ts).
import { CodedError } from '../../i18n';
import { readJson, readNdjson, sendJson, toError } from '../../shared/http';
import type {
  Lang,
  ProgressStage,
  SummarizeEvent,
  SummarizeRequest,
  SummarizeResponse,
  TranslateRequest,
  TranslateResponse,
} from '../../types/api';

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
  const res = await sendJson('/api/summarize', 'POST', body);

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

/** Translate a summary into another language (when the user switches language afterwards). */
export async function translateSummary(text: string, lang: Lang): Promise<TranslateResponse> {
  const body: TranslateRequest = { text, lang };
  return readJson<TranslateResponse>(await sendJson('/api/translate', 'POST', body));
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
