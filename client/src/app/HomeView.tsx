import ChatPanel from '../features/chat/ChatPanel';
import ProgressCard from '../features/summarize/ProgressCard';
import SummarizeForm from '../features/summarize/SummarizeForm';
import SummaryCard, { SummarySkeleton } from '../features/summarize/SummaryCard';
import type { Summarize } from '../features/summarize/useSummarize';
import type { LoadedIndex } from '../features/chat/rag';
import type { Backend } from './health';
import Hero from './Hero';

interface HomeViewProps {
  summarize: Summarize;
  /** The passages to chat about, or null when there's no chat (yet). */
  chatIndex: LoadedIndex | null;
  backend: Backend;
}

/**
 * The summarizing screen: title, input, progress, summary, and the chat next to it.
 * One column while choosing and waiting; two (summary | chat) on big screens once there's a chat.
 */
export default function HomeView({ summarize, chatIndex, backend }: HomeViewProps) {
  const { state, retryIndex } = summarize;

  return (
    <>
      {/* The big title only while there's nothing to show yet: afterwards it's just scrolling. */}
      {state.status !== 'success' ? <Hero backend={backend} /> : <div className="mt-8" />}

      {/* Two-column mode on big screens: both columns get the same fixed height (the screen
          minus the top bar, capped at 56rem so they don't tower over big monitors).
          The summary and the chat each scroll inside their own card. */}
      <div className={chatIndex ? 'grid gap-6 lg:h-[min(calc(100vh-10rem),56rem)] lg:min-h-120 lg:grid-cols-2' : ''}>
        {/* Left (or only) column: input + summary */}
        <div className={`min-w-0 space-y-4 ${chatIndex ? 'lg:flex lg:min-h-0 lg:flex-col' : ''}`}>
          <div className="shrink-0">
            <SummarizeForm summarize={summarize} />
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
                qa={{ ...state.qa, available: !!chatIndex, passages: state.index.chunks.length, onRetry: () => void retryIndex() }}
              />
            </div>
          )}
        </div>

        {/* Right column: the chat, exactly as tall as the left column */}
        {chatIndex && state.status === 'success' && (
          <div className="min-w-0 lg:h-full lg:min-h-0">
            <ChatPanel key={state.result.historyId ?? state.result.fileName} index={chatIndex} source={state.result.source} />
          </div>
        )}
      </div>
    </>
  );
}
