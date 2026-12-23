# ゆくえ

Personal bookkeeping PWA for one person, on an iPhone and a computer. README.md (繁體中文) has the features and the setup.

- **This repo is public.** Never commit exported records, real amounts, the person's own shop names, tokens or secret keys. Tests use made-up data. `scripts/repo.test.ts` catches some slips, not all.
- Words in the app are 繁體中文 (Taiwan), short and plain. Amounts are whole 台幣元 except where a record is shown.
- `src/core` is pure TypeScript shared by the app and the server: no DOM, no React, no network.
- A record is saved through `save()` in `src/data/store.ts`, which stamps `updatedAt`; the newest edit wins on every device. What the app records by itself goes through `saveAsPlanned()`, so that a person's edit always wins.
- When the shape of a record changes, `src/core/tidy.ts` brings older ones along. It must give the same result on every device and have nothing left to do the second time.
- Every change made by the server goes through `Desk.save()`, so that it can be undone.
- SQL in `supabase/migrations` must be safe to run again: the workflow runs every file on each deploy.
- Run `npm test` and `npm run build` before pushing. A push to `main` publishes the app; changes to the server deploy it too.
