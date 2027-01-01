# DocDrop

Upload a document (PDF, DOCX, TXT, MD) and get an AI-written summary.
A deliberately small React + Express project (TypeScript on both sides, Tailwind CSS for styling) for learning how LLM apps work, built to grow into RAG and "chat with your documents".

## Run it

You need Node 22+ and at least one free LLM provider:

| Provider | Cost | Setup |
|---|---|---|
| **Groq** (default model) | Free tier | Get a key at https://console.groq.com/keys |
| **Google Gemini** (optional, long documents) | Free tier | Get a key at https://aistudio.google.com/apikey |
| **Ollama** | Free, runs on your PC | Install https://ollama.com, then `ollama pull llama3.2` |

**Two models, on purpose.** Groq is very fast, but its free tier allows only ~8k tokens per minute, so a long document (split into many chunks) spends most of its time waiting out rate limits. Gemini has a huge context window, so it reads a long document in **one** call. The server picks automatically ([summarize.ts](server/src/services/summarize.ts)):

- fits in one Groq request (`CHUNK_SIZE`): **Groq**
- longer, and `LARGE_LLM_*` is set: **Gemini**, one call
- otherwise, or if Gemini fails: **Groq, chunk by chunk** (map-reduce)

```bash
# 1. Backend
cd server
npm install
cp .env.example .env      # then edit .env: paste your key / pick your provider
npm run models            # optional: lists model names your provider offers (add "-- large" for the long-document provider)
npm run dev               # http://localhost:3001 (tsx runs the .ts files directly and restarts on change)

# 2. Frontend (second terminal)
cd client
npm install
npm run dev               # open http://localhost:5173
```

Other scripts (both folders): `npm run typecheck` checks types without running anything; `npm run build` produces the production build (server: `dist/`, run with `npm start`).

