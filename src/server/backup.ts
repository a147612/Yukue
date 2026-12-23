import { toBackup, toCsv } from '../core/backup.ts';
import type { Book } from '../core/types.ts';
import { accessToken, Drive, firstTokens, Reconnect, revoke, signInUrl, type Fetch, type GoogleApp } from './drive.ts';

// A copy of the whole book in the person's own Google Drive, once a day when
// something changed. In the folder 「ゆくえ 備份」:
//   ゆくえ 備份 2026-12-23 03.30.json   everything, to put back in the app
//   ゆくえ 全部紀錄.csv                 every entry as a table, always the latest
//
//   GET  backup/status      how it stands                     (app, signed in)
//   POST backup/connect     where to sign in to Google        (app)
//   GET  backup/oauth       Google sends the person back here
//   POST backup/run         back up now                       (app)
//   GET  backup/file/<id>   one backup, for the app to put back
//   POST backup/disconnect                                    (app)
//   POST backup/cron        everyone who is due               (every hour)

export interface Kept { id: string; at: number; entries: number }
/** What is remembered about the backup, apart from the keys. */
export interface About {
  email: string | null; folder: string | null; table: string | null; kept: Kept[];
  /** Of the book in the newest backup. */
  hash: string | null;
  lastRunAt: number | null; lastOkAt: number | null; error: string | null; reconnect: boolean;
}
export interface DriveState { uid: string; refresh: string | null; about: About; runningUntil: number | null; signIn: { hash: string; until: number; back: string } | null }
export interface DriveStore {
  get(uid: string): Promise<DriveState | null>;
  bySignIn(hash: string): Promise<DriveState | null>;
  /** Writes only what is given. */
  save(uid: string, change: Partial<Pick<DriveState, 'refresh' | 'about' | 'signIn'>>): Promise<void>;
  connected(): Promise<string[]>;
  /** False while another run has it. */
  lock(uid: string, until: number, now: number): Promise<boolean>;
  unlock(uid: string): Promise<void>;
}
export interface BackupEnv {
  /** Null until the Google client is set up. */
  google: GoogleApp | null;
  fetch: Fetch;
  states: DriveStore;
  book(uid: string): Promise<Book>;
  /** Whose sign-in this is. */
  userFor(jwt: string): Promise<string | null>;
  now(): number;
}

const HOUR = 3_600_000, DAY = 24 * HOUR;
const blank = (): About => ({ email: null, folder: null, table: null, kept: [], hash: null, lastRunAt: null, lastOkAt: null, error: null, reconnect: false });
const inTaiwan = (ms: number) => new Date(ms + 8 * HOUR).toISOString();
export const fileNameAt = (ms: number): string => `ゆくえ 備份 ${inTaiwan(ms).slice(0, 10)} ${inTaiwan(ms).slice(11, 16).replace(':', '.')}.json`;
const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** All of the last three days, then the newest of each day for a month, then the newest of each month. */
export function thin(kept: Kept[], now: number): { keep: Kept[]; drop: Kept[] } {
  const keep: Kept[] = [], drop: Kept[] = [], seen = new Set<string>();
  for (const k of kept.toSorted((a, b) => b.at - a.at)) {
    const age = now - k.at, day = inTaiwan(k.at), slot = day.slice(0, age <= 31 * DAY ? 10 : 7);
    (age <= 3 * DAY || !seen.has(slot) ? keep : drop).push(k);
    seen.add(slot);
  }
  return { keep, drop };
}

/** Once a day, and again after three hours when it failed. */
export function isDue(s: DriveState, now: number): boolean {
  const { lastRunAt, error, reconnect } = s.about;
  return !!s.refresh && !reconnect && now - (lastRunAt ?? 0) >= (error ? 3 : 20) * HOUR;
}

