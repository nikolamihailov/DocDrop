import { useEffect, useRef, type ReactNode } from 'react';
import { FileText, X } from 'lucide-react';
import { useLang } from '../i18n';
import type { SourceKind } from '../types';
import { SOURCE_OPTIONS } from './SourceChoice';

interface NavMenuProps {
  open: boolean;
  onClose: () => void;
  /** The way of summarizing that's selected now (highlighted). */
  current: SourceKind | null;
  onChoose: (kind: SourceKind) => void;
  /** While a summary is being made, switching is disabled. */
  disabled?: boolean;
}

/**
 * The side menu behind the ☰ button. It's built from sections, so later ones
 * (account, log in, history) are one more <MenuSection> each.
 */
export default function NavMenu({ open, onClose, current, onChoose, disabled = false }: NavMenuProps) {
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
            <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-orange-600 text-white">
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

        <nav className="flex-1 overflow-y-auto px-3 pb-6">
          <MenuSection title={t('menu.summarize')}>
            {SOURCE_OPTIONS.map(({ kind, icon: Icon, title, hint }) => {
              const active = kind === current;
              return (
                <button
                  key={kind}
                  type="button"
                  disabled={disabled}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    onChoose(kind);
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
                      : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className="size-5 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{t(title)}</span>
                    <span className="block text-xs text-zinc-500 dark:text-zinc-400">{t(hint)}</span>
                  </span>
                </button>
              );
            })}
          </MenuSection>
        </nav>
      </aside>
    </div>
  );
}

function MenuSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-2">
      <h2 className="px-3 pb-2 text-xs font-semibold tracking-wider text-zinc-400 uppercase dark:text-zinc-500">{title}</h2>
      <div className="space-y-1">{children}</div>
    </section>
  );
}
