import { useLang } from '../i18n';
import type { Backend } from './health';

/** The big title on the home screen, with the models the server uses. */
export default function Hero({ backend }: { backend: Backend }) {
  const { t } = useLang();
  return (
    <header className="mt-16 mb-10 text-center">
      <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
        {t('header.heroTitle')}{' '}
        <span className="bg-linear-to-r from-brand-500 to-orange-500 bg-clip-text text-transparent">{t('header.heroHighlight')}</span>
      </h1>
      {/* Which models are behind it (after a summary, its card shows the one used). */}
      <div className="mt-5 flex justify-center">
        <BackendBadge backend={backend} />
      </div>
      <p className="mx-auto mt-5 max-w-md text-zinc-600 dark:text-zinc-400">{t('header.heroText')}</p>
    </header>
  );
}

function BackendBadge({ backend }: { backend: Backend }) {
  const { t } = useLang();
  const [dot, label] =
    backend === null
      ? ['bg-zinc-400', t('header.connecting')]
      : backend === false
        ? ['bg-red-500', t('header.backendOffline')]
        : ['bg-emerald-500', backend.length ? backend.join(' + ') : t('header.noModel')];

  return (
    <span className="flex min-w-0 items-center gap-2 rounded-full border border-zinc-200 bg-white/70 px-3 py-1 text-xs font-medium text-zinc-600 backdrop-blur dark:border-white/10 dark:bg-white/5 dark:text-zinc-300">
      <span className={`size-2 shrink-0 rounded-full ${dot}`} />
      <span className="truncate" title={label}>
        {label}
      </span>
    </span>
  );
}
