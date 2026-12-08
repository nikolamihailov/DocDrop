// YouTube videos: turn a video into text, so the normal pipeline can summarize it and
// index it for Q&A, exactly like a document.
//
//   YouTube link → Gemini watches the video → transcript text → (the usual) summary + index
//
// Gemini can read a public YouTube video straight from its URL: picture and sound, so it
// also works for videos without captions. That's a feature of Gemini's OWN API
// (generateContent), not of the OpenAI-compatible one ai/llm.ts uses for everything else,
// so this file makes one request of a different shape. Same key, same retry logic.
import { AppError, UserError } from '../lib/errors.js';
import { getProvider, withRetry, type LlmProvider } from '../ai/llm.js';

export const INVALID_URL_MESSAGE = 'This is not a YouTube video link.';

/**
 * The video ID (11 characters) from any common YouTube link, or null:
 *   youtube.com/watch?v=ID · youtu.be/ID · youtube.com/shorts/ID · /embed/ID · /live/ID
 */
export function parseYouTubeId(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? null;
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/**
 * The video's title, from YouTube's public oEmbed endpoint (the one websites use to embed
 * a video). No key needed. Only cosmetic: if it fails, we show the ID instead.
 */
export async function getVideoInfo(id: string): Promise<{ title: string; channel: string | null }> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl(id))}`);
    if (res.ok) {
      const data = (await res.json()) as { title?: string; author_name?: string };
      return { title: data.title || `YouTube ${id}`, channel: data.author_name || null };
    }
  } catch (err) {
    console.warn('[youtube] could not get the title:', err);
  }
  return { title: `YouTube ${id}`, channel: null };
}

/**
 * The lines put at the top of a video's text, before it's summarized and split into
 * passages. The transcript only has what's SAID and shown: for a music video that's the
 * lyrics, so "who sings this?" had no answer although the artist is in the title.
 * With this header, the summary, the chat and its search all know title and channel.
 */
export function videoHeader(info: { title: string; channel: string | null }): string {
  return [`[Video title: ${info.title}]`, info.channel && `[YouTube channel: ${info.channel}]`].filter(Boolean).join('\n');
}

// --- Gemini -------------------------------------------------------------------------------

/**
 * The Gemini provider for videos: the LARGE_LLM_* settings, if they point at Gemini.
 * VIDEO_MODEL can pick a different Gemini model for videos (default: LARGE_LLM_MODEL).
 */
export function videoProvider(): (LlmProvider & { nativeBaseUrl: string }) | null {
  const large = getProvider('large');
  if (!large || !large.baseUrl.includes('generativelanguage.googleapis.com')) return null;
  return {
    ...large,
    model: process.env.VIDEO_MODEL || large.model,
    // ".../v1beta/openai" is the OpenAI-compatible API; ".../v1beta" is Gemini's own.
    nativeBaseUrl: large.baseUrl.replace(/\/openai$/, ''),
  };
}

// We ask for a transcript, not a summary: the summary step (summarize.ts) then works the
// same as for documents, and the chat can search the transcript. Timestamps make the
// sources in the chat point at a moment in the video.
const TRANSCRIPT_PROMPT = `Write a transcript of this video, in the language that is spoken in it.
- Write down everything that is said, as close to word for word as you can.
- Start a new paragraph every 30–60 seconds or when the topic changes, beginning with its timestamp, like [12:34].
- When something important is only shown, not said (slides, on-screen text, code, diagrams, demonstrations), describe it briefly in square brackets.
- No introduction, no summary, no closing remarks: only the transcript.`;

// Only the parts of Gemini's response we use.
interface GenerateContentResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  usageMetadata?: Record<string, unknown>;
}

/** Have Gemini watch a public YouTube video and write its transcript. */
export async function transcribeWithGemini(
  id: string,
  onRateLimit?: (waitMs: number) => void,
): Promise<{ text: string; model: string }> {
  const provider = videoProvider();
  if (!provider) {
    throw new AppError('Videos need a Gemini model: set LARGE_LLM_* to Gemini in .env.', 'videoNotConfigured');
  }
  const { model } = provider;

  const send = () =>
    fetch(`${provider.nativeBaseUrl}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': provider.apiKey ?? '' },
      body: JSON.stringify({
        contents: [{ parts: [{ file_data: { file_uri: watchUrl(id) } }, { text: TRANSCRIPT_PROMPT }] }],
        generationConfig: {
          temperature: 0.1,
          // A video costs tokens per second (picture + sound). Low resolution is ~3× cheaper,
          // and slides and faces are still readable: what matters here is the speech.
          mediaResolution: 'MEDIA_RESOLUTION_LOW',
        },
      }),
    });

  let res: Response;
  try {
    // Few retries: when Gemini is overloaded, a quick error beats a long wait.
    res = await withRetry(provider, model, send, { maxRetries: 2, onRateLimit });
  } catch (err) {
    // 400/403/404 here means Gemini couldn't open the video: private, age-restricted,
    // removed, or too long for the free tier. That's about the video, not a server bug.
    const status = err instanceof AppError ? Number(err.params?.status) : 0;
    if ([400, 403, 404].includes(status)) {
      console.warn('[youtube] Gemini could not read the video:', err);
      throw new UserError(
        'Gemini could not open this video. It may be private, age-restricted or too long.',
        'videoUnavailable',
      );
    }
    throw err;
  }

  const data = (await res.json()) as GenerateContentResponse;
  if (data.usageMetadata) console.log(`[youtube] ${model} tokens:`, data.usageMetadata);
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
  if (!text) {
    throw new AppError(`${model} returned an empty transcript. Please try again.`, 'emptyAnswer', { model });
  }
  // MAX_TOKENS: a very long video's transcript was cut off. Still worth summarizing.
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
    console.warn(`[youtube] transcript ended early (finishReason: ${candidate.finishReason})`);
  }
  return { text, model };
}

/** Validate a link from the request: the video ID, or a 400 error. */
export function requireYouTubeId(link: unknown): string {
  const id = typeof link === 'string' ? parseYouTubeId(link) : null;
  if (!id) throw new UserError(INVALID_URL_MESSAGE, 'invalidYouTubeUrl');
  return id;
}
