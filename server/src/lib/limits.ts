// Size limits for what the browser may send, in one place. They keep requests (and the
// AI calls they trigger) small and cheap, and protect the server from huge bodies.
import { UserError } from './errors.js';

/**
 * Max size of an uploaded file. The client sends it base64-encoded, which is ~4/3 bigger,
 * and Vercel caps request bodies at 4.5 MB: 3 MB × 4/3 = 4 MB fits.
 */
export const MAX_FILE_BYTES = 3 * 1024 * 1024;

/** A chat question. */
export const MAX_QUESTION_CHARS = 2000;

/** Passages sent with one question: big enough for a whole small document (~12,000 chars). */
export const MAX_PASSAGES = 20;
export const MAX_PASSAGE_CHARS = 20_000; // all passages together

/** A summary to translate: at most ~900 words, so this is plenty. */
export const MAX_TRANSLATE_CHARS = 20_000;

/** Passages to (re)index: ~3 MB of text at 1,500 characters each. */
export const MAX_INDEX_PASSAGES = 2000;

export const fileTooLarge = () => new UserError('File is too large. The maximum size is 3 MB.', 'fileTooLarge');
export const questionTooLong = () => new UserError('Question is too long (max 2,000 characters).', 'questionTooLong');
