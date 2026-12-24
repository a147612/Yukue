-- ゆくえ: links for Claude, Shortcuts and the widget.
-- Applied by .github/workflows/deploy-server.yml, or by hand in SQL Editor.
-- Safe to run again.
--
-- A link is the server's address plus a long random token. Only the token's
-- SHA-256 is kept (0004 adds, for phone links, the token encrypted with a key
-- of the server's), so nobody can take a link out of the database. Everyone
-- sees and deletes only their own.

create table if not exists public.links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- claude: read and change everything. phone: add an entry, read today's numbers.
  scope text not null check (scope in ('claude', 'phone')),
  name text not null check (char_length(name) between 1 and 60),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists links_user_idx on public.links (user_id);

alter table public.links enable row level security;

drop policy if exists "links: read own" on public.links;
create policy "links: read own" on public.links
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "links: insert own" on public.links;
create policy "links: insert own" on public.links
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "links: delete own" on public.links;
create policy "links: delete own" on public.links
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- No update policy: a link is deleted and made again, never edited.
revoke all on public.links from anon, authenticated;
grant select (id, scope, name, created_at, last_used_at), insert (scope, name, token_hash), delete on public.links to authenticated;

-- The server reads and writes with the project's secret key.
grant select, insert, update, delete on public.links to service_role;
grant select, insert, update, delete on public.records to service_role;
