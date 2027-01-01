// Step 1 of the pipeline: turn an uploaded file (binary) into plain text.
// LLMs only understand text, so every document format needs a parser.
import path from 'node:path';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { UserError } from '../lib/errors.js';
import { repairCyrillic } from './encoding.js';

export const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md'];

// The uploaded file: its original name (for the extension) and its bytes.
export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
}

export async function extractTextFromFile(file: UploadedFile): Promise<string> {
  const ext = path.extname(file.originalname).toLowerCase();
  let text: string;

  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    const supported = SUPPORTED_EXTENSIONS.join(', ');
    throw new UserError(`Unsupported file type "${ext}". Supported: ${supported}`, 'unsupportedFile', { ext, supported });
  }

  try {
    if (ext === '.pdf') {
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer));
      ({ text } = await extractText(pdf, { mergePages: true }));
      text = repairCyrillic(text);
    } else if (ext === '.docx') {
      ({ value: text } = await mammoth.extractRawText({ buffer: file.buffer }));
    } else {
      text = file.buffer.toString('utf8');
    }
  } catch (err) {
    // A broken or password-protected file is the user's input, not a server bug.
    console.warn('[extract] could not parse file:', err);
    const type = ext.slice(1).toUpperCase();
    throw new UserError(`Could not read this ${type} file. It may be damaged or password-protected.`, 'unreadableFile', { type });
  }

  // Collapse noisy whitespace that PDF/DOCX parsers often produce.
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  if (!text) {
    // Scanned PDFs are pictures of text; reading them would need OCR.
    throw new UserError('No text found in the document (is it a scanned PDF?)', 'noText');
  }
  return text;
}
