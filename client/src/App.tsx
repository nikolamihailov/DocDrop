import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, CircleAlert, FileText, Menu, Sparkles } from 'lucide-react';
import Dropzone, { ACCEPTED_EXTENSIONS, MAX_FILE_BYTES } from './components/Dropzone';
import SummaryCard, { SummarySkeleton } from './components/SummaryCard';
import ProgressCard, { shortModel } from './components/ProgressCard';
import ChatPanel from './components/ChatPanel';
import LinkInput from './components/LinkInput';
import NavMenu, { type View } from './components/NavMenu';
import AuthView from './components/AuthView';
import HistoryView from './components/HistoryView';
import { authClient } from './auth';
import SourceChoice, { SOURCE_OPTIONS } from './components/SourceChoice';
import { getHealth, getHistoryItem, rebuildIndex, saveIndex, summarize, toError, type SummarySource } from './api';
import { parseYouTubeId } from './youtube';
import { CodedError, errorText, useLang } from './i18n';
import { canChat, loadIndex, type LoadedIndex } from './rag';
import { LANGS, type ProgressStage, type SourceKind, type SummarizeResponse } from './types';

// A "discriminated union": `status` tells TypeScript which other fields exist.
// e.g. `result` is only accessible when status === 'success'.
type RequestState =
  | { status: 'idle' }
  | { status: 'loading'; progress: ProgressStage | null }
  // `index`: the document's passages (+ vectors, if they could be made), for the chat.
  // `qa`: why the vectors are missing, and whether they're being made again right now.
  | { status: 'success'; result: SummarizeResponse; index: LoadedIndex; qa: QaStatus }
  // The error itself, not its text: it's turned into text when shown, in the current language.
  | { status: 'error'; error: unknown };

export interface QaStatus {
  /** Why the vectors are missing (null when they're there). */
  error: unknown;
  retrying: boolean;
}

// null = still checking, string[] = connected (model names), false = offline
type Backend = string[] | false | null;

