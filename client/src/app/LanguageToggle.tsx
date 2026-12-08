import { useLang } from '../i18n';
import { LANGS } from '../types/api';

/** EN | BG switch. Changes the UI right away; summaries and answers follow from the next request. */
export default function LanguageToggle() {
  const { lang, setLang, t } = useLang();
  return (
    <div
      role="group"
      aria-label={t('language.label')}
      className="flex shrink-0 gap-0.5 rounded-full border border-zinc-200 bg-white/70 p-1 text-sm font-semibold backdrop-blur dark:border-white/10 dark:bg-white/5"
    >
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLang(l)}
          aria-pressed={l === lang}
          title={t(`language.${l}`)}
          className={`min-w-11 rounded-full px-3.5 py-1.5 uppercase transition ${
            l === lang
              ? 'bg-brand-600 text-white'
              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white'
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
