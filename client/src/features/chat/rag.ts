// The browser side of RAG. The server sends the document's passages (and, if it could
// make them, one vector per passage) along with the summary; the page keeps them in
// memory, and searches them to find the passages that answer a question.
import type { DocumentIndex } from '../../types/api';

/**
 * A short document is sent WHOLE with every question: nothing can be missed, and no
 * search (so no vectors) is needed. ~12,000 characters is ~3,000 tokens: well within
 * one Groq request. (Searching a 6-passage document for the "top 5" can drop exactly
 * the passage that has the answer.)
 */
export const WHOLE_DOCUMENT_MAX_CHARS = 12_000;

export interface Embeddings {
  /** Embedding model that made the vectors; questions must use the same one. */
  model: string;
  dimensions: number;
  /** All vectors back to back: vector i is data[i * dimensions … (i + 1) * dimensions]. */
  data: Float32Array;
}

export interface LoadedIndex {
  chunks: string[];
  /** null when the server couldn't make the vectors: then only short documents can be chatted about. */
  embeddings: Embeddings | null;
}

/** Unpack the passages and the base64 vectors from the server (4 bytes per number). */
export function loadIndex(passages: string[], index: DocumentIndex | null): LoadedIndex {
  if (!index) return { chunks: passages, embeddings: null };

  const binary = atob(index.vectors);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const data = new Float32Array(bytes.buffer);

  if (data.length !== passages.length * index.dimensions) {
    throw new Error('Corrupt index: vector data does not match the number of passages.');
  }
  return { chunks: passages, embeddings: { model: index.model, dimensions: index.dimensions, data } };
}

/**
 * For learning: the index is also explorable in the browser console.
 * Try: docdropIndex.chunks[0], or docdropIndex.embeddings.data.slice(0, docdropIndex.embeddings.dimensions)
 */
export function exposeIndex(index: LoadedIndex) {
  (window as unknown as { docdropIndex: LoadedIndex }).docdropIndex = index;
  const vectors = index.embeddings ? `× ${index.embeddings.dimensions} numbers (${index.embeddings.model})` : '(no vectors)';
  console.info(`[rag] ${index.chunks.length} passages ${vectors}. Inspect it as window.docdropIndex`);
}

/** Whether the whole document fits in one question (see WHOLE_DOCUMENT_MAX_CHARS). */
export function fitsWhole(index: LoadedIndex): boolean {
  return index.chunks.reduce((sum, c) => sum + c.length, 0) <= WHOLE_DOCUMENT_MAX_CHARS;
}

/** The chat works when the document is short (sent whole) or can be searched. */
export function canChat(index: LoadedIndex): boolean {
  return index.chunks.length > 0 && (fitsWhole(index) || index.embeddings !== null);
}

/** Vector of chunk i (a view into the big array, no copying). */
export function vectorAt(embeddings: Embeddings, i: number): Float32Array {
  return embeddings.data.subarray(i * embeddings.dimensions, (i + 1) * embeddings.dimensions);
}

export interface SearchHit {
  /** Position of the passage in the document (0 = first). */
  chunk: number;
  /** Cosine similarity, from -1 to 1. Higher = closer in meaning. */
  score: number;
  text: string;
}

/**
 * RAG step 2: semantic search. Compare the question's vector with EVERY passage vector
 * and return the `topK` most similar passages.
 *
 * "Similar" = cosine similarity: how closely two vectors point in the same direction.
 * All vectors are normalized to length 1 (server/src/services/rag.ts), and for unit vectors the
 * cosine is simply the DOT PRODUCT: multiply the numbers pairwise and add them up.
 *
 * This is a "brute-force" search: it checks all passages. For a few hundred passages
 * it takes well under a millisecond. Vector databases use clever indexes (e.g. HNSW)
 * to avoid checking everything when there are millions of vectors.
 */
export function search(index: LoadedIndex, query: ArrayLike<number>, topK = 5): SearchHit[] {
  const { embeddings } = index;
  if (!embeddings) throw new Error('This document has no vectors to search.');
  if (query.length !== embeddings.dimensions) {
    throw new Error(`Question vector has ${query.length} numbers, the index has ${embeddings.dimensions}.`);
  }

  const hits: SearchHit[] = index.chunks.map((text, chunk) => {
    const vector = vectorAt(embeddings, chunk);
    let score = 0;
    for (let d = 0; d < embeddings.dimensions; d++) score += vector[d] * query[d];
    return { chunk, score, text };
  });

  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}
