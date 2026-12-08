import { FileText, SquarePlay, type LucideIcon } from 'lucide-react';
import { useLang, type MessageKey } from '../i18n';
import type { SourceKind } from '../types';

/**
 * The ways to get a summary. Shared by the start screen (below) and the menu, so a new
 * source (e.g. a web page) is added in one place.
 */
export const SOURCE_OPTIONS: { kind: SourceKind; icon: LucideIcon; title: MessageKey; text: MessageKey; hint: MessageKey }[] = [
  { kind: 'file', icon: FileText, title: 'choose.fileTitle', text: 'choose.fileText', hint: 'menu.fileHint' },
  { kind: 'video', icon: SquarePlay, title: 'choose.videoTitle', text: 'choose.videoText', hint: 'menu.videoHint' },
];

/** The start screen: two equal cards, "a document" or "a YouTube video". */
export default function SourceChoice({ onChoose }: { onChoose: (kind: SourceKind) => void }) {
  const { t } = useLang();

  return (
    <section aria-labelledby="choose-title">
      <h2 id="choose-title" className="mb-4 text-center text-sm font-medium text-zinc-500 dark:text-zinc-400">
        {t('choose.title')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {SOURCE_OPTIONS.map(({ kind, icon: Icon, title, text }) => (
          <button
            key={kind}
            type="button"
            onClick={() => onChoose(kind)}
            className="group flex flex-col items-center gap-4 rounded-2xl border border-zinc-200 bg-white/70 px-6 py-8 text-center shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-lg hover:shadow-brand-500/10 focus-visible:border-brand-400 focus-visible:ring-2 focus-visible:ring-brand-500/30 focus-visible:outline-none dark:border-white/10 dark:bg-white/3 dark:hover:border-brand-400/60"
          >
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 transition group-hover:scale-105 dark:bg-brand-500/15 dark:text-brand-300">
              <Icon className="size-7" />
            </span>
            <span>
              <span className="block text-lg font-semibold text-zinc-900 dark:text-white">{t(title)}</span>
              <span className="mt-1.5 block text-sm text-zinc-500 dark:text-zinc-400">{t(text)}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
