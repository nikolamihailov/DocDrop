// Everything about making a summary, as one React hook: which way in (file or video),
// the chosen file / pasted link, and the request's progress, result or error.
// Components only render what this returns and call its actions.
import { useState } from 'react';
import { CodedError, useLang } from '../../i18n';
import { toError } from '../../shared/http';
import { parseYouTubeId } from '../../shared/youtube';
import type { ProgressStage, SourceKind, SummarizeResponse } from '../../types/api';
import { rebuildIndex } from '../chat/api';
import { exposeIndex, loadIndex, type LoadedIndex } from '../chat/rag';
import { getHistoryItem, saveIndex } from '../history/api';
import { summarize, type SummarySource } from './api';
import { ACCEPTED_EXTENSIONS, MAX_FILE_BYTES } from './Dropzone';

export interface QaStatus {
  /** Why the vectors are missing (null when they're there). */
  error: unknown;
  retrying: boolean;
}

// A "discriminated union": `status` tells TypeScript which other fields exist.
// e.g. `result` is only accessible when status === 'success'.
export type SummaryState =
  | { status: 'idle' }
  | { status: 'loading'; progress: ProgressStage | null }
  // `index`: the document's passages (+ vectors, if they could be made), for the chat.
  // `qa`: why the vectors are missing, and whether they're being made again right now.
  | { status: 'success'; result: SummarizeResponse; index: LoadedIndex; qa: QaStatus }
  // The error itself, not its text: it's turned into text when shown, in the current language.
  | { status: 'error'; error: unknown };

type Success = Extract<SummaryState, { status: 'success' }>;

export function useSummarize() {
  const { lang } = useLang();
  // Two ways in: a document or a YouTube video. null = not chosen yet (the start screen).
  const [mode, setMode] = useState<SourceKind | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState('');
  const [state, setState] = useState<SummaryState>({ status: 'idle' });
  const loading = state.status === 'loading';

  /** What "Summarize" would send right now (null: nothing valid chosen yet). */
  const source: SummarySource | null =
    mode === 'file' && file
      ? { kind: 'file', file }
      : mode === 'video' && parseYouTubeId(link)
        ? { kind: 'video', url: link.trim() }
        : null;

  /** Pick a way in (start screen, "Change", the menu): starts fresh. */
  function chooseMode(next: SourceKind | null) {
    if (loading) return;
    setMode(next);
    setFile(null);
    setLink('');
    setState({ status: 'idle' });
  }

  function changeFile(next: File | null) {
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

  function changeLink(next: string) {
    setLink(next);
    // Point out a wrong link only once it's clearly meant to be one.
    const looksDone = /^https?:\/\/\S+$/.test(next.trim());
    setState(looksDone && !parseYouTubeId(next) ? { status: 'error', error: new CodedError('invalidYouTubeUrl') } : { status: 'idle' });
  }

  /** Show a summary: a fresh one, or one reopened from history (same shape). */
  function show(result: SummarizeResponse) {
    const index = loadIndex(result.passages, result.index);
    const error = result.indexError ? toError(result.indexError) : null;
    setState({ status: 'success', result, index, qa: { error, retrying: false } });
    exposeIndex(index);
  }

  async function run() {
    if (!source || loading) return;
    setState({ status: 'loading', progress: null });
    try {
      show(await summarize(source, lang, (progress) => setState({ status: 'loading', progress })));
    } catch (err) {
      setState({ status: 'error', error: err });
    }
  }

  /** Reopen a summary from history: it shows like a fresh one, chat included. */
  async function openSaved(id: string) {
    setMode(null);
    setState({ status: 'loading', progress: null });
    try {
      const result = await getHistoryItem(id);
      setMode(result.source);
      show(result);
    } catch (err) {
      setState({ status: 'error', error: err });
    }
  }

  /** "Try again" on a failed Q&A index: make only the vectors again, from the passages we have. */
  async function retryIndex() {
    if (state.status !== 'success') return;
    const { passages, historyId } = state.result;
    // Only if the same summary is still on screen (the user may have started another one).
    const update = (change: (s: Success) => SummaryState) =>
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

  return { mode, file, link, state, source, loading, chooseMode, changeFile, changeLink, run, openSaved, retryIndex };
}

export type Summarize = ReturnType<typeof useSummarize>;
