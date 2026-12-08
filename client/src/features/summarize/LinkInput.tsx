import { Link2, X } from 'lucide-react';
import { useLang } from '../../i18n';

interface LinkInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter in the field: same as clicking Summarize. */
  onSubmit: () => void;
  disabled?: boolean;
}

/** The YouTube link field: the "video" counterpart of the file drop area. */
export default function LinkInput({ value, onChange, onSubmit, disabled = false }: LinkInputProps) {
  const { t } = useLang();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white/70 px-5 shadow-sm backdrop-blur focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-white/10 dark:bg-white/3"
    >
      <Link2 className="size-5 shrink-0 text-brand-500" />
      <input
        type="url"
        inputMode="url"
        // The user just chose "YouTube video": put the cursor right in the field.
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        placeholder={t('upload.linkPlaceholder')}
        aria-label={t('upload.linkLabel')}
        className="min-w-0 flex-1 bg-transparent py-4 outline-none placeholder:text-zinc-400 disabled:opacity-50"
      />
      {value && !disabled && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('upload.clearLink')}
          className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="size-4" />
        </button>
      )}
    </form>
  );
}
