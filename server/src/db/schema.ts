// The tables we own (Better Auth creates its own: user, session, account, verification,
// rateLimit). Run by `npm run db:migrate` (scripts/migrate.ts).

/** The history table (services/history.ts). "if not exists": safe to run again. */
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
