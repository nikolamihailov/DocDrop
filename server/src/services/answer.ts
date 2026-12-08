// RAG step 3: GENERATION. Answer a question using only the passages that search found.
//
//   question + top passages (from the browser's search) → LLM → answer with citations
//
// This is the "augmented" part: instead of the model answering from memory (and possibly
// making things up), we hand it the relevant excerpts and tell it to stick to them.
//
// RAG step 4: CHAT HISTORY. LLMs are stateless: each request starts from zero. A
// "conversation" is just the earlier messages sent again with every new question.
import { chat, chatStream, type ChatMessage } from '../ai/llm.js';
import { LANGUAGE_NAMES, providersFor, questionLanguage } from '../ai/languages.js';
import type { AskPassage, ChatTurn, Lang, SourceKind } from '../types/api.js';

// What to call the source in prompts. A video's excerpts come from its transcript
// (youtube.ts), but users think of it as "the video", so answers should too.
const NOUN: Record<SourceKind, string> = { file: 'document', video: 'video' };
const VIDEO_NOTE =
  '\n- The excerpts come from the video\'s transcript: [mm:ss] is when something is said, [square brackets] describe what is shown. ' +
  'The [Video title] and [YouTube channel] lines are facts about the video: use them, e.g. for who the artist or speaker is. ' +
  'Talk about "the video", never "the transcript". When it helps, mention when something is said, like (at 12:34).';

// Prompt tuning notes (each rule fixes a problem we actually saw):
// - Too strict ("only state what's written") made it refuse questions like "is he a good
//   developer?" about a CV. Reasonable conclusions are fine, IF they say what they're based on.
// - Too loose, it filled in from general knowledge (a table of JavaScript functions the
//   document never listed). Hence: no outside knowledge, and cite every statement.
// - Language: the question's own language wins (someone may ask in English with the UI in
//   Bulgarian); the UI language only decides when the question doesn't show one, e.g. "GDPR?".
//   The code works the language out (questionLanguage) and NAMES it, in the system prompt
//   and again as the very last line. "Answer in the language of the question" wasn't enough:
//   a Bulgarian question about an English video got an English answer, because the model
//   follows the language of the long excerpts it just read.
const systemPrompt = (answerLang: Lang, source: SourceKind) => `You answer questions about a ${NOUN[source]}. You are given numbered excerpts from it.

Rules:
- Base your answer on the excerpts. Do NOT add facts from outside knowledge, even if you know them.
- You may draw reasonable conclusions from the excerpts (e.g. assess experience described in a CV), but say what they are based on.
- Cite the excerpt(s) after each statement, like [1] or [2][3]. A statement you can't cite doesn't belong in the answer.
- If the excerpts contain nothing relevant, say briefly that the ${NOUN[source]} doesn't cover it. Don't guess.
- Write your whole answer in ${LANGUAGE_NAMES[answerLang]}, even when the excerpts are in another language: translate what you use from them.
  Only short quotes (e.g. song lyrics or a title) may stay in their original language, in quotation marks.
- Be direct and concise, like a helpful chat reply. Use Markdown lists or tables only when they really help.
- Earlier messages in the conversation are context for follow-up questions (what "it" or "that" refers to).
  Facts in your answer must still come from the current excerpts.${source === 'video' ? VIDEO_NOTE : ''}`;

// --- History ----------------------------------------------------------------------
// Every earlier turn costs tokens on every new question, so we keep only the last few,
// and shorten long answers. (Real chat apps summarize old history instead of dropping it.)
const MAX_HISTORY_TURNS = 6;
const MAX_ANSWER_CHARS = 1500;

/** Validate and trim the history the browser sent. */
export function cleanHistory(history: unknown): ChatTurn[] {
  if (!Array.isArray(history)) return [];
  return history
    .filter((t): t is ChatTurn => typeof t?.question === 'string' && typeof t?.answer === 'string')
    .slice(-MAX_HISTORY_TURNS)
    .map((t) => ({
      question: t.question.slice(0, 2000),
      // Old citations like [2] pointed at THAT turn's excerpts, not the current ones:
      // remove them so the model doesn't mix up which [2] is which.
      answer: t.answer.replace(/\[\d+\]/g, '').slice(0, MAX_ANSWER_CHARS),
    }));
}

