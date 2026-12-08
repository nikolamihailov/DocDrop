// Step 1 of the pipeline, the only step that differs per source: turn a file or a video
// into TEXT. Everything after (summary, passages, index) is the same for both (pipeline.ts).
import { extractTextFromFile } from '../documents/extract.js';
import type { SourceKind, SummarizeEvent } from '../types/api.js';
import { getVideoInfo, transcribeWithGemini, videoHeader, videoProvider, watchUrl } from './youtube.js';

export interface Source {
  kind: SourceKind;
  /** Shown as the summary's title: the file name, or the video's title. */
  name: string;
  sourceUrl?: string;
  /** Produce the text, reporting progress through `send`. */
  getText: (send: (event: SummarizeEvent) => void) => Promise<string>;
}

/** An uploaded document (PDF, DOCX, TXT, MD). */
export function fileSource(fileName: string, buffer: Buffer): Source {
  return {
    kind: 'file',
    name: fileName,
    getText: async (send) => {
      send({ type: 'progress', stage: 'extracting' });
      return extractTextFromFile({ originalname: fileName, buffer });
    },
  };
}

/** A YouTube video: Gemini watches it and writes a transcript. */
export async function videoSource(id: string): Promise<Source> {
  const info = await getVideoInfo(id);
  return {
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
}
