import { ArrowLeftRight } from 'lucide-react';
import { useLang } from '../../i18n';
import type { SourceKind } from '../../types/api';
import { sourceOption } from './sources';

interface ModeHeaderProps {
  mode: SourceKind;
  onChange: () => void;
  disabled: boolean;
}

/** Above the input: which way in was chosen, with a button to go back to the choice. */
export default function ModeHeader({ mode, onChange, disabled }: ModeHeaderProps) {
  const { t } = useLang();
  const { icon: Icon, title } = sourceOption(mode);
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="flex items-center gap-2 font-medium text-zinc-700 dark:text-zinc-200">
        <Icon className="size-5 text-brand-500" />
        {t(title)}
      </p>
      <button
        type="button"
        onClick={onChange}
        disabled={disabled}
        className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-zinc-500 transition hover:bg-zinc-900/5 hover:text-zinc-800 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <ArrowLeftRight className="size-4" />
        {t('choose.change')}
      </button>
    </div>
  );
}
