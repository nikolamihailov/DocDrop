import { useEffect, useRef, type ReactNode } from 'react';
import { FileText, History, LogIn, LogOut, UserPlus, X, type LucideIcon } from 'lucide-react';
import { useLang } from '../i18n';
import type { SourceKind } from '../types/api';
import { SOURCE_OPTIONS } from '../features/summarize/sources';

/** What the page shows: summarizing (home), the history list, or the login/register form. */
export type View = 'home' | 'history' | 'login' | 'register';

interface NavMenuProps {
  open: boolean;
  onClose: () => void;
  view: View;
  /** The way of summarizing that's selected now (highlighted on the home view). */
  current: SourceKind | null;
  onChoose: (kind: SourceKind) => void;
  onNavigate: (view: View) => void;
  /** false: the server has no database, so there are no accounts (the section is hidden). */
  accountsEnabled: boolean;
  user: { name: string; email: string } | null;
  onLogout: () => void;
  /** While a summary is being made, switching is disabled. */
  disabled?: boolean;
}

/** The side menu behind the ☰ button, in sections: Summarize · History · Account. */
export default function NavMenu(props: NavMenuProps) {
  const { open, onClose, view, current, onChoose, onNavigate, accountsEnabled, user, onLogout, disabled = false } = props;
  const { t } = useLang();
  const closeRef = useRef<HTMLButtonElement>(null);

  // Escape closes the menu; focus moves into it when it opens (keyboard users land inside).
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  /** Every item closes the menu after doing its thing. */
  const run = (action: () => void) => () => {
    action();
    onClose();
  };

  return (
    // Always rendered (hidden with `invisible`) so it can slide in and out with CSS transitions.
    <div className={`fixed inset-0 z-50 ${open ? '' : 'invisible'}`} aria-hidden={!open}>
      {/* Backdrop: click outside the panel to close */}
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-zinc-950/40 backdrop-blur-sm transition-opacity ${open ? 'opacity-100' : 'opacity-0'}`}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="DocDrop"
        className={`absolute inset-y-0 left-0 flex w-80 max-w-[85vw] flex-col border-r border-zinc-200 bg-white shadow-2xl transition-transform duration-200 dark:border-white/10 dark:bg-zinc-900 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="grid size-8 place-items-center rounded-lg bg-linear-to-br from-brand-500 to-orange-600 text-white">
              <FileText className="size-4" />
            </div>
            <span className="font-semibold tracking-tight">DocDrop</span>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('menu.close')}
            className="grid size-9 place-items-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-6">
          <MenuSection title={t('menu.summarize')}>
            {SOURCE_OPTIONS.map(({ kind, icon, title, hint }) => (
              <MenuItem
                key={kind}
                icon={icon}
                label={t(title)}
                hint={t(hint)}
                active={view === 'home' && kind === current}
                disabled={disabled}
                onClick={run(() => onChoose(kind))}
              />
            ))}
          </MenuSection>

          {accountsEnabled && user && (
            <MenuSection title={t('menu.history')}>
              <MenuItem
                icon={History}
                label={t('menu.history')}
                hint={t('menu.historyHint')}
                active={view === 'history'}
                disabled={disabled}
                onClick={run(() => onNavigate('history'))}
              />
            </MenuSection>
          )}

        </nav>

        {/* Account: pinned to the bottom of the panel (outside the scrolling list above). */}
        {accountsEnabled && (
          <footer className="border-t border-zinc-200 p-3 dark:border-white/10">
            {user ? (
              <div className="flex items-center gap-3 px-2 py-1.5">
                {/* A simple avatar: the first letter of the name (or email). */}
                <span
                  aria-hidden
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-linear-to-br from-brand-500 to-orange-600 text-sm font-semibold text-white uppercase"
                >
                  {(user.name || user.email).trim().charAt(0)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{user.name || user.email}</span>
                  <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{user.email}</span>
                </span>
                <button
                  type="button"
                  onClick={run(onLogout)}
                  disabled={disabled}
                  title={t('menu.logout')}
                  aria-label={t('menu.logout')}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <LogOut className="size-5" />
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <MenuItem icon={LogIn} label={t('menu.login')} active={view === 'login'} disabled={disabled} onClick={run(() => onNavigate('login'))} />
                <MenuItem
                  icon={UserPlus}
                  label={t('menu.register')}
                  active={view === 'register'}
                  disabled={disabled}
                  onClick={run(() => onNavigate('register'))}
                />
              </div>
            )}
          </footer>
        )}
      </aside>
    </div>
  );
}

function MenuSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="px-3 pb-2 text-xs font-semibold tracking-wider text-zinc-400 uppercase dark:text-zinc-500">{title}</h2>
      <div className="space-y-1">{children}</div>
    </section>
  );
}

interface MenuItemProps {
  icon: LucideIcon;
  label: string;
  hint?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function MenuItem({ icon: Icon, label, hint, active = false, disabled = false, onClick }: MenuItemProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
        active
          ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
          : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/5'
      }`}
    >
      <Icon className="size-5 shrink-0" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-zinc-500 dark:text-zinc-400">{hint}</span>}
      </span>
    </button>
  );
}
