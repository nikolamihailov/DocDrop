// The app shell: which screen is showing, and wiring the features together.
//
//   app/        this shell: layout, header, menu, the home screen's layout
//   features/   one folder per feature, each with
//                 api.ts         its server calls (the service layer)
//                 use….ts        its state and logic (React hooks)
//                 *.tsx          components that only render
//   shared/     plumbing used by several features (HTTP, YouTube links)
//   i18n/       translations
//   types/      the API's shapes (a copy of server/src/types/api.ts)
import { useCallback, useState } from 'react';
import AuthView from '../features/auth/AuthView';
import { useAccount } from '../features/auth/useAccount';
import { canChat } from '../features/chat/rag';
import HistoryView from '../features/history/HistoryView';
import { useSummarize } from '../features/summarize/useSummarize';
import type { SourceKind } from '../types/api';
import Background from './Background';
import Header from './Header';
import { useHealth } from './health';
import HomeView from './HomeView';
import NavMenu, { type View } from './NavMenu';

export default function App() {
  // Which screen: summarizing (home), history, or the login/register form. No router
  // library: a single state variable is enough for four screens.
  const [view, setView] = useState<View>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const { backend, accountsEnabled } = useHealth();
  const { user, logout } = useAccount(accountsEnabled);
  const summarize = useSummarize();

  /** Start a summary of this kind (or show the choice, for null). */
  function goSummarize(kind: SourceKind | null) {
    setView('home');
    summarize.chooseMode(kind);
  }

  // The chat shows next to the summary when the document can be asked about: short enough, or searchable.
  const { state } = summarize;
  const chatIndex = view === 'home' && state.status === 'success' && canChat(state.index) ? state.index : null;
  const showAuth = view === 'login' || view === 'register' || (view === 'history' && !user);

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-50 text-zinc-900 antialiased dark:bg-zinc-950 dark:text-zinc-100">
      <Background />

      {/* Wider once there's a chat next to the summary. */}
      <div className={`relative mx-auto px-4 pt-8 pb-20 sm:px-6 ${chatIndex ? 'max-w-7xl lg:pb-6' : 'max-w-2xl lg:max-w-[1200px]'}`}>
        <Header menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} onHome={() => goSummarize(null)} />

        <NavMenu
          open={menuOpen}
          onClose={closeMenu}
          view={view}
          current={summarize.mode}
          onChoose={goSummarize}
          onNavigate={setView}
          accountsEnabled={accountsEnabled}
          user={user}
          onLogout={() => void logout().then(() => view === 'history' && setView('home'))}
          disabled={summarize.loading}
        />

        {showAuth ? (
          <AuthView
            mode={view === 'register' ? 'register' : 'login'}
            onModeChange={setView}
            // After logging in from the History item, show the history; otherwise go home.
            onDone={() => setView(view === 'history' ? 'history' : 'home')}
            onBack={() => setView('home')}
          />
        ) : view === 'history' ? (
          <HistoryView
            onOpen={(id) => {
              setView('home');
              void summarize.openSaved(id);
            }}
            onBack={() => setView('home')}
          />
        ) : (
          <HomeView summarize={summarize} chatIndex={chatIndex} backend={backend} />
        )}
      </div>
    </div>
  );
}
