import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, MessagesSquare, RotateCcw } from 'lucide-react';
import { askQuestion, embedQuery } from './api';
import { useLang } from '../../i18n';
import { fitsWhole, search, type LoadedIndex, type SearchHit } from './rag';
import type { ChatTurn, SourceKind } from '../../types/api';
import Message, { type Turn } from './Message';

interface ChatPanelProps {
  index: LoadedIndex;
  /** Document or video: changes the wording ("this video") and the answer prompt. */
  source: SourceKind;
}

// --- Retrieval strategy -------------------------------------------------------------
// A small document is sent WHOLE with every question (fitsWhole in rag.ts); only bigger
// documents need RAG search.
// For bigger documents: how many passages search picks. More = more context, more tokens.
const TOP_K = 6;

// Keys under chat.suggestions in the locale files.
const SUGGESTIONS = ['about', 'important', 'todo'] as const;


/**
 * Chat about the document, RAG behind the scenes:
 *   1. pick the passages: the whole document if it's small, otherwise search (rag.ts)
 *   2. send question + passages + earlier turns to the LLM, stream back the answer
 */
export default function ChatPanel({ index, source }: ChatPanelProps) {
  const { lang, t } = useLang();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const messagesRef = useRef<HTMLDivElement>(null);
  const busy = turns.some((t) => t.status === 'thinking' || t.status === 'answering');

  const wholeDocument = useMemo(() => fitsWhole(index), [index]);

  // Follow the conversation: keep the newest message in view while the answer streams.
  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns]);

  function updateTurn(i: number, change: (t: Turn) => Partial<Turn>) {
    setTurns((all) => all.map((t, j) => (j === i ? { ...t, ...change(t) } : t)));
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;

    // The LLM is stateless: the conversation so far goes along with every question.
    const history: ChatTurn[] = turns
      .filter((t) => t.status === 'done')
      .map((t) => ({ question: t.question, answer: t.answer }));

    const i = turns.length;
    setTurns((all) => [...all, { question: q, searchQuery: null, sources: [], answer: '', status: 'thinking' }]);
    setInput('');

    try {
      // 1. RETRIEVAL
      let sources: SearchHit[];
      let searchQuery: string | null = null;
      if (wholeDocument || !index.embeddings) {
        sources = index.chunks.map((text, chunk) => ({ chunk, text, score: 1 }));
      } else {
        const embedded = await embedQuery(q, index.embeddings.model, history); // follow-ups get rewritten first
        searchQuery = embedded.searchQuery;
        sources = search(index, embedded.vector, TOP_K);
        // For learning: the similarity scores, which the page doesn't show.
        console.info('[rag] closest passages:', sources.map((s) => `${s.chunk + 1} (${s.score.toFixed(2)})`).join(', '));
      }
      updateTurn(i, () => ({ sources, searchQuery, status: 'answering' }));

      // 2. GENERATION, streamed
      await askQuestion(
        q,
        sources.map(({ chunk, text }) => ({ chunk, text })),
        history,
        lang,
        source,
        (token) => updateTurn(i, (turn) => ({ answer: turn.answer + token })),
      );
      updateTurn(i, () => ({ status: 'done' }));
    } catch (err) {
      updateTurn(i, () => ({ status: 'error', error: err }));
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(input);
  }

  return (
    <section className="flex max-h-[80vh] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl shadow-zinc-900/5 lg:h-full lg:max-h-none dark:border-white/10 dark:bg-zinc-900/60 dark:shadow-black/20">
      <header className="flex items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3 dark:border-white/10">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <MessagesSquare className="size-4 text-brand-500" />
          {t('chat.title', { context: source })}
        </p>
        {turns.length > 0 && (
          <button
            type="button"
            onClick={() => setTurns([])}
            disabled={busy}
            title={t('chat.newChatTitle')}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <RotateCcw className="size-3.5" />
            {t('chat.newChat')}
          </button>
        )}
      </header>

      {/* Messages: scroll on their own, so the input stays in place */}
      <div ref={messagesRef} className="min-h-64 flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {turns.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-4 py-6 text-center">
            <p className="max-w-xs text-sm text-zinc-500 dark:text-zinc-400">
              {t('chat.intro', { context: source })}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((key) => t(`chat.suggestions.${key}`, { context: source })).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void ask(s)}
                  className="rounded-full border border-zinc-200 px-3 py-1.5 text-xs text-zinc-600 transition hover:border-brand-400 hover:text-brand-600 dark:border-white/10 dark:text-zinc-300 dark:hover:border-brand-400/60 dark:hover:text-brand-300"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn, t) => (
          <Message key={t} turn={turn} total={index.chunks.length} source={source} />
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-zinc-200 p-3 dark:border-white/10">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={turns.length ? t('chat.followUpPlaceholder') : t('chat.askPlaceholder')}
          maxLength={2000}
          className="min-w-0 flex-1 rounded-xl bg-zinc-100 px-4 py-2.5 text-sm outline-none placeholder:text-zinc-400 focus:ring-2 focus:ring-brand-500/30 dark:bg-white/5"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          aria-label={t('chat.send')}
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-600 text-white transition hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowUp className="size-5" />
        </button>
      </form>
    </section>
  );
}
