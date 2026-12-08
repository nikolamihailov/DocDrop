import { useEffect, useState } from 'react';
import { ArrowLeft, CircleAlert, LoaderCircle, Trash2 } from 'lucide-react';
import { deleteHistoryItem, listHistory } from '../api';
import { errorText, useLang } from '../i18n';
import type { HistoryListItem } from '../types';
import { SOURCE_OPTIONS } from './SourceChoice';

interface HistoryViewProps {
  onOpen: (id: string) => void;
  onBack: () => void;
}

/** The list of the user's saved summaries (server: server/src/history.ts). */
export default function HistoryView({ onOpen, onBack }: HistoryViewProps) {
  const { lang, t } = useLang();
  const [items, setItems] = useState<HistoryListItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  // Deleting takes two clicks: the first one turns the button into "Delete?".
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(() => {
    listHistory().then(setItems, setError);
  }, []);

  async function remove(id: string) {
    if (confirming !== id) {
      setConfirming(id);
      return;
    }
    setConfirming(null);
    try {
      await deleteHistoryItem(id);
      setItems((all) => all?.filter((i) => i.id !== id) ?? null);
    } catch (err) {
      setError(err);
    }
  }

  // "4 Dec 2026, 14:05" / "4.12.2026 г., 14:05": the browser formats dates per language.
  const dates = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <section className="mx-auto mt-10 max-w-2xl">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 flex items-center gap-1.5 text-sm font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white"
      >
        <ArrowLeft className="size-4" />
        {t('auth.back')}
      </button>
      <h1 className="text-2xl font-semibold tracking-tight">{t('history.title')}</h1>
      <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">{t('history.text')}</p>

      {error !== null && (
        <p role="alert" className="mt-6 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {errorText(t, error)}
        </p>
      )}

      {items === null && error === null && (
        <p className="mt-8 flex items-center gap-2 text-sm text-zinc-500">
          <LoaderCircle className="size-4 animate-spin" />
          {t('history.loading')}
        </p>
      )}

      {items?.length === 0 && <p className="mt-8 text-sm text-zinc-500 dark:text-zinc-400">{t('history.empty')}</p>}

      {!!items?.length && (
        <ul className="mt-6 divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white/70 backdrop-blur dark:divide-white/10 dark:border-white/10 dark:bg-white/3">
          {items.map((item) => {
            const Icon = SOURCE_OPTIONS.find((o) => o.kind === item.source)!.icon;
            return (
              <li key={item.id} className="flex items-center gap-3 pr-3">
                <button
                  type="button"
                  onClick={() => onOpen(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-left transition hover:bg-zinc-900/3 dark:hover:bg-white/5"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                    <Icon className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.title}</span>
                    <span className="block text-xs text-zinc-500 dark:text-zinc-400">{dates.format(new Date(item.createdAt))}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void remove(item.id)}
                  onBlur={() => setConfirming((c) => (c === item.id ? null : c))}
                  aria-label={t('history.delete')}
                  className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium transition ${
                    confirming === item.id
                      ? 'bg-red-600 text-white'
                      : 'text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10'
                  }`}
                >
                  <Trash2 className="size-4" />
                  {confirming === item.id && t('history.confirmDelete')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
