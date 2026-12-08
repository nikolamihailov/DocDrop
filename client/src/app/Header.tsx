import { FileText, Menu } from 'lucide-react';
import { useLang } from '../i18n';
import LanguageToggle from './LanguageToggle';

interface HeaderProps {
  menuOpen: boolean;
  onOpenMenu: () => void;
  /** The logo goes back to the start screen. */
  onHome: () => void;
}

/** The top bar: ☰ menu button, logo, language switch. */
export default function Header({ menuOpen, onOpenMenu, onHome }: HeaderProps) {
  const { t } = useLang();
  return (
    <nav className="flex items-center justify-between gap-4">
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={t('menu.open')}
          aria-expanded={menuOpen}
          className="-ml-2 grid size-10 place-items-center rounded-xl text-zinc-600 transition hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <Menu className="size-6" />
        </button>
        <button type="button" onClick={onHome} className="flex items-center gap-2.5 rounded-xl">
          <span className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-brand-500 to-orange-600 text-white shadow-lg shadow-brand-500/30">
            <FileText className="size-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight">DocDrop</span>
        </button>
      </div>
      <LanguageToggle />
    </nav>
  );
}
