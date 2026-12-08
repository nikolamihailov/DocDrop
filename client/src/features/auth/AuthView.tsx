import { useState, type FormEvent } from 'react';
import { ArrowLeft, CircleAlert, LoaderCircle } from 'lucide-react';
import { authClient, authErrorKey } from './authClient';
import { useLang } from '../../i18n';

export type AuthMode = 'login' | 'register';

interface AuthViewProps {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  /** Logged in (or registered, which also logs in). */
  onDone: () => void;
  onBack: () => void;
}

/** The "Log in" / "Create account" screen: one form, two modes. */
export default function AuthView({ mode, onModeChange, onDone, onBack }: AuthViewProps) {
  const { t } = useLang();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const register = mode === 'register';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    // Better Auth answers { data, error } instead of throwing.
    const { error } = register
      ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
      : await authClient.signIn.email({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      const key = authErrorKey(error);
      setError(key ? t(key) : (error.message ?? String(error.status)));
      return;
    }
    setPassword('');
    onDone();
  }

  function switchMode() {
    setError(null);
    onModeChange(register ? 'login' : 'register');
  }

  const inputClass =
    'w-full rounded-xl border border-zinc-200 bg-white px-4 py-2.5 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/20 dark:border-white/10 dark:bg-white/5';

  return (
    <section className="mx-auto mt-12 max-w-sm">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 flex items-center gap-1.5 text-sm font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white"
      >
        <ArrowLeft className="size-4" />
        {t('auth.back')}
      </button>

      <h1 className="text-2xl font-semibold tracking-tight">{t(register ? 'auth.registerTitle' : 'auth.loginTitle')}</h1>
      <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">{t(register ? 'auth.registerText' : 'auth.loginText')}</p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        {register && (
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">{t('auth.name')}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" className={inputClass} />
          </label>
        )}
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">{t('auth.email')}</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            autoFocus={!register}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">{t('auth.password')}</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={register ? 8 : undefined}
            // Tells password managers whether to fill in a saved password or offer a new one.
            autoComplete={register ? 'new-password' : 'current-password'}
            className={inputClass}
          />
          {register && <span className="text-xs text-zinc-500 dark:text-zinc-400">{t('auth.passwordHint')}</span>}
        </label>

        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 font-medium text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-500 disabled:opacity-60"
        >
          {busy && <LoaderCircle className="size-5 animate-spin" />}
          {busy ? t('auth.working') : t(register ? 'auth.registerButton' : 'auth.loginButton')}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
        {t(register ? 'auth.haveAccount' : 'auth.noAccount')}{' '}
        <button type="button" onClick={switchMode} className="font-medium text-brand-600 hover:underline dark:text-brand-400">
          {t(register ? 'auth.switchToLogin' : 'auth.switchToRegister')}
        </button>
      </p>
    </section>
  );
}
