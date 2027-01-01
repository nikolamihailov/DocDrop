import { useRef, useState } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronDown, CircleAlert, FileText } from 'lucide-react';
import { errorText, useLang } from '../../i18n';
import type { SourceKind } from '../../types/api';
import type { SearchHit } from './rag';

/** One question and its answer, as the chat panel keeps them. */
export interface Turn {
  question: string;
  /** What was searched (the question or its standalone rewrite); null when the whole document was sent. */
  searchQuery: string | null;
  /** Passages sent to the AI, numbered [1], [2]… in this order. Only the cited ones are shown. */
  sources: SearchHit[];
  /** The answer so far: it grows as tokens stream in. */
  answer: string;
  status: 'thinking' | 'answering' | 'done' | 'error';
  /** Kept as the error itself, so it's shown in the current language. */
  error?: unknown;
}

/** One exchange: the question bubble, the streamed answer with clickable citations, and its sources. */
export default function Message({ turn, total, source }: { turn: Turn; total: number; source: SourceKind }) {
  const { t } = useLang();
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [openSource, setOpenSource] = useState<number | null>(null);
  const sourcesRef = useRef<HTMLDivElement>(null);

  const answer = splitCitations(turn.answer);
  // Keep each passage's original number: it's the one the answer cites.
  const cited = turn.sources.map((hit, i) => ({ hit, n: i + 1 })).filter(({ n }) => answer.includes(`[${n}]`));

  /** Clicking a citation like [2] opens the sources with that one expanded. */
  function cite(n: number) {
    setSourcesOpen(true);
    setOpenSource(n);
    requestAnimationFrame(() => sourcesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  const markdownComponents: Components = {
    // Citations are turned into links to "#source-N" (see linkCitations below).
    a: ({ href, children }) => {
      const n = Number(href?.match(/^#source-(\d+)$/)?.[1]);
      return n ? (
        <button
          type="button"
          onClick={() => cite(n)}
          className="mx-px rounded bg-brand-500/15 px-1 align-baseline text-[0.7rem] font-semibold text-brand-700 no-underline hover:bg-brand-500/30 dark:text-brand-300"
        >
          {n}
        </button>
      ) : (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    },
    // Wide tables scroll sideways instead of breaking the bubble.
    table: ({ children }) => (
      <div className="overflow-x-auto">
        <table>{children}</table>
      </div>
    ),
  };

  return (
    <div className="space-y-2">
      {/* The question */}
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-4 py-2 text-sm whitespace-pre-wrap text-white">
          {turn.question}
        </p>
      </div>

      {/* The answer */}
      <div className="flex justify-start">
        <div className="max-w-[92%] min-w-0 rounded-2xl rounded-bl-md bg-zinc-100 px-4 py-3 dark:bg-white/5">
          {!turn.answer && turn.status !== 'error' && <TypingDots />}

          {turn.answer && (
            <div className="prose prose-zinc prose-sm dark:prose-invert prose-p:my-1.5 prose-ul:my-1.5 prose-li:my-0.5 prose-table:my-2 prose-th:px-2 prose-td:px-2 max-w-none">
              <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                {linkCitations(answer, turn.sources.length)}
              </Markdown>
            </div>
          )}

          {turn.status === 'error' && (
            <p className="flex items-start gap-2 text-sm text-red-600 dark:text-red-300">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {errorText(t, turn.error)}
            </p>
          )}

          {cited.length > 0 && (
            <div ref={sourcesRef} className="mt-2">
              <button
                type="button"
                onClick={() => setSourcesOpen((o) => !o)}
                className="flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                <FileText className="size-3.5" />
                {turn.searchQuery === null ? t('chat.basedOnWholeDocument', { context: source }) : t('chat.sources', { count: cited.length })}
                <ChevronDown className={`size-3.5 transition ${sourcesOpen ? 'rotate-180' : ''}`} />
              </button>

              {sourcesOpen && (
                <div className="mt-2 space-y-1.5 border-t border-zinc-200 pt-2 dark:border-white/10">
                  {/* How the passages were chosen: useful to understand an answer */}
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {turn.searchQuery === null
                      ? t('chat.allPassagesSent', { count: total, context: source })
                      : t('chat.searchedFor', { query: turn.searchQuery, count: turn.sources.length, total, context: source })}
                  </p>
                  {cited.map(({ hit, n }) => (
                    <SourceRow
                      key={hit.chunk}
                      n={n}
                      hit={hit}
                      total={total}
                      open={openSource === n}
                      onToggle={() => setOpenSource((o) => (o === n ? null : n))}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SourceRow({
  n,
  hit,
  total,
  open,
  onToggle,
}: {
  n: number;
  hit: SearchHit;
  total: number;
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useLang();
  const text = joinWrappedLines(hit.text);
  return (
    <div className="rounded-lg bg-white/60 dark:bg-black/20">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-2 px-2.5 py-2 text-left text-xs">
        <span className="shrink-0 rounded bg-brand-500/15 px-1.5 font-semibold text-brand-700 dark:text-brand-300">{n}</span>
        <span className="min-w-0 flex-1">
          <span className="font-medium text-zinc-500 dark:text-zinc-400">{t('chat.passage', { n: hit.chunk + 1, total })}</span>
          {!open && <span className="mt-0.5 block leading-relaxed break-words text-zinc-600 dark:text-zinc-300">{preview(text)}</span>}
        </span>
        <ChevronDown className={`mt-0.5 size-3.5 shrink-0 text-zinc-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <p className="px-2.5 pb-2.5 text-xs leading-relaxed break-words whitespace-pre-line text-zinc-700 dark:text-zinc-300">{text}</p>
      )}
    </div>
  );
}

/** PDFs break lines at the page's edge. A line that starts with a small letter continues the previous one. */
function joinWrappedLines(text: string): string {
  return text.replace(/[ \t]*\n[ \t]*(?=\p{Ll})/gu, ' ');
}

/** The first ~140 characters, cut between words. */
function preview(text: string): string {
  return text.length <= 140 ? text : `${text.slice(0, 140).replace(/\s+\S*$/, '')}…`;
}

/** The AI sometimes groups citations, like "[1, 3]": write them as "[1][3]". */
function splitCitations(answer: string): string {
  return answer.replace(/\[\d+(?:\s*,\s*\d+)+\]/g, (group) => (group.match(/\d+/g) ?? []).map((n) => `[${n}]`).join(''));
}

/** Turn "[2]" in the answer into a Markdown link to source 2, so it renders as a button. */
function linkCitations(answer: string, count: number): string {
  return answer.replace(/\[(\d+)\]/g, (match, n: string) =>
    Number(n) >= 1 && Number(n) <= count ? `[\\[${n}\\]](#source-${n})` : match,
  );
}

/** The "…" animation while the answer is on its way. */
function TypingDots() {
  const { t } = useLang();
  return (
    <span className="flex gap-1 py-1.5" aria-label={t('chat.thinking')}>
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="size-1.5 animate-bounce rounded-full bg-zinc-400"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}