export default function App() {
  const { lang, t } = useLang();
  // Two ways in: a document or a YouTube video. null = not chosen yet (the start screen).
  const [mode, setMode] = useState<SourceKind | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState('');
  const [state, setState] = useState<RequestState>({ status: 'idle' });
  const source: SummarySource | null =
    mode === 'file' && file
      ? { kind: 'file', file }
      : mode === 'video' && parseYouTubeId(link)
        ? { kind: 'video', url: link.trim() }
        : null;
  const [backend, setBackend] = useState<Backend>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // Which screen: summarizing (home), history, or the login/register form. No router
  // library: a single state variable is enough for four screens.
  const [view, setView] = useState<View>('home');
  // Accounts exist only when the server has a database (GET /api/health says so).
  const [accountsEnabled, setAccountsEnabled] = useState(false);
  // Who's logged in, from Better Auth (null = guest). Updates itself after log in/out.
  const { data: session } = authClient.useSession();
  const user = accountsEnabled ? (session?.user ?? null) : null;

  /** Pick a way in (start screen, "Change", or the menu): starts fresh. */
  function chooseMode(next: SourceKind | null) {
    if (state.status === 'loading') return;
    setView('home');
    setMode(next);
    setFile(null);
    setLink('');
    setState({ status: 'idle' });
  }

  useEffect(() => {
    getHealth()
      .then((h) => {
        setBackend([h.model, h.largeModel].filter((m): m is string => !!m).map(shortModel));
        setAccountsEnabled(h.accounts);
      })
      .catch(() => setBackend(false));
  }, []);

  function handleFileChange(next: File | null) {
    if (next && !ACCEPTED_EXTENSIONS.some((ext) => next.name.toLowerCase().endsWith(ext))) {
      setState({ status: 'error', error: new CodedError('unsupportedFile', { supported: ACCEPTED_EXTENSIONS.join(', ') }) });
      return;
    }
    if (next && next.size > MAX_FILE_BYTES) {
      setState({ status: 'error', error: new CodedError('fileTooLarge') });
      return;
    }
    setFile(next);
    setState({ status: 'idle' });
  }

  function handleLinkChange(next: string) {
    setLink(next);
    // Point out a wrong link only once it's clearly meant to be one.
    const looksDone = /^https?:\/\/\S+$/.test(next.trim());
    setState(looksDone && !parseYouTubeId(next) ? { status: 'error', error: new CodedError('invalidYouTubeUrl') } : { status: 'idle' });
  }

  async function handleSummarize() {
    if (!source) return;
    setState({ status: 'loading', progress: null });
    try {
      showResult(await summarize(source, lang, (progress) => setState({ status: 'loading', progress })));
    } catch (err) {
      setState({ status: 'error', error: err });
    }
  }

  /** Show a summary: a fresh one, or one reopened from history (same shape). */
  function showResult(result: SummarizeResponse) {
    const index = loadIndex(result.passages, result.index);
    const error = result.indexError ? toError(result.indexError) : null;
    setState({ status: 'success', result, index, qa: { error, retrying: false } });
    exposeIndex(index);
  }

  /** Reopen a summary from history: it shows like a fresh one, chat included. */
  async function openHistoryItem(id: string) {
    setView('home');
    setMode(null);
    setState({ status: 'loading', progress: null });
    try {
      const result = await getHistoryItem(id);
      setMode(result.source);
      showResult(result);
    } catch (err) {
      setState({ status: 'error', error: err });
    }
  }

  async function logout() {
    await authClient.signOut();
    if (view === 'history') setView('home');
  }

  /** "Try again" on a failed Q&A index: make only the vectors again, from the passages we have. */
  async function retryIndex() {
    if (state.status !== 'success') return;
    const { passages, historyId } = state.result;
    const update = (change: (s: Extract<RequestState, { status: 'success' }>) => RequestState) =>
      // Only if the same summary is still on screen (the user may have started another one).
      setState((s) => (s.status === 'success' && s.result.passages === passages ? change(s) : s));

    update((s) => ({ ...s, qa: { ...s.qa, retrying: true } }));
    try {
      const { index: vectors } = await rebuildIndex(passages);
      const index = loadIndex(passages, vectors);
      update((s) => ({ ...s, index, qa: { error: null, retrying: false } }));
      exposeIndex(index);
      // Saved summary: remember the vectors too, so reopening it doesn't need this again.
      if (historyId) saveIndex(historyId, vectors).catch((err) => console.warn('[history] could not save the index:', err));
    } catch (err) {
      update((s) => ({ ...s, qa: { error: err, retrying: false } }));
    }
  }

  const loading = state.status === 'loading';
  // The chat is shown when the document can be asked about: short enough, or searchable.
  const chatIndex = view === 'home' && state.status === 'success' && canChat(state.index) ? state.index : null;

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-50 text-zinc-900 antialiased dark:bg-zinc-950 dark:text-zinc-100">
      {/* Soft gradient glow behind the content. `fixed inset-0` pins it to the whole window,
          so it covers the full page height and stays put while you scroll. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-gradient-to-br from-brand-400/30 via-rose-400/20 to-orange-300/15 blur-3xl dark:from-brand-600/25 dark:via-rose-600/15 dark:to-orange-500/10" />
        <div className="absolute -bottom-48 -left-32 h-[420px] w-[700px] rounded-full bg-gradient-to-tr from-brand-400/20 to-rose-300/10 blur-3xl dark:from-brand-700/20 dark:to-rose-700/10" />
        <div className="absolute -right-40 -bottom-40 h-[380px] w-[600px] rounded-full bg-gradient-to-tl from-orange-300/15 to-brand-400/10 blur-3xl dark:from-orange-600/10 dark:to-brand-700/15" />
      </div>

      {/* One column while uploading; two columns (document | chat) on big screens once there's a chat. */}
      <div className={`relative mx-auto px-4 pt-8 pb-20 sm:px-6 ${chatIndex ? 'max-w-7xl lg:pb-6' : 'max-w-2xl'}`}>
        <nav className="flex items-center justify-between gap-4">
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label={t('menu.open')}
              aria-expanded={menuOpen}
              className="-ml-2 grid size-10 place-items-center rounded-xl text-zinc-600 transition hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Menu className="size-6" />
            </button>
            {/* The logo goes back to the start screen. */}
            <button
              type="button"
              onClick={() => chooseMode(null)}
              className="flex items-center gap-2.5 rounded-xl"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-orange-600 text-white shadow-lg shadow-brand-500/30">
                <FileText className="size-5" />
              </span>
              <span className="text-lg font-semibold tracking-tight">DocDrop</span>
            </button>
          </div>
          <LanguageToggle />
        </nav>

        <NavMenu
          open={menuOpen}
          onClose={closeMenu}
          view={view}
          current={mode}
          onChoose={chooseMode}
          onNavigate={setView}
          accountsEnabled={accountsEnabled}
          user={user}
          onLogout={() => void logout()}
          disabled={loading}
        />

        {view === 'login' || view === 'register' || (view === 'history' && !user) ? (
          <AuthView
            mode={view === 'register' ? 'register' : 'login'}
            onModeChange={setView}
            // After logging in from the History item, show the history; otherwise go home.
            onDone={() => setView(view === 'history' ? 'history' : 'home')}
            onBack={() => setView('home')}
          />
        ) : view === 'history' ? (
          <HistoryView onOpen={(id) => void openHistoryItem(id)} onBack={() => setView('home')} />
        ) : (
          <>
            {/* The big title only while there's nothing to show yet: afterwards it's just scrolling. */}
            {state.status !== 'success' ? (
              <header className="mt-16 mb-10 text-center">
                <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
                  {t('header.heroTitle')}{' '}
                  <span className="bg-gradient-to-r from-brand-500 to-orange-500 bg-clip-text text-transparent">
                    {t('header.heroHighlight')}
                  </span>
                </h1>
                {/* Which models are behind it (after upload, the summary card shows the one used). */}
                <div className="mt-5 flex justify-center">
                  <BackendBadge backend={backend} />
                </div>
                <p className="mx-auto mt-5 max-w-md text-zinc-600 dark:text-zinc-400">{t('header.heroText')}</p>
              </header>
            ) : (
              <div className="mt-8" />
            )}

            {/* Two-column mode on big screens: both columns get the same fixed height (the screen
                minus the top bar, capped at 56rem so they don't tower over big monitors).
                The summary and the chat each scroll inside their own card. */}
            <div className={chatIndex ? 'grid gap-6 lg:h-[min(calc(100vh-10rem),56rem)] lg:min-h-120 lg:grid-cols-2' : ''}>
              {/* Left (or only) column: upload + summary */}
              <div className={`min-w-0 space-y-4 ${chatIndex ? 'lg:flex lg:min-h-0 lg:flex-col' : ''}`}>
                <div className="shrink-0 space-y-4">
                  {mode === null ? (
                    <SourceChoice onChoose={chooseMode} />
                  ) : (
                    <>
                      <ModeHeader mode={mode} onChange={() => chooseMode(null)} disabled={loading} />
                      {mode === 'file' ? (
                        <Dropzone file={file} onFileChange={handleFileChange} disabled={loading} />
                      ) : (
                        <LinkInput value={link} onChange={handleLinkChange} onSubmit={handleSummarize} disabled={loading} />
                      )}

                      <button
                        type="button"
                        onClick={handleSummarize}
                        disabled={!source || loading}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 font-medium text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
                      >
                        {/* No spinner here: while loading, the progress card below shows what's happening. */}
                        <Sparkles className="size-5" />
                        {loading ? t('upload.summarizing') : t('upload.summarize')}
                      </button>
                    </>
                  )}

                  {state.status === 'error' && (
                    <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                      <CircleAlert className="mt-0.5 size-5 shrink-0" />
                      <p>{errorText(t, state.error)}</p>
                    </div>
                  )}
                </div>

                {state.status === 'loading' && (
                  <div className="space-y-4 pt-6">
                    <ProgressCard progress={state.progress} />
                    <SummarySkeleton />
                  </div>
                )}
                {state.status === 'success' && (
                  // In two-column mode this fills the rest of the column; the card scrolls inside.
                  <div className={`pt-2 ${chatIndex ? 'lg:min-h-0 lg:flex-1' : ''}`}>
                    <SummaryCard
                      result={state.result}
                      fill={!!chatIndex}
                      qa={{ ...state.qa, available: !!chatIndex, passages: state.index.chunks.length, onRetry: retryIndex }}
                    />
                  </div>
                )}
              </div>

              {/* Right column: the chat, exactly as tall as the left column */}
              {chatIndex && (
                <div className="min-w-0 lg:h-full lg:min-h-0">
                  {state.status === 'success' && (
                    <ChatPanel key={state.result.historyId ?? state.result.fileName} index={chatIndex} source={state.result.source} />
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * For learning: the index is also explorable in the browser console.
 * Try: docdropIndex.chunks[0], or docdropIndex.embeddings.data.slice(0, docdropIndex.embeddings.dimensions)
 */
function exposeIndex(index: LoadedIndex) {
  (window as unknown as { docdropIndex: LoadedIndex }).docdropIndex = index;
  const vectors = index.embeddings ? `× ${index.embeddings.dimensions} numbers (${index.embeddings.model})` : '(no vectors)';
  console.info(`[rag] ${index.chunks.length} passages ${vectors}. Inspect it as window.docdropIndex`);
}

/** Above the input: which way in was chosen, with a button to go back to the choice. */
function ModeHeader({ mode, onChange, disabled }: { mode: SourceKind; onChange: () => void; disabled: boolean }) {
  const { t } = useLang();
  const { icon: Icon, title } = SOURCE_OPTIONS.find((o) => o.kind === mode)!;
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

/** EN | BG switch. Changes the UI right away; summaries and answers follow from the next request. */
function LanguageToggle() {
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
