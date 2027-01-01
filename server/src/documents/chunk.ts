// Step 2: split long text into pieces that fit in the model's context window.
// You will reuse this for RAG: there, chunks get turned into embeddings and
// stored for search instead of being summarized.

interface ChunkOptions {
  /** Max characters per chunk. */
  chunkSize?: number;
  /** Characters repeated between neighbouring chunks. */
  overlap?: number;
}

/**
 * Split text into chunks of at most `chunkSize` characters.
 * Prefers to cut at a paragraph break, then at the end of a sentence or line, then
 * between words. Chunks overlap slightly so a sentence on a boundary is not lost.
 */
export function chunkText(text: string, { chunkSize = 12000, overlap = 400 }: ChunkOptions = {}): string[] {
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);

    if (end < text.length) {
      end = findEnd(text, start + Math.floor(chunkSize / 2), end);
    }

    chunks.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = findStart(text, end - overlap, end);
  }

  return chunks.filter(Boolean);
}

// A sentence end (". ", "! ", "? ") or a line break.
const SENTENCE_END = /[.!?]\s+|\n+/g;

/** The best place to end a chunk between `min` and `max`. */
function findEnd(text: string, min: number, max: number): number {
  const paragraphBreak = text.lastIndexOf('\n\n', max);
  if (paragraphBreak > min) return paragraphBreak;

  const sentenceEnd = [...text.slice(min, max).matchAll(SENTENCE_END)].at(-1);
  if (sentenceEnd) return min + sentenceEnd.index + sentenceEnd[0].length;

  const space = text.lastIndexOf(' ', max);
  return space > min ? space : max; // no spaces at all: cut anyway
}

/** The best place to start the next chunk: the first sentence, or else the first word, of the overlap. */
function findStart(text: string, min: number, max: number): number {
  const overlap = text.slice(min, max);
  for (const boundary of [SENTENCE_END, /\s+/g]) {
    const match = overlap.matchAll(boundary).next().value;
    if (match && match.index + match[0].length < overlap.length) return min + match.index + match[0].length;
  }
  return min;
}
