// The chat: the server calls this feature makes (server: routes/chat.ts).
import { CodedError } from '../../i18n';
import { readJson, readNdjson, sendJson, toError } from '../../shared/http';
import type {
  AskEvent,
  AskPassage,
  AskRequest,
  ChatTurn,
  EmbedQueryRequest,
  EmbedQueryResponse,
  IndexRequest,
  IndexResponse,
  Lang,
  SourceKind,
} from '../../types/api';

/**
 * RAG step 3: ask a question about the passages that search found. The answer arrives
 * piece by piece: `onToken` is called with each new bit of text. Returns the model that answered.
 */
export async function askQuestion(
  question: string,
  passages: AskPassage[],
  history: ChatTurn[],
  lang: Lang,
  source: SourceKind,
  onToken: (text: string) => void,
): Promise<string> {
  const body: AskRequest = { question, passages, history, lang, source };
  const res = await sendJson('/api/ask', 'POST', body);

  let model: string | null = null;
  await readNdjson<AskEvent>(res, (event) => {
    if (event.type === 'token') onToken(event.text);
    else if (event.type === 'done') model = event.model;
    else throw toError(event);
  });
  if (!model) throw new CodedError('connectionClosed');
  return model;
}

/**
 * RAG: turn a question into a vector, with the same embedding model as the document index.
 * With `history`, the server first rewrites a follow-up into a standalone question;
 * `searchQuery` in the response is what was actually searched.
 */
export async function embedQuery(text: string, model: string, history: ChatTurn[] = []): Promise<EmbedQueryResponse> {
  const body: EmbedQueryRequest = { text, model, history };
  return readJson<EmbedQueryResponse>(await sendJson('/api/embed-query', 'POST', body));
}

/** Make the passage vectors again, when they failed along with the summary. */
export async function rebuildIndex(passages: string[]): Promise<IndexResponse> {
  const body: IndexRequest = { passages };
  return readJson<IndexResponse>(await sendJson('/api/index', 'POST', body));
}