async function driveOf(s: DriveState, env: BackupEnv): Promise<Drive> {
  if (!env.google) throw new Error('Google 用戶端還沒設定好');
  if (!s.refresh) throw new Reconnect('還沒連接 Google 雲端硬碟');
  return new Drive(env.fetch, await accessToken(env.fetch, env.google, s.refresh));
}

/** Writes what changed to Drive. Gives what to remember. */
async function write(about: About, drive: Drive, book: Book, now: number): Promise<About> {
  let folder = about.folder && (await drive.get(about.folder)) ? about.folder : null;
  // Moved to the bin by hand, or connected again: an earlier folder is used before a new one is made.
  folder ??= (await drive.find('folder'))[0]?.id ?? (await drive.folder('ゆくえ 備份', 'folder'));
  const known = new Map(about.kept.map((k) => [k.id, k]));
  // Drive has the last word on what is there: a backup deleted by hand is not listed.
  const kept = (await drive.find('backup', folder)).map((f) => known.get(f.id) ?? { id: f.id, at: Number(f.appProperties?.at) || Date.parse(f.createdTime ?? ''), entries: Number(f.appProperties?.entries) || 0 });
  const hash = await hex(JSON.stringify(book)), newest = kept.toSorted((a, b) => b.at - a.at)[0];
  if (hash === about.hash && newest && about.kept.some((k) => k.id === newest.id)) return { ...about, folder, kept };

  const entries = book.entries.filter((e) => !e.deleted).length;
  const id = await drive.add(folder, fileNameAt(now), 'application/json', { yukue: 'backup', at: String(now), entries: String(entries) }, toBackup(book, now));
  const csv = toCsv(book), old = (await drive.find('table', folder))[0]?.id;
  const table = old && (await drive.write(old, 'text/csv', csv)) ? old : await drive.add(folder, 'ゆくえ 全部紀錄.csv', 'text/csv', { yukue: 'table' }, csv);
  // Only once the new one is safely there.
  const { keep, drop } = thin([{ id, at: now, entries }, ...kept], now);
  for (const k of drop) await drive.bin(k.id);
  return { ...about, folder, table, hash, kept: keep };
}

/** One backup for one person. A failure is remembered, for the app to show. */
export async function backUp(uid: string, env: BackupEnv): Promise<'ok' | 'failed' | 'busy'> {
  if (!(await env.states.lock(uid, env.now() + 3 * 60_000, env.now()))) return 'busy';
  try {
    const s = (await env.states.get(uid))!, now = env.now();
    try {
      const about = await write(s.about, await driveOf(s, env), await env.book(uid), now);
      await env.states.save(uid, { about: { ...about, lastRunAt: now, lastOkAt: env.now(), error: null, reconnect: false } });
      return 'ok';
    } catch (e) {
      console.error('[yukue] backup:', message(e));
      await env.states.save(uid, { about: { ...s.about, lastRunAt: now, error: message(e), reconnect: e instanceof Reconnect } });
      return 'failed';
    }
  } finally { await env.states.unlock(uid); }
}

export interface DriveStatus { ready: boolean; connected: boolean; email: string | null; reconnect: boolean; running: boolean; lastRunAt: number | null; lastOkAt: number | null; error: string | null; folder: string | null; kept: Kept[] }
function statusOf(s: DriveState | null, env: BackupEnv): DriveStatus {
  const a = s?.about ?? blank();
  return {
    ready: !!env.google, connected: !!s?.refresh, email: a.email, reconnect: a.reconnect, running: (s?.runningUntil ?? 0) > env.now(),
    lastRunAt: a.lastRunAt, lastOkAt: a.lastOkAt, error: a.error, folder: a.folder && `https://drive.google.com/drive/folders/${encodeURIComponent(a.folder)}`, kept: a.kept.toSorted((x, y) => y.at - x.at),
  };
}

const CORS = { 'Access-Control-Allow-Origin': '*' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });
const to = (back: string, how: string) => new Response(null, { status: 302, headers: { Location: `${back}?google=${how}`, 'Cache-Control': 'no-store' } });