function historyMessages(history: ChatTurn[]): ChatMessage[] {
  return history.flatMap((t): ChatMessage[] => [
    { role: 'user', content: t.question },
    { role: 'assistant', content: t.answer },
  ]);
}

// --- Query rewriting --------------------------------------------------------------
// A follow-up like "and how long does that take?" is useless for search on its own: it
// has no topic words. So before searching, a quick LLM call rewrites it into a
// standalone question using the conversation ("How long does X take?").
// Also called "query condensing" or "contextualizing the question".
const REWRITE_PROMPT = `Rewrite the user's last question as a standalone search query that can be understood without the conversation.
Replace references like "it", "that", "the second one" with what they refer to.
Keep the same language as the question. If it is already standalone, return it unchanged.
Reply with the rewritten question only: no quotes, no explanation.`;

export async function rewriteQuestion(question: string, history: ChatTurn[]): Promise<string> {
  if (history.length === 0) return question; // nothing to resolve against
  try {
    const conversation = history.map((t) => `User: ${t.question}\nAssistant: ${t.answer.slice(0, 500)}`).join('\n\n');
    const rewritten = await chat(
      [
        { role: 'system', content: REWRITE_PROMPT },
        { role: 'user', content: `Conversation so far:\n${conversation}\n\nLast question: ${question}` },
      ],
      { temperature: 0, maxRetries: 1 },
    );
    return rewritten.trim().replace(/^["']|["']$/g, '').slice(0, 1000) || question;
  } catch (err) {
    // Rewriting only improves search; if it fails, searching the raw question still works.
    console.warn('[answer] question rewrite failed, searching the original question:', err);
    return question;
  }
}

// --- Answering --------------------------------------------------------------------

/**
 * Builds the final user message: the numbered excerpts, the question, and (last, where
 * models follow it best) the language to answer in.
 */
function buildPrompt(question: string, passages: AskPassage[], source: SourceKind, answerLang: Lang): string {
  const noun = NOUN[source];
  const excerpts = passages.map((p, i) => `[${i + 1}] (passage ${p.chunk + 1} of the ${noun})\n${p.text}`).join('\n\n');
  return `Excerpts from the ${noun}:\n\n${excerpts}\n\nQuestion: ${question}\n\n(Answer in ${LANGUAGE_NAMES[answerLang]}.)`;
}

/**
 * Stream an answer. Uses the default (fast) model; if it fails before writing anything
 * (rate limit, overload…), tries the large model instead. Returns the model that answered.
 */
export async function answerQuestion(
  question: string,
  passages: AskPassage[],
  history: ChatTurn[],
  lang: Lang,
  source: SourceKind,
  onToken: (text: string) => void,
): Promise<string> {
  // The answer is written in the question's language (the UI language if it has none).
  const answerLang = questionLanguage(question, lang);

  // system → earlier turns (user/assistant pairs) → excerpts + new question
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(answerLang, source) },
    ...historyMessages(history),
    { role: 'user', content: buildPrompt(question, passages, source, answerLang) },
  ];

  // For Bulgarian, Gemini goes first (see ai/languages.ts).
  const providers = providersFor(answerLang);
  for (const [i, provider] of providers.entries()) {
    let started = false;
    try {
      await chatStream(
        messages,
        (token) => {
          started = true;
          onToken(token);
        },
        { provider, temperature: 0.2 }, // low: stick close to the excerpts
      );
      return provider.model;
    } catch (err) {
      // Once text has reached the user we can't switch models mid-answer.
      if (started || i === providers.length - 1) throw err;
      console.warn(`[answer] ${provider.model} failed, trying ${providers[i + 1].model}:`, err);
    }
  }
  throw new Error('No model available to answer.');
}
