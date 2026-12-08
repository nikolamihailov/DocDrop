// POST /api/summarize  a file or a YouTube link → summary (streamed progress, NDJSON)
// POST /api/translate  a finished summary → another language
import { Router } from 'express';
import { parseLang } from '../ai/languages.js';
import { toErrorResponse, UserError } from '../lib/errors.js';
import { fileTooLarge, MAX_FILE_BYTES, MAX_TRANSLATE_CHARS } from '../lib/limits.js';
import { startNdjson } from '../lib/ndjson.js';
import { getUser } from '../services/auth.js';
import { summarizeSource } from '../services/pipeline.js';
import { fileSource, videoSource, type Source } from '../services/sources.js';
import { translateText } from '../services/translate.js';
import { requireYouTubeId } from '../services/youtube.js';
import type { SummarizeEvent, TranslateRequest, TranslateResponse } from '../types/api.js';

export const summariesRouter = Router();

summariesRouter.post('/summarize', async (req, res) => {
  // Problems with the request itself are thrown BEFORE streaming starts, so they still
  // become normal JSON errors with a 4xx status (see lib/errorHandler.ts).
  const body = (req.body ?? {}) as Partial<{ fileName: string; data: string; youtubeUrl: string; lang: string }>;
  const lang = parseLang(body.lang);
  // Logged in? Then the summary is saved to their history at the end.
  const user = await getUser(req);

  let source: Source;
  if (typeof body.youtubeUrl === 'string') {
    source = await videoSource(requireYouTubeId(body.youtubeUrl));
  } else {
    const { fileName, data } = body;
    if (typeof fileName !== 'string' || typeof data !== 'string' || !fileName || !data) {
      throw new UserError('Expected JSON { fileName, data, lang } (file base64-encoded) or { youtubeUrl, lang }');
    }
    // Uploads arrive base64-encoded inside JSON, not as a binary multipart upload: on
    // Vercel Services, raw binary bodies over ~1 MB are rejected before reaching our code.
    const buffer = Buffer.from(data, 'base64');
    if (buffer.length > MAX_FILE_BYTES) throw fileTooLarge();
    source = fileSource(fileName, buffer);
  }

  // From here on, the status is 200 and everything (including errors) is an event.
  const send = startNdjson<SummarizeEvent>(res);
  try {
    send({ type: 'result', result: await summarizeSource(source, lang, user, send) });
  } catch (err) {
    if (!(err instanceof UserError)) console.error(err);
    send({ type: 'error', ...toErrorResponse(err) });
  } finally {
    res.end();
  }
});

// When the user switches language after a summary was made: one quick call instead of
// summarizing the whole document again.
summariesRouter.post('/translate', async (req, res) => {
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
