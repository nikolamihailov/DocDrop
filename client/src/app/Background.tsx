/**
 * Soft gradient glow behind the content. `fixed inset-0` pins it to the whole window,
 * so it covers the full page height and stays put while you scroll.
 */
export default function Background() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="absolute -top-40 left-1/2 h-120 w-225 -translate-x-1/2 rounded-full bg-linear-to-br from-brand-400/30 via-rose-400/20 to-orange-300/15 blur-3xl dark:from-brand-600/25 dark:via-rose-600/15 dark:to-orange-500/10" />
      <div className="absolute -bottom-48 -left-32 h-105 w-175 rounded-full bg-linear-to-tr from-brand-400/20 to-rose-300/10 blur-3xl dark:from-brand-700/20 dark:to-rose-700/10" />
      <div className="absolute -right-40 -bottom-40 h-95 w-150 rounded-full bg-linear-to-tl from-orange-300/15 to-brand-400/10 blur-3xl dark:from-orange-600/10 dark:to-brand-700/15" />
    </div>
  );
}
