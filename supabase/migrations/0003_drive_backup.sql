-- ゆくえ: Google 雲端備份 (src/server/backup.ts).
-- Applied by .github/workflows/deploy-server.yml. By hand in SQL Editor: first
-- put the project's address in place of __SUPABASE_URL__ below.
-- Safe to run again.
--
-- One row per person: Google's token, encrypted with a key that is not in the
-- database, and the list of backups. Only the server reads or writes it.

create table if not exists public.drive_backup (
  user_id uuid primary key references auth.users (id) on delete cascade,
  refresh_token text,
  about jsonb,
  running_until timestamptz,
  sign_in_hash text unique,
  sign_in jsonb,
  updated_at timestamptz not null default now()
);

alter table public.drive_backup enable row level security;
revoke all on public.drive_backup from anon, authenticated;
grant select, insert, update, delete on public.drive_backup to service_role;

-- Every hour the database asks the server to back up whoever is due, which is
-- once a day when something changed. The call carries nothing.
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not here: no daily backup';
    return;
  end if;
  create extension if not exists pg_cron;
  create extension if not exists pg_net with schema extensions;
  perform cron.schedule('yukue-drive-backup', '23 * * * *', $job$
    select net.http_post(
      url := '__SUPABASE_URL__/functions/v1/yukue/backup/cron',
      body := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 60000
    );
  $job$);
end $$;
