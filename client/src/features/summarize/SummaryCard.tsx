import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, ChevronDown, CircleAlert, Copy, LoaderCircle, RotateCcw, Search } from 'lucide-react';
import { saveTranslation } from '../history/api';
import { translateSummary } from './api';
import { CodedError, errorText, useLang } from '../../i18n';
import type { Lang, SummarizeResponse } from '../../types/api';

interface SummaryCardProps {
  result: SummarizeResponse;
  /**
   * Two-column layout on big screens: fill the parent's height, keep header and footer
   * in place, and scroll only the summary text in between.
   */
  fill?: boolean;
  /** Can the chat work, and if not, why (with a way to try again). */
  qa: {
    available: boolean;
    passages: number;
    error: unknown;
    retrying: boolean;
    onRetry: () => void;
  };
}

export default function SummaryCard({ result, fill = false, qa }: SummaryCardProps) {
  const { lang, t } = useLang();
  // Trying again only helps with temporary problems, not when Q&A isn't set up at all.
  const canRetry = !(qa.error instanceof CodedError && qa.error.code === 'qaNotConfigured');
  const [copied, setCopied] = useState(false);
  // Small screens only: the summary can be folded away so the chat below is closer.
  // ("hidden lg:block" below = hidden on small screens, always shown on big ones.)
  const [collapsed, setCollapsed] = useState(false);
  const { stats } = result;

  // The summary in every language we have it in: the original, plus translations made
  // after switching language. Switching back and forth then costs nothing.
  // A summary reopened from history brings the translations made earlier.
  const [versions, setVersions] = useState<Partial<Record<Lang, string>>>({
    ...result.translations,
    [result.lang]: result.summary,
  });
  // Translation errors, per language. No entry + no version = translating right now.
  const [failed, setFailed] = useState<Partial<Record<Lang, unknown>>>({});
  const summary = versions[lang] ?? result.summary;
  const translating = !versions[lang] && !(lang in failed);

  // Switching the UI language translates the summary automatically (one quick call,
  // server/src/services/translate.ts). `started` remembers which languages were already requested:
  // effects can run twice (React's StrictMode does that on purpose in development), and
  // each language should cost only one call.
  const started = useRef(new Set<Lang>());
  useEffect(() => {
    if (versions[lang] || started.current.has(lang)) return;
    started.current.add(lang);
    const target = lang; // the user may switch again while we wait
    translateSummary(result.summary, target).then(
      ({ text }) => {
        setVersions((v) => ({ ...v, [target]: text }));
        // Saved summary: keep the translation, so reopening it in this language is free.
        if (result.historyId) {
          saveTranslation(result.historyId, target, text).catch((err) => console.warn('[history] could not save the translation:', err));
        }
      },
      (err: unknown) => setFailed((f) => ({ ...f, [target]: err })),
    );
  }, [lang, versions, result.summary, result.historyId]);

  function retry() {
    started.current.delete(lang);
    setFailed(({ [lang]: _dropped, ...rest }) => rest); // re-runs the effect above
  }

  async function copy() {
    await navigator.clipboard.writeText(summary);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const pills = [
    stats.model,
    t('progress.seconds', { seconds: stats.ms / 1000 }),
    t('summary.tokens', { count: stats.approxTokens }),
    t('summary.chunks', { count: stats.chunks }),
    // Actual summary length vs. the budget it was given (see server/src/services/summarize.ts).
    t('summary.words', { actual: summary.split(/\s+/).filter(Boolean).length, target: stats.targetWords }),
  ];

  return (
    <section className={`${cardClass} ${fill ? 'lg:flex lg:h-full lg:flex-col' : ''}`}>
      <header
        className={`flex shrink-0 items-start justify-between gap-4 border-zinc-200 px-6 py-4 dark:border-white/10 ${collapsed ? 'lg:border-b' : 'border-b'}`}
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wider text-brand-600 uppercase dark:text-brand-400">{t('summary.title')}</p>
          <p className="truncate text-sm text-zinc-500 dark:text-zinc-400">
            {/* A video's title links back to it. */}
            {result.sourceUrl ? (
              <a href={result.sourceUrl} target="_blank" rel="noreferrer" className="hover:text-brand-600 hover:underline dark:hover:text-brand-400">
                {result.fileName}
              </a>
            ) : (
              result.fileName
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={copy}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/10"
          >
            {copied ? <Check className="size-4 text-emerald-500" /> : <Copy className="size-4" />}
            {copied ? t('summary.copied') : t('summary.copy')}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            className="flex items-center gap-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 lg:hidden dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/10"
          >
            {collapsed ? t('summary.show') : t('summary.hide')}
            <ChevronDown className={`size-4 transition ${collapsed ? '' : 'rotate-180'}`} />
          </button>
        </div>
      </header>

      {/* The UI language changed after the summary was made: it's being translated. */}
      {!versions[lang] && (
        <div
          role="status"
          className={`shrink-0 items-center gap-2 border-b border-zinc-200 px-6 py-2.5 text-sm dark:border-white/10 ${collapsed ? 'hidden lg:flex' : 'flex'} ${
            translating ? 'bg-brand-50/60 text-zinc-600 dark:bg-brand-500/10 dark:text-zinc-300' : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
          }`}
        >
          {translating ? (
            <>
              <LoaderCircle className="size-4 shrink-0 animate-spin text-brand-500" />
              {t('summary.translatingTo', { language: t(`language.${lang}`) })}
            </>
          ) : (
            <>
              <CircleAlert className="size-4 shrink-0" />
              <span className="min-w-0 flex-1">{t('summary.translateFailed', { error: errorText(t, failed[lang]) })}</span>
              <button
                type="button"
                onClick={retry}
                className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-medium hover:bg-red-100 dark:hover:bg-red-500/20"
              >
                <RotateCcw className="size-3.5" />
                {t('summary.retry')}
              </button>
            </>
          )}
        </div>
      )}

      {/* `prose` (typography plugin) styles the Markdown the model returns. */}
      <div
        className={`prose prose-zinc dark:prose-invert prose-headings:font-semibold prose-headings:tracking-tight prose-h2:mt-6 prose-h2:mb-2 prose-h2:text-lg first:prose-h2:mt-0 prose-li:my-1 prose-li:marker:text-brand-500 max-w-none px-6 py-5 transition-opacity ${translating ? 'opacity-50' : ''} ${fill ? 'lg:prose-sm lg:prose-h2:text-base lg:min-h-0 lg:flex-1 lg:overflow-y-auto' : ''} ${collapsed ? 'hidden lg:block' : ''}`}
      >
        {/* remark-gfm adds GitHub-flavored Markdown: tables, strikethrough, task lists */}
        <Markdown remarkPlugins={[remarkGfm]}>{summary}</Markdown>
      </div>

      <footer
        className={`shrink-0 flex-wrap gap-2 border-t border-zinc-200 px-6 py-3 dark:border-white/10 ${collapsed ? 'hidden lg:flex' : 'flex'}`}
      >
        {result.historyId && (
          <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <Check className="size-3" />
            {t('summary.saved')}
          </span>
        )}
        {pills.map((pill) => (
          <span
            key={pill}
            className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
          >
            {pill}
          </span>
        ))}
        {/* Q&A status: can the chat work? (short document, or vectors made: see features/chat/rag.ts) */}
        {qa.available ? (
          <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <Search className="size-3" />
            {t('summary.passagesIndexed', { count: qa.passages })}
          </span>
        ) : (
          // Not just a badge: say why, and offer to try again (usually a temporary rate limit).
          <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
            <CircleAlert className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              {t('summary.qaUnavailableReason', { error: qa.error ? errorText(t, qa.error) : '' })}
            </span>
            {canRetry && (
              <button
                type="button"
                onClick={qa.onRetry}
                disabled={qa.retrying}
                className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 font-medium hover:bg-amber-500/15 disabled:opacity-60"
              >
                {qa.retrying ? <LoaderCircle className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
                {qa.retrying ? t('summary.retrying') : t('summary.retry')}
              </button>
            )}
          </div>
        )}
      </footer>
    </section>
  );
}

/** Placeholder shown while the LLM is working. */
export function SummarySkeleton() {
  return (
    <section className={`${cardClass} animate-pulse space-y-4 p-6`}>
      {['w-1/4', 'w-full', 'w-5/6', 'w-1/3', 'w-2/3', 'w-3/4', 'w-1/2'].map((width, i) => (
        <div key={i} className={`h-3.5 rounded-full bg-zinc-200 dark:bg-white/10 ${width}`} />
      ))}
    </section>
  );
}

const cardClass =
  'overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl shadow-zinc-900/5 dark:border-white/10 dark:bg-zinc-900/60 dark:shadow-black/20';