/** Google sends the person back here, with a code for the sign-in that the app began. */
async function signedIn(req: Request, env: BackupEnv): Promise<Response> {
  const p = new URL(req.url).searchParams, state = p.get('state'), s = state ? await env.states.bySignIn(await hex(state)) : null;
  if (!s?.signIn || s.signIn.until < env.now()) return new Response('這個連結過期了。回到ゆくえ的「設定 › Google 雲端備份」再按一次連接。\n', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const { back } = s.signIn;
  await env.states.save(s.uid, { signIn: null });
  if (p.get('error') || !env.google) return to(back, 'no');
  try {
    const { refresh, access } = await firstTokens(env.fetch, env.google, p.get('code') ?? ''), email = await new Drive(env.fetch, access).email();
    // Another Google account has none of the earlier files.
    const about = email && email === s.about.email ? s.about : { ...blank(), email };
    await env.states.save(s.uid, { refresh, about: { ...about, error: null, reconnect: false, lastRunAt: null } });
    return to(back, 'ok');
  } catch (e) {
    console.error('[yukue] google sign-in:', message(e));
    await env.states.save(s.uid, { about: { ...s.about, error: message(e) } });
    return to(back, 'no');
  }
}

/** Where to return to after Google. The signed-in person chose it, and nothing private is added to it. */
function backTo(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > 300 || !URL.canParse(x)) return null;
  const u = new URL(x);
  return u.protocol === 'https:' || u.hostname === 'localhost' ? x : null;
}

export async function backup(req: Request, route: string[], env: BackupEnv): Promise<Response> {
  const [what, id] = route, key = `${req.method} ${what ?? ''}`;
  if (key === 'GET oauth') return signedIn(req, env);
  if (key === 'POST cron') {
    // Anyone may ring this bell: it only does what is due anyway, and says nothing about anyone.
    for (const uid of await env.states.connected()) { const s = await env.states.get(uid); if (s && isDue(s, env.now())) await backUp(uid, env); }
    return json({ ok: true });
  }
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1], uid = jwt ? await env.userFor(jwt) : null;
  if (!uid) return json({ error: '先登入同步' }, 401);
  const s = await env.states.get(uid);
  if (key === 'GET status') return json(statusOf(s, env));
  if (key === 'POST connect') {
    if (!env.google) return json({ error: 'Google 用戶端還沒設定好' }, 503);
    const back = backTo(((await req.json().catch(() => null)) as { back?: unknown } | null)?.back);
    if (!back) return json({ error: '不知道要回到哪裡' }, 400);
    const state = crypto.randomUUID() + crypto.randomUUID();
    await env.states.save(uid, { signIn: { hash: await hex(state), until: env.now() + 20 * 60_000, back } });
    return json({ url: signInUrl(env.google, state, s?.about.email ?? null) });
  }
  if (!s?.refresh) return json({ error: '還沒連接 Google 雲端硬碟' }, 409);
  if (key === 'POST run') { await backUp(uid, env); return json(statusOf(await env.states.get(uid), env)); }
  if (key === 'GET file') {
    if (!s.about.kept.some((k) => k.id === id)) return json({ error: '找不到這份備份' }, 404);
    try { return new Response(await (await driveOf(s, env)).read(id), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } }); } catch (e) { return json({ error: message(e) }, 502); }
  }
  if (key === 'POST disconnect') {
    await revoke(env.fetch, s.refresh);
    // The list stays, so that connecting the same account again carries on with it.
    await env.states.save(uid, { refresh: null, about: { ...s.about, error: null, reconnect: false } });
    return json(statusOf(await env.states.get(uid), env));
  }
  return json({ error: '沒有這個' }, 404);
}
export const blankState = (uid: string): DriveState => ({ uid, refresh: null, about: blank(), runningUntil: null, signIn: null });
