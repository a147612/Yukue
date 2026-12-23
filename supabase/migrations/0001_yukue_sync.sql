-- ゆくえ cloud sync.
-- Applied by .github/workflows/deploy-server.yml, or by hand in SQL Editor.
-- Safe to run again; it only creates what is missing.
--
-- One table holds every synced record: entries, categories, ways to pay,
-- recurring items, instalments and monthly targets. Each row belongs to one
-- signed-in person, and Row Level Security keeps it private to them.

create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{1,32}$'),
  id text not null check (char_length(id) between 1 and 100),
  data jsonb not null default '{}'::jsonb,
  -- The device's clock in ms. The newest edit wins.
  updated_at bigint not null,
  deleted boolean not null default false,
  -- The server's clock, set by the trigger below. A device asks for the rows
  -- that are newer than the last one it saw.
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, id)
);

create index if not exists records_pull_idx on public.records (user_id, server_updated_at);

create or replace function public.records_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A device that was offline may send an older copy: keep the newer one.
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists records_before_write on public.records;
create trigger records_before_write
  before insert or update on public.records
  for each row execute function public.records_before_write();

alter table public.records enable row level security;

drop policy if exists "records: read own" on public.records;
create policy "records: read own" on public.records
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "records: insert own" on public.records;
create policy "records: insert own" on public.records
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "records: update own" on public.records;
create policy "records: update own" on public.records
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "records: delete own" on public.records;
create policy "records: delete own" on public.records
  for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.records from anon;
grant select, insert, update, delete on public.records to authenticated;

-- The free plan pauses a project after 7 days without traffic. A scheduled
-- GitHub Action calls this every few days. It returns nothing private.
create or replace function public.keepalive()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now(); $$;

grant execute on function public.keepalive() to anon, authenticated;
