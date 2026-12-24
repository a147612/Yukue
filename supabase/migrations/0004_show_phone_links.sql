-- ゆくえ: a phone link can be looked up again.
-- Applied by .github/workflows/deploy-server.yml, or by hand in SQL Editor.
-- Safe to run again.
--
-- The address of a phone link, encrypted with a key that is not in the
-- database. The server writes it when the link is made, or when an older one
-- is used, and opens it for the person who signed in. Nobody else can read
-- this column, and links for Claude, which can change everything, are not kept.

alter table public.links add column if not exists sealed text;
revoke all (sealed) on public.links from anon, authenticated;
