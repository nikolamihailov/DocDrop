// History: every summary a logged-in user makes is saved, so it can be reopened later,
// with a working chat, without paying the AI again.
//
// One row per summary. What's stored, and why:
//   summaries  {"en": "…", "bg": "…"}: the original plus translations made later
//   passages   the document split into passages: the chat needs them
//   vectors    the passages' embeddings (raw float32 bytes): the chat's search needs them
// The original file is NOT stored: only the text the app needs. Smaller, and safer.
//
// Plain SQL (no ORM), with $1, $2… placeholders so user input can never change the query.
import { query } from './db.js';
import { HttpError } from './errors.js';
import type { HistoryListItem, Lang, SummarizeResponse } from './types.js';

/** The table, created by `npm run db:migrate` (scripts/migrate.ts). Safe to run again. */
export const HISTORY_SCHEMA = `
create table if not exists history (
  id               uuid primary key default gen_random_uuid(),
  -- "user" is Better Auth's table. Deleting a user deletes their history too.
  user_id          text not null references "user"(id) on delete cascade,
  created_at       timestamptz not null default now(),
  source           text not null check (source in ('file', 'video')),
  title            text not null,
  source_url       text,
  lang             text not null,
  summaries        jsonb not null,
  stats            jsonb not null,
  passages         jsonb not null,
  index_model      text,
  index_dimensions integer,
  vectors          bytea
);
-- The history list asks "this user's rows, newest first": this index answers it directly.
create index if not exists history_user_created on history (user_id, created_at desc);
`;

interface HistoryRow {
  id: string;
  created_at: Date;
  source: SummarizeResponse['source'];
  title: string;
  source_url: string | null;
  lang: Lang;
  summaries: Partial<Record<Lang, string>>;
  stats: SummarizeResponse['stats'];
  passages: string[];
  index_model: string | null;
  index_dimensions: number | null;
  vectors: Buffer | null;
}

/** Save a new summary. Returns its id. */
export async function saveHistory(userId: string, result: SummarizeResponse): Promise<string> {
  const [row] = await query<{ id: string }>(
    `insert into history (user_id, source, title, source_url, lang, summaries, stats, passages, index_model, index_dimensions, vectors)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     returning id`,
    [
      userId,
      result.source,
      result.fileName,
      result.sourceUrl ?? null,
      result.lang,
      JSON.stringify({ [result.lang]: result.summary }),
      JSON.stringify(result.stats),
      JSON.stringify(result.passages),
      result.index?.model ?? null,
      result.index?.dimensions ?? null,
      // The API sends vectors as base64 text; the database stores the raw bytes (25% smaller).
      result.index ? Buffer.from(result.index.vectors, 'base64') : null,
    ],
  );
  return row.id;
}

/** The user's summaries, newest first (just what the list shows). */
export async function listHistory(userId: string): Promise<HistoryListItem[]> {
  const rows = await query<Pick<HistoryRow, 'id' | 'title' | 'source' | 'source_url' | 'lang' | 'created_at'>>(
    `select id, title, source, source_url, lang, created_at
       from history where user_id = $1
      order by created_at desc limit 200`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    source: r.source,
    sourceUrl: r.source_url,
    lang: r.lang,
    createdAt: r.created_at.toISOString(),
  }));
}

/** One saved summary, in the same shape as a fresh one, so the page can show it the same way. */
export async function getHistory(userId: string, id: string): Promise<SummarizeResponse> {
  // `user_id = $2` in every query: a user can only ever read (or change) their own rows.
  const [row] = await query<HistoryRow>('select * from history where id = $1 and user_id = $2', [checkId(id), userId]);
  if (!row) throw new HttpError(404, 'This summary was not found.', 'notFound');
  return {
    historyId: row.id,
    fileName: row.title,
    source: row.source,
    sourceUrl: row.source_url ?? undefined,
    lang: row.lang,
    summary: row.summaries[row.lang] ?? Object.values(row.summaries)[0] ?? '',
    translations: row.summaries,
    stats: row.stats,
    passages: row.passages,
    index:
      row.vectors && row.index_model && row.index_dimensions
        ? { model: row.index_model, dimensions: row.index_dimensions, vectors: row.vectors.toString('base64') }
        : null,
    indexError: null,
  };
}

/** Remember a translation of the summary ("||" merges it into the JSON object). */
export async function saveTranslation(userId: string, id: string, lang: Lang, text: string): Promise<void> {
  const rows = await query(
    `update history set summaries = summaries || jsonb_build_object($3::text, $4::text)
      where id = $1 and user_id = $2 returning id`,
    [checkId(id), userId, lang, text],
  );
  if (!rows.length) throw new HttpError(404, 'This summary was not found.', 'notFound');
}

/** Remember vectors made later (the "Try again" button on a failed Q&A index). */
export async function saveIndex(
  userId: string,
  id: string,
  index: NonNullable<SummarizeResponse['index']>,
): Promise<void> {
  const rows = await query(
    `update history set index_model = $3, index_dimensions = $4, vectors = $5
      where id = $1 and user_id = $2 returning id`,
    [checkId(id), userId, index.model, index.dimensions, Buffer.from(index.vectors, 'base64')],
  );
  if (!rows.length) throw new HttpError(404, 'This summary was not found.', 'notFound');
}

export async function deleteHistory(userId: string, id: string): Promise<void> {
  const rows = await query('delete from history where id = $1 and user_id = $2 returning id', [checkId(id), userId]);
  if (!rows.length) throw new HttpError(404, 'This summary was not found.', 'notFound');
}

/** A malformed id would make Postgres throw ("invalid input syntax for type uuid"): answer 404 instead. */
function checkId(id: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new HttpError(404, 'This summary was not found.', 'notFound');
  }
  return id;
}