> Free tiers have rate limits, and some (e.g. Gemini's free tier) may use your inputs to improve their models. Don't upload confidential documents unless you use Ollama.

## How it works

```
Browser (React)                     Express server                          LLM provider
───────────────                     ──────────────                          ────────────
pick file ──JSON { fileName, base64 } POST /api/summarize──▶ decode to bytes in memory
                                     │
                                     ▼  extract.ts   PDF/DOCX ─▶ plain text
                                     ▼  chunk.ts     text ─▶ chunks of ~12k chars
                                     ▼  summarize.ts prompts ──HTTP POST /chat/completions──▶ model
                                     ◀──────────────────────────────────── summary text
◀──────────── JSON { summary, stats }
```

| File | What to learn there |
|---|---|
| [server/src/ai/llm.ts](server/src/ai/llm.ts) | The **entire** LLM integration: one `fetch` call. Messages, roles, model, temperature, token usage. |
| [server/src/documents/extract.ts](server/src/documents/extract.ts) | LLMs read text, not files. Every format needs a parser (`unpdf`, `mammoth`). |
| [server/src/documents/chunk.ts](server/src/documents/chunk.ts) | Context windows are finite, so long text gets split, with overlap. |
| [server/src/services/summarize.ts](server/src/services/summarize.ts) | Prompting, plus the **map-reduce** pattern for documents bigger than one call. |
| [server/src/services/pipeline.ts](server/src/services/pipeline.ts) | The whole pipeline: text → summary + passages + vectors, at the same time. |
| [client/src/features/summarize/api.ts](client/src/features/summarize/api.ts) | Calling the backend: the file is sent as base64 inside JSON (see the comment there for why). |
| [client/src/features/summarize/useSummarize.ts](client/src/features/summarize/useSummarize.ts) | The request state as a TypeScript discriminated union, in a React hook. |
| [client/vite.config.ts](client/vite.config.ts) | Dev proxy: `/api` goes to Express, so you need no CORS setup. |

## Project structure

```
server/src/                            client/src/
  index.ts    start-up (Vercel entry)    main.tsx
  app.ts      Express: middleware,       app/        the shell: App (which screen), Header,
              routers, error handler                 NavMenu, HomeView (layout), health check
  routes/     HTTP only: read + check    features/   one folder per feature:
              the request, call a          summarize/  api.ts      server calls (service layer)
              service, answer              chat/       use….ts     state + logic (hooks)
  services/   what the app does:           history/    *.tsx       components that only render
              pipeline, summarize,         auth/
              answer, translate, rag,    shared/     HTTP plumbing (errors, NDJSON streams), YouTube links
              history, youtube, auth     i18n/       t(), language switch, locales/*.json
  ai/         LLM + embeddings calls,    types/      api.ts: the API's shapes
              model per language
  documents/  file → text, text → chunks
  db/         Postgres pool, schema
  lib/        errors, limits, NDJSON
  types/      api.ts: the API's shapes
```

Each layer only calls the one below it: a **route** never talks to an AI provider or the database directly, and a **component** never calls `fetch`.

The API types exist twice, as `server/src/types/api.ts` and `client/src/types/api.ts`. That's because each Vercel service builds only its own folder. `npm run typecheck` (and `build`) in `server/` fails if the two copies differ.

## Key concepts

- **Token**: the unit LLMs read and bill by. Roughly 4 characters of English. The server logs `usage` on every call; watch it.
- **Context window**: the maximum number of tokens a model can see at once (prompt + answer). That's why we chunk.
- **Messages and roles**: `system` sets behaviour ("you are a summarizer…"), `user` is the request, `assistant` is the model's earlier replies. A chat is just this array growing over time.
- **Temperature**: randomness. Low (0–0.3) gives factual and consistent output; high gives creative output.
- **OpenAI-compatible API**: most providers accept the same `/chat/completions` request, so switching provider is a config change (see `.env.example`).
- **Map-reduce summarization**: summarize each chunk, then summarize the summaries. Simple and robust, but costs one call per chunk.
- **Stateless**: the model remembers nothing between calls. Every request must include everything it needs.

## Experiments to try

1. Change `SYSTEM_PROMPT` / `FINAL_INSTRUCTIONS` in `summarize.ts` (e.g. "summarize for a 10-year-old", "output JSON").
2. Set `CHUNK_SIZE=2000` in `.env` and watch map-reduce kick in (server logs show each chunk).
3. Switch providers and compare quality and speed (the stats line shows the model and time).
4. Change `temperature` in `llm.ts` to 1.2 and summarize the same file twice.
5. Add `stream: true` and stream the summary to the browser token by token (Server-Sent Events).

## Ask questions (RAG)

RAG (Retrieval-Augmented Generation) = instead of sending the *whole* document with every question, find only the passages relevant to it and send those. Under the summary, the **Ask** panel does the full loop:

```
UPLOAD (once, alongside the summary)          ASK (each question)
text → passages of ~1,500 chars                question → vector          (server: /api/embed-query)
     → one vector per passage (embedding)        → compare with every passage
     → sent to the browser, kept in memory         vector, keep the top 5  (browser: dot product)
                                               → question + top 5 → LLM  (server: /api/ask)
                                               → answer streamed back, citing [1]…[5]
```

| Step | Where | What to learn there |
|---|---|---|
| 1. Index | [server/src/services/rag.ts](server/src/services/rag.ts), [embeddings.ts](server/src/ai/embeddings.ts) | Chunk size for search vs. summaries, embeddings, normalizing and packing vectors |
| 2. Retrieve | [client/src/features/chat/rag.ts](client/src/features/chat/rag.ts) | Cosine similarity = dot product of unit vectors, brute-force top-k search |
| 3. Generate | [server/src/services/answer.ts](server/src/services/answer.ts), `chatStream` in [llm.ts](server/src/ai/llm.ts) | Grounding prompt, citations, "not in the document", streaming LLM output (SSE) |
| 4. Chat history | `rewriteQuestion` / `cleanHistory` in [answer.ts](server/src/services/answer.ts) | LLMs are stateless (history is resent every time), query rewriting for follow-ups |
| UI | [client/src/features/chat/ChatPanel.tsx](client/src/features/chat/ChatPanel.tsx) | Chat UI; whole document vs. search (`WHOLE_DOCUMENT_MAX_CHARS`), cited sources (similarity scores go to the browser console), clickable citations |

**Follow-up questions.** "And is it free?" has nothing to search for on its own. So when there's chat history, the server first asks the LLM to rewrite the follow-up into a standalone question ("Is Google Gemini free?") and searches *that*. The chat shows it as "Searched for: …". The answer step also receives the last few turns, so the model knows what "it" refers to.

After summarizing, open the browser console and type `docdropIndex` to explore the passages and their raw vectors.

**Next steps:** keeping documents and chats across reloads (IndexedDB), several documents at once, and later a vector database (pgvector, sqlite-vec) plus better retrieval (chunking by headings, hybrid keyword + vector search, reranking).

## YouTube videos

On the start screen (or in the ☰ menu), choose **A YouTube video** and paste a link. Gemini watches the video (picture and sound, so it works without captions too) and writes a timestamped transcript. From there it's the normal pipeline: summary in your language, and the chat searches the transcript, so sources point at `[mm:ss]` moments.

- [server/src/services/youtube.ts](server/src/services/youtube.ts): parsing links, the video title (YouTube's public oEmbed), and the Gemini call. That call uses Gemini's **own** API (`generateContent` with `file_data`), because the OpenAI-compatible API can't take a video link. It reuses the same key and retry loop (`withRetry` in llm.ts).
- It needs `LARGE_LLM_*` to be Gemini (optionally `VIDEO_MODEL`), and only works for public videos.
- A video costs tokens per second, so long videos can hit free-tier limits. `MEDIA_RESOLUTION_LOW` makes it about 3× cheaper.

## Accounts and history

Log in or register from the ☰ menu. Everything still works without an account; with one, every summary is saved to **History**, and reopening it brings back the summary, its translations and a working chat, with no new AI calls.

| What | Where | What to learn there |
|---|---|---|
| Database | [server/src/db/pool.ts](server/src/db/pool.ts) | Neon Postgres, connection pools, `$1` placeholders (no SQL injection) |
| Login | [server/src/services/auth.ts](server/src/services/auth.ts), [client/src/features/auth/authClient.ts](client/src/features/auth/authClient.ts) | [Better Auth](https://better-auth.com): scrypt password hashes, sessions, `httpOnly` cookies, origin checks, rate limits stored in the database |
| History | [server/src/services/history.ts](server/src/services/history.ts) | One row per summary: summaries per language (`jsonb`), passages, vectors as raw bytes (`bytea`). Every query filters on `user_id`, so nobody can read someone else's rows |
| Tables | [server/src/scripts/migrate.ts](server/src/scripts/migrate.ts) | `npm run db:migrate`: Better Auth's tables plus ours, safe to run again |

**Set up on Vercel:**
1. In the project, go to **Storage → Create Database → Neon**. Vercel sets `DATABASE_URL`.
2. Add `BETTER_AUTH_SECRET` under **Settings → Environment Variables**. Generate it with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
3. Copy both into `server/.env`, then run `cd server && npm run db:migrate` once to create the tables.
4. Redeploy.

Without `DATABASE_URL`, the account part of the menu is hidden and everything else works as before.

## Languages (English / Bulgarian)

The **EN | BG** switch in the header changes the whole app. On the first visit, the browser's language decides; after that, the choice is remembered (`localStorage`).

| What | How it's translated | Where |
|---|---|---|
| UI text | One JSON file per language: nested keys, `{placeholders}`, `_one`/`_other` plurals, `_video` context variants (the i18next format). A ~100-line `t()` reads them, no library | [client/src/locales/](client/src/i18n/locales/), [client/src/i18n.tsx](client/src/i18n/index.tsx) |
| Errors | The server sends a `code` + `params` next to the English text; the browser shows `errors.<code>` from the locale file | [server/src/lib/errors.ts](server/src/lib/errors.ts) |
| Summary | Written in the UI language, whatever the document's language (`lang` in the request; headings given per language) | [server/src/services/summarize.ts](server/src/services/summarize.ts) |
| Chat answers | In the question's language; the UI language only when that's unclear | [server/src/services/answer.ts](server/src/services/answer.ts) |
| Switching after upload | The summary is translated automatically with one call (`/api/translate`) instead of summarizing again; each version is kept, so switching back is instant | [server/src/services/translate.ts](server/src/services/translate.ts), [SummaryCard.tsx](client/src/features/summarize/SummaryCard.tsx) |

**Safety nets.** `en.json` is the source of truth, and the keys of `t()` are typed from it:
- A typo'd key is a TypeScript error.
- So is a key missing from another language's file.
- In development, the console also warns about extra keys and placeholders that don't match (`{model}` vs `{modle}`).
- Plurals use `Intl.PluralRules`, so languages with more forms (`_few`, `_many`) need no code changes.

To add a language:
1. Copy `en.json` to `xx.json` and translate it.
2. Add `'xx'` to `Lang`/`LANGS` in both `types.ts` files.
3. Add it to `LOCALES` in `i18n.tsx`.
4. Add it to `LANGUAGE_NAMES` and `HEADINGS` on the server.

## Limitations (on purpose)

- Old `.doc` files and scanned PDFs (images) are not supported. Those would need conversion or OCR.
- Upload limit is 3 MB: files are sent base64-encoded (~4/3 bigger) and Vercel caps request bodies at 4.5 MB. Raw binary uploads over ~1 MB are rejected by Vercel Services with 503, which is why we use base64. Nothing is persisted.
- No auth, no streaming, no tests: kept minimal so every line is easy to read.
