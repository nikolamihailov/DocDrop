import { CircleAlert, Sparkles } from 'lucide-react';
import { errorText, useLang } from '../../i18n';
import Dropzone from './Dropzone';
import LinkInput from './LinkInput';
import ModeHeader from './ModeHeader';
import SourceChoice from './SourceChoice';
import type { Summarize } from './useSummarize';

/**
 * The input area: first the choice (document or video), then that input with the
 * Summarize button, and any error below. State and actions come from useSummarize().
 */
export default function SummarizeForm({ summarize }: { summarize: Summarize }) {
  const { t } = useLang();
  const { mode, file, link, state, source, loading, chooseMode, changeFile, changeLink, run } = summarize;

  return (
    <div className="space-y-4">
      {mode === null ? (
        <SourceChoice onChoose={chooseMode} />
      ) : (
        <>
          <ModeHeader mode={mode} onChange={() => chooseMode(null)} disabled={loading} />
          {mode === 'file' ? (
            <Dropzone file={file} onFileChange={changeFile} disabled={loading} />
          ) : (
            <LinkInput value={link} onChange={changeLink} onSubmit={() => void run()} disabled={loading} />
          )}

          <button
            type="button"
            onClick={() => void run()}
            disabled={!source || loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 font-medium text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
          >
            {/* No spinner here: while loading, the progress card below shows what's happening. */}
            <Sparkles className="size-5" />
            {loading ? t('upload.summarizing') : t('upload.summarize')}
          </button>
        </>
      )}

      {state.status === 'error' && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          <CircleAlert className="mt-0.5 size-5 shrink-0" />
          <p>{errorText(t, state.error)}</p>
        </div>
      )}
    </div>
  );
}
